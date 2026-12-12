// Stanje i logika mapiranja stavki: predlošci, mapiranje, pregled stavke, popis dodanih stavki.
import { useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../api.js'
import { DEFAULT_ANCHOR, FIELD_BY_KEY, HEADER_FIELDS, fieldType } from './fields.js'
import {
  anchorWordInRegion, applyTemplate, buildTemplate, findFirstAnchor, findNextAnchor,
  pageWords, templateFromProposal, textInRegions,
} from './geometry.js'

const emptyDraft = () => ({ page: null, regions: {}, anchorField: DEFAULT_ANCHOR })
const sameBox = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)

/** Dodaj okvir polju, ili ga makni ako je već dodan (ponovni klik = poništi). */
function toggleRegion(regions, field, bbox) {
  const list = regions[field] || []
  const exists = list.some((r) => sameBox(r, bbox))
  return { ...regions, [field]: exists ? list.filter((r) => !sameBox(r, bbox)) : [...list, bbox] }
}

export default function useItems(doc, notify) {
  const [templates, setTemplates] = useState([])
  const [templateId, setTemplateId] = useState(null)
  // view = obično (klik kopira), map = mapiranje predloška, review = pregled stavke, pick = odabir sidra
  const [mode, setMode] = useState('view')
  const [draft, setDraft] = useState(emptyDraft)
  const [activeField, setActiveField] = useState(null)
  const [drawMode, setDrawMode] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null) // sidro zadnje obrađene stavke {page, bbox}
  const [proposal, setProposal] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [notice, setNotice] = useState(null)
  const [editingTemplateId, setEditingTemplateId] = useState(null)
  const [reading, setReading] = useState(false) // ponovno čitanje polja u tijeku
  // zaglavlje računa: polje -> {value, page, bbox}
  const [header, setHeader] = useState({})
  const [headerField, setHeaderFieldState] = useState(null) // polje zaglavlja koje se popunjava klikom
  const [headerCollapsed, setHeaderCollapsed] = useState(false)
  const [exportedAt, setExportedAt] = useState(null) // kad je dokument zadnji put izvezen
  const [donePages, setDonePages] = useState([]) // stranice na kojima su sve stavke pobrojane
  const loadedFor = useRef(null)

  const template = useMemo(() => templates.find((t) => t.id === templateId) || null, [templates, templateId])

  const refreshTemplates = async () => setTemplates(await api.listTemplates())
  useEffect(() => { refreshTemplates().catch((e) => notify(e.message)) }, [])

  // stavke dokumenta: učitaj kad se otvori dokument, spremaj kod svake promjene
  useEffect(() => {
    loadedFor.current = null
    resetWork()
    setItems([])
    setCursor(null)
    setHeader({})
    setHeaderFieldState(null)
    setHeaderCollapsed(false)
    setExportedAt(null)
    setDonePages([])
    if (!doc) return
    api.getItems(doc.id).then((saved) => {
      setItems(saved.items || [])
      setCursor(saved.cursor || null)
      setHeader(saved.header || {})
      setExportedAt(saved.exported_at || null)
      setDonePages(saved.done_pages || [])
      setHeaderCollapsed(HEADER_FIELDS.every((f) => saved.header?.[f.key]?.value))
      if (saved.template_id) setTemplateId(saved.template_id)
      loadedFor.current = doc.id
    }).catch((e) => notify(e.message))
  }, [doc?.id])

  const [savedAt, setSavedAt] = useState(null) // kad je stanje zadnji put spremljeno
  function saveNow() {
    if (!doc || loadedFor.current !== doc.id) return Promise.resolve()
    return api.saveItems(doc.id, { template_id: templateId, items, cursor, header, done_pages: donePages })
      .then(() => setSavedAt(new Date()))
      .catch((e) => notify(`Spremanje nije uspjelo: ${e.message}`))
  }
  // automatsko spremanje kod svake promjene
  useEffect(() => { saveNow() }, [items, cursor, templateId, header, donePages])

  // ---------------- zaglavlje ----------------
  function setHeaderField(key) {
    if (key) { setActiveField(null); setDrawMode(false) } // klik na dokument sad ide u zaglavlje
    setHeaderFieldState(key)
  }

  function setHeaderValue(key, entry) {
    setHeader((h) => {
      const next = { ...h }
      if (entry) next[key] = entry
      else delete next[key]
      return next
    })
  }

  /** Klik na okvir dok je odabrano polje zaglavlja: upiši tekst i prijeđi na iduće prazno polje. */
  function headerFromBlock(pageIndex, bbox, text) {
    const key = headerField
    const next = { ...header, [key]: { value: text.replace(/\s*\n\s*/g, ' ').trim(), page: pageIndex, bbox } }
    setHeader(next)
    const i = HEADER_FIELDS.findIndex((f) => f.key === key)
    const empty = [...HEADER_FIELDS.slice(i + 1), ...HEADER_FIELDS.slice(0, i)].find((f) => !next[f.key]?.value)
    setHeaderFieldState(empty ? empty.key : null)
    if (!empty) setHeaderCollapsed(true) // sve popunjeno: skupi zaglavlje
  }

  // nova stavka za pregled: pomakni dokument do nje
  useEffect(() => {
    if (proposal) setTimeout(() => document.getElementById('proposal-anchor')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50)
  }, [proposal?.anchor?.bbox?.join()])

  function resetWork() {
    setMode('view'); setDraft(emptyDraft()); setActiveField(null); setDrawMode(false)
    setCorrecting(false); setProposal(null); setEditingId(null); setNotice(null); setEditingTemplateId(null)
  }

  // npr. "šifru (npr. 066701101)" - da se zna koji element treba kliknuti kao sidro
  const anchorAcc = template ? FIELD_BY_KEY[template.anchor_field]?.acc || 'sidro' : 'sidro'
  const anchorLabel = template ? `${anchorAcc.toUpperCase()} (npr. ${template.anchor.text})` : 'sidro'

  // ---------------- mapiranje predloška ----------------
  function startMapping() {
    resetWork()
    setMode('map')
    setActiveField('kolicina')
  }

  /**
   * Uredi postojeći predložak: njegovi okviri se prikažu na stavci ovog dokumenta
   * (trenutno otvorenoj ili prvoj pronađenoj) i mogu se mijenjati kao kod mapiranja.
   */
  function startEditTemplate() {
    if (!template) return
    let base = proposal
    if (!base) {
      const found = cursor ? findNextAnchor(doc, template, cursor) : findFirstAnchor(doc, template)
      const first = found || findFirstAnchor(doc, template)
      if (first) base = applyTemplate(doc, template, first.page, first.word)
    }
    if (!base) {
      setNotice(`Ne mogu pronaći stavku na ovom dokumentu. Klikni "Odaberi ${anchorAcc}", odaberi stavku pa onda "Uredi predložak".`)
      return
    }
    const id = template.id
    resetWork()
    setEditingTemplateId(id)
    setDraft({
      page: base.page,
      regions: Object.fromEntries(Object.entries(base.regions).map(([k, r]) => [k, r.map((b) => [...b])])),
      anchorField: template.anchor_field,
    })
    setActiveField(template.anchor_field)
    setMode('map')
    setNotice('Uređuješ predložak. Promijeni okvire polja pa klikni "Spremi predložak".')
  }

  async function deleteTemplate() {
    if (!template || !window.confirm(`Obrisati predložak "${template.supplier}"?`)) return
    try {
      await api.deleteTemplate(template.id)
      await refreshTemplates()
      resetWork()
      setTemplateId(null)
      setNotice('Predložak je obrisan.')
    } catch (e) {
      setNotice(e.message)
    }
  }

  function clearDraftField(field) {
    setDraft((d) => ({ ...d, regions: { ...d.regions, [field]: [] } }))
  }

  async function saveTemplate(supplier, name, types) {
    if (!supplier.trim()) return setNotice('Upiši naziv dobavljača.')
    if (draft.page === null) return setNotice('Najprije označi polja stavke na dokumentu.')
    const { template: tpl, error } = buildTemplate(doc, draft, supplier, name, types)
    if (error) return setNotice(error)
    try {
      if (editingTemplateId) {
        const saved = await api.updateTemplate(editingTemplateId, tpl)
        await refreshTemplates()
        resetWork()
        setTemplateId(saved.id)
        setNotice(`Predložak za "${saved.supplier}" je ažuriran. Klikni "Dodaj stavke".`)
        return
      }
      const saved = await api.createTemplate(tpl)
      await refreshTemplates()
      resetWork()
      setTemplateId(saved.id)
      setCursor(null)
      setNotice(`Predložak za "${saved.supplier}" je spremljen. Klikni "Dodaj stavke".`)
    } catch (e) {
      setNotice(e.message)
    }
  }

  // ---------------- dodavanje stavki ----------------
  function selectTemplate(id) {
    resetWork()
    setTemplateId(id || null)
  }

  /**
   * Polja stavke se ponovno pročitaju iz izreza slike (preciznije od OCR-a cijele stranice,
   * npr. količina u kružiću). Sidro se ne čita ponovno, ono je već pronađeno.
   */
  async function rereadFields(p, onlyField) {
    const fields = Object.fromEntries(Object.entries(p.regions)
      .filter(([k, r]) => r.length && (onlyField ? k === onlyField : k !== template?.anchor_field)))
    if (!Object.keys(fields).length) return
    setReading(true)
    try {
      const types = Object.fromEntries(Object.keys(fields).map((k) => [k, fieldType(template, k)]))
      const res = await api.readFields(doc.id, p.page, fields, types)
      const values = Object.fromEntries(Object.entries(res.fields).map(([k, f]) => [k, f.value]))
      // što je OCR stvarno pročitao, da se u pregledu vidi kad je rezultat sveden na tip polja
      const ocr = Object.fromEntries(Object.entries(res.fields).map(([k, f]) => [k, { raw: f.raw, status: f.status }]))
      // samo ako je u međuvremenu ostala ista stavka otvorena
      setProposal((cur) => (cur && cur.anchor.bbox === p.anchor.bbox
        ? { ...cur, values: { ...cur.values, ...values }, ocr: { ...(cur.ocr || {}), ...ocr } } : cur))
    } catch (e) {
      notify(e.message)
    } finally {
      setReading(false)
    }
  }

  function proposeAt(pageIndex, word) {
    const p = applyTemplate(doc, template, pageIndex, word)
    setProposal(p)
    rereadFields(p)
    setEditingId(null)
    setCorrecting(false)
    setActiveField(null)
    setDrawMode(false)
    setMode('review')
    setNotice(null)
  }

  /** Predloži iduću stavku nakon zadanog sidra (ili prvu, ako ga nema). prefix = poruka o prethodnoj stavci. */
  function nextItem(from = cursor, prefix = '') {
    if (!template) return
    const found = from ? findNextAnchor(doc, template, from) : findFirstAnchor(doc, template)
    if (!found) {
      // nema više stavki na toj stranici: stranica je gotova
      if (from) {
        setDonePages((d) => (d.includes(from.page) ? d : [...d, from.page]))
      }
      setProposal(null)
      setMode('view')
      setNotice(prefix + (from
        ? `Nema više stavki na stranici ${from.page + 1}. Ako se stavke nastavljaju, klikni "Odaberi ${anchorAcc}" pa na dokumentu klikni ${anchorLabel} prve stavke na idućoj stranici.`
        : `Nisam pronašao nijednu stavku. Klikni "Odaberi ${anchorAcc}" pa na dokumentu klikni ${anchorLabel} prve stavke.`))
      return
    }
    proposeAt(found.page, found.word)
    if (prefix) setNotice(prefix.trim())
  }

  function startPickAnchor() {
    setProposal(null)
    setEditingId(null)
    setMode('pick')
    setNotice(null)
  }

  function confirmItem() {
    const item = { ...proposal, id: editingId || crypto.randomUUID() }
    if (editingId) {
      setItems((list) => list.map((it) => (it.id === editingId ? item : it)))
      setNotice('Stavka je izmijenjena.')
      setProposal(null); setEditingId(null); setCorrecting(false); setActiveField(null); setDrawMode(false)
      setMode('view')
    } else {
      // dodaj i odmah otvori iduću stavku po redu
      const at = { page: proposal.page, bbox: proposal.anchor.bbox }
      setItems((list) => [...list, item])
      setCursor(at)
      nextItem(at, `Stavka ${items.length + 1} je dodana. `)
    }
  }

  function skipItem() {
    const at = { page: proposal.page, bbox: proposal.anchor.bbox }
    setCursor(at)
    nextItem(at, 'Redak je preskočen. ')
  }

  function cancelReview() {
    resetWork()
  }

  function setValue(field, value) {
    // ručno upisano: upozorenje o OCR-u više ne vrijedi
    setProposal((p) => ({ ...p, values: { ...p.values, [field]: value }, ocr: { ...(p.ocr || {}), [field]: null } }))
  }

  function clearProposalField(field) {
    setProposal((p) => ({ ...p, regions: { ...p.regions, [field]: [] }, values: { ...p.values, [field]: '' }, ocr: { ...(p.ocr || {}), [field]: null } }))
  }

  async function updateTemplate() {
    try {
      const { id, created, updated, ...rest } = templateFromProposal(template, proposal)
      await api.updateTemplate(template.id, rest)
      await refreshTemplates()
      setNotice('Predložak je ažuriran prema ovoj stavci.')
    } catch (e) {
      setNotice(e.message)
    }
  }

  function editItem(item) {
    resetWork()
    setProposal({ ...item })
    setEditingId(item.id)
    setMode('review')
  }

  function deleteItem(id) {
    const rest = items.filter((it) => it.id !== id)
    setItems(rest)
    if (!rest.length) { setCursor(null); setDonePages([]) } // nema stavki -> "Dodaj stavke" kreće od prve
    if (editingId === id) resetWork()
  }


  // ---------------- klik / crtanje na dokumentu ----------------
  /** Vraća true ako je klik iskorišten (inače App kopira tekst bloka). */
  function handleRegion(pageIndex, bbox) {
    if (mode === 'map' && activeField) {
      if (draft.page !== null && draft.page !== pageIndex && Object.values(draft.regions).some((r) => r.length)) {
        setNotice('Sva polja jedne stavke moraju biti na istoj stranici.')
        return true
      }
      setDraft((d) => ({ ...d, page: pageIndex, regions: toggleRegion(d.regions, activeField, bbox) }))
      return true
    }
    if (mode === 'review' && correcting && activeField) {
      if (pageIndex !== proposal.page) {
        setNotice('Polje mora biti na istoj stranici kao stavka.')
        return true
      }
      const words = pageWords(doc.pages[pageIndex])
      setProposal((p) => {
        const regions = toggleRegion(p.regions, activeField, bbox)
        const next = { ...p, regions, values: { ...p.values, [activeField]: textInRegions(words, regions[activeField]) } }
        setTimeout(() => rereadFields(next, activeField), 0)
        return next
      })
      return true
    }
    if (mode === 'pick') {
      const word = anchorWordInRegion(pageWords(doc.pages[pageIndex]), bbox, template)
      if (!word) setNotice('U tom okviru nema teksta. Klikni drugi okvir.')
      else proposeAt(pageIndex, word)
      return true
    }
    return false
  }

  // tekst polja u mapiranju (pregled što je uhvaćeno)
  const draftValues = useMemo(() => {
    if (!doc || draft.page === null) return {}
    const words = pageWords(doc.pages[draft.page])
    return Object.fromEntries(Object.entries(draft.regions).map(([k, r]) => [k, textInRegions(words, r)]))
  }, [doc, draft])

  // gotove stranice: označene kad je javljeno "nema više stavki", ili ako već postoje stavke na kasnijoj stranici
  const lastItemPage = items.reduce((m, it) => Math.max(m, it.page), -1)
  const completedPages = new Set([...donePages, ...items.filter((it) => it.page < lastItemPage).map((it) => it.page)])

  return {
    completedPages, savedAt, saveNow, exportedAt, setExportedAt, header, headerField, setHeaderField, setHeaderValue, headerFromBlock, headerCollapsed, setHeaderCollapsed,
    reading, anchorAcc, anchorLabel, editingTemplateId, startEditTemplate, deleteTemplate,
    templates, template, templateId, selectTemplate, mode, draft, setDraft, draftValues, activeField, setActiveField,
    drawMode, setDrawMode, correcting, setCorrecting, items, cursor, proposal, editingId, notice, setNotice,
    startMapping, clearDraftField, saveTemplate, nextItem, startPickAnchor, confirmItem, skipItem, cancelReview,
    setValue, clearProposalField, updateTemplate, editItem, deleteItem, handleRegion, resetWork,
  }
}
