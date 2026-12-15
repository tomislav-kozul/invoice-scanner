import { useEffect, useRef, useState } from 'react'
import { getDocument, getProgress, reprocess, uploadPdf } from './api.js'
import PageView from './PageView.jsx'
import SettingsPanel, { DEFAULT_SETTINGS, SETTINGS_VERSION } from './SettingsPanel.jsx'
import DocumentsDialog from './DocumentsDialog.jsx'
import SumCheck from './items/SumCheck.jsx'
import { sumCheck } from './items/amount.js'
import ItemPanel, { PickHint } from './items/ItemPanel.jsx'
import ItemsList from './items/ItemsList.jsx'
import HeaderPanel from './header/HeaderPanel.jsx'
import useItems from './items/useItems.js'
import { FIELD_BY_KEY, HEADER_COLOR, HEADER_FIELDS } from './items/fields.js'
import Icon from './Icon.jsx'

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('ocrSettings') || '{}')
    // nova zadana vrijednost (npr. 400 DPI) vrijedi i za one koji su postavke već spremili
    if (Number(localStorage.getItem('ocrSettingsVersion')) !== SETTINGS_VERSION) delete saved.dpi
    delete saved.remove_marks // stara postavka, zamijenjena s "Račun u boji" (color_invoice)
    return { ...DEFAULT_SETTINGS, ...saved }
  } catch {
    return DEFAULT_SETTINGS
  }
}

// Moderni Clipboard API radi samo na localhostu ili https-u. Kad se aplikacija
// otvara s drugog računala (http://192.168...), koristi se stariji način.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch { /* probaj stari način */ }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  if (!ok) throw new Error('copy failed')
}

/** Traka napretka obrade: koliko je stranica gotovo. */
function ProgressBar({ progress }) {
  const total = progress?.total || 0
  const done = progress?.done || 0
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div className="progress">
      <div className="progress-text">
        {total
          ? (done < total ? `Obrađujem stranicu ${done + 1} od ${total}…` : 'Završavam…')
          : 'Pripremam dokument…'}
        <b>{pct}%</b>
      </div>
      <div className="progress-track"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

/** Ručka između stupaca: povlačenjem ulijevo stupac desno od nje postaje širi. */
function Resizer({ width, onChange, min = 200, max = 900 }) {
  function start(e) {
    e.preventDefault()
    const x0 = e.clientX
    const move = (ev) => onChange(Math.min(max, Math.max(min, width + (x0 - ev.clientX))))
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  return <div className="resizer" onMouseDown={start} title="Povuci za promjenu širine" />
}

/** Traka koraka: Zaglavlje → Stavke → Export, s kvačicom kad je korak gotov. */
function StepBar({ w, onHeader }) {
  const headerDone = w.headerCollapsed || HEADER_FIELDS.every((f) => w.header[f.key]?.value)
  const sc = sumCheck(w.items, w.header)
  const itemsDone = w.items.length > 0 && w.mode !== 'review'
  const steps = [
    { n: 1, label: 'Zaglavlje', done: headerDone, onClick: onHeader },
    { n: 2, label: `Stavke (${w.items.length})`, done: itemsDone, extra: <SumCheck w={w} compact /> },
  ]
  return (
    <div className="steps">
      {steps.map((st, i) => (
        <div key={st.n} className="step-wrap">
          {i > 0 && <span className="step-arrow"><Icon name="chevronRight" size={14} /></span>}
          <button type="button" className={`step${st.done ? ' done' : ''}`} onClick={st.onClick} disabled={!st.onClick}
            title={st.warn ? 'Zbroj stavki se ne slaže s osnovicom, provjeri prije exporta' : ''}>
            <span className="step-n">{st.done ? <Icon name="check" size={12} /> : st.n}</span> {st.label}
          </button>
          {st.extra}
        </div>
      ))}
    </div>
  )
}

/** Koje stranice prikazati u traci: sve ako ih je malo, inače prva, zadnja i par oko trenutne (… između). */
function pageList(total, current) {
  if (total <= 15) return [...Array(total).keys()]
  const show = new Set([0, 1, total - 2, total - 1])
  for (let i = current - 2; i <= current + 2; i++) if (i >= 0 && i < total) show.add(i)
  const sorted = [...show].sort((x, y) => x - y)
  const out = []
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(null) // null = "…"
    out.push(p)
  })
  return out
}

/** Skok na stranicu i zoom dokumenta (traka iznad stranica, ostaje vidljiva kod scrollanja). */
function PageNav({ pages, zoom, setZoom, completed }) {
  const [current, setCurrent] = useState(0)
  const [typed, setTyped] = useState('')
  useEffect(() => {
    const obs = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)
      if (vis[0]) setCurrent(Number(vis[0].target.id.replace('page-', '')))
    }, { threshold: [0.1, 0.3, 0.6] })
    pages.forEach((p) => { const el = document.getElementById(`page-${p.index}`); if (el) obs.observe(el) })
    return () => obs.disconnect()
  }, [pages])
  const go = (i) => document.getElementById(`page-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  function jump(e) {
    e.preventDefault()
    const n = Number(typed)
    if (n >= 1 && n <= pages.length) go(n - 1)
    setTyped('')
  }
  return (
    <div className="page-nav">
      <span className="muted">Str.</span>
      {pageList(pages.length, current).map((p, i) => (p === null
        ? <span key={`gap${i}`} className="gap">…</span>
        : <button key={p} type="button" onClick={() => go(p)}
            className={`${p === current ? 'on' : ''}${completed.has(p) ? ' done' : ''}`}
            title={completed.has(p) ? 'Sve stavke na ovoj stranici su dodane' : ''}>{p + 1}</button>))}
      <form className="page-jump" onSubmit={jump} title="Upiši broj stranice i stisni Enter">
        <input value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} placeholder={`1–${pages.length}`} />
        <button type="submit">Idi</button>
      </form>
      <span className="zoom">
        <button type="button" onClick={() => setZoom(Math.max(50, zoom - 10))} title="Smanji"><Icon name="minus" size={14} /></button>
        <button type="button" onClick={() => setZoom(100)} title="Vrati na 100 %">{zoom}%</button>
        <button type="button" onClick={() => setZoom(Math.min(250, zoom + 10))} title="Povećaj"><Icon name="plus" size={14} /></button>
      </span>
    </div>
  )
}

/** Lijevi sidebar: naziv aplikacije, učitavanje računa i popis učitanih računa. Može se skriti. */
function Sidebar({ visible, onToggle, loading, onFile, onDocs, showSettings, onSettings, settingsPanel }) {
  if (!visible) {
    return (
      <aside className="side app-nav collapsed" onClick={onToggle} title="Prikaži izbornik">
        <Icon name="chevronRight" />
        <span className="vertical">Invoice Scanner</span>
      </aside>
    )
  }
  return (
    <aside className="side app-nav">
      <div className="nav-head">
        <h1>Invoice Scanner</h1>
        <button type="button" className="icon-btn" onClick={onToggle} title="Sakrij izbornik"><Icon name="chevronLeft" /></button>
      </div>
      <label className={`nav-btn primary${loading ? ' disabled' : ''}`} title="Ili povuci PDF mišem u prozor">
        {loading ? 'Obrađujem…' : <><Icon name="upload" /> Učitaj novi račun</>}
        <input type="file" accept="application/pdf" onChange={onFile} disabled={loading} />
      </label>
      <button type="button" className="nav-btn" onClick={onDocs}><Icon name="files" /> Učitani računi</button>
      <button type="button" className={`nav-btn${showSettings ? ' on' : ''}`} onClick={onSettings}
        title="Postavke prepoznavanja"><Icon name="sliders" /> Postavke prepoznavanja <Icon name={showSettings ? 'chevronUp' : 'chevronDown'} size={14} className="push-right" /></button>
      {showSettings && settingsPanel}
      {!showSettings && <p className="hint">PDF možeš i povući mišem bilo gdje u prozor.</p>}

      <div className="brand nav-brand">by <img src="/zenoa-logo.png" alt="Zenoa" /></div>
    </aside>
  )
}

/** Vrijednost koja se pamti u pregledniku (širine stupaca, skriven popis). */
function useStored(key, initial) {
  const [v, setV] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? initial } catch { return initial }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [key, v])
  return [v, setV]
}

export default function App() {
  const [doc, setDoc] = useState(null)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(null) // {done, total} stranica dok traje obrada
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)
  const [settings, setSettings] = useState(loadSettings)
  const [panelW, setPanelW] = useStored('panelWidth', 360)   // zaglavlje + predložak stavki
  const [listW, setListW] = useStored('listWidth', 260)      // popis dodanih stavki
  const [showList, setShowList] = useStored('showList', true)
  const [showNav, setShowNav] = useStored('showNav', true)
  const [showSettings, setShowSettings] = useState(false)
  const [showDocs, setShowDocs] = useState(false)
  const [zoom, setZoom] = useStored('zoom', 100)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)

  // postavke se pamte u pregledniku
  useEffect(() => {
    localStorage.setItem('ocrSettings', JSON.stringify(settings))
    localStorage.setItem('ocrSettingsVersion', String(SETTINGS_VERSION))
  }, [settings])

  // PDF se može i povući mišem u prozor
  useEffect(() => {
    const hasFile = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
    const enter = (e) => { if (hasFile(e)) { e.preventDefault(); dragDepth.current++; setDragging(true) } }
    const over = (e) => { if (hasFile(e)) e.preventDefault() }
    const leave = () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) }
    const drop = (e) => {
      if (!hasFile(e)) return
      e.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      const file = [...e.dataTransfer.files].find((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
      if (!file) return setError('Povučena datoteka nije PDF.')
      uploadFile(file)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  })

  // adresa ?doc=<id> otvara već obrađeni dokument (npr. nakon osvježavanja stranice)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('doc')
    if (id) run(() => getDocument(id))
  }, [])

  async function run(action) {
    setLoading(true)
    setError(null)
    // oznaka posla: po njoj se pita poslužitelj koliko je stranica gotovo (traka napretka)
    const job = crypto.randomUUID()
    setProgress(null)
    const timer = setInterval(() => {
      getProgress(job).then((p) => p.total && setProgress(p)).catch(() => {})
    }, 700)
    try {
      const result = await action(job)
      setDoc(result)
      window.history.replaceState(null, '', `?doc=${result.id}`)
    } catch (err) {
      setError(err.message)
    } finally {
      clearInterval(timer)
      setProgress(null)
      setLoading(false)
    }
  }

  async function uploadFile(file) {
    if (loading) return
    setDoc(null)
    await run((job) => uploadPdf(file, settings, job))
  }

  async function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    await uploadFile(file)
    e.target.value = ''
  }

  function openDocument(id) {
    setShowDocs(false)
    if (id !== doc?.id) run(() => getDocument(id))
  }

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); w.saveNow() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function exportExcel() {
    if (!doc) return
    window.location.href = `/api/documents/${doc.id}/export.xlsx`
    w.setExportedAt(Math.floor(Date.now() / 1000))
  }

  const onReprocess = () => run((job) => reprocess(doc.id, settings, job))

  function notify(msg) {
    setToast(msg)
    clearTimeout(window.__toastTimer)
    window.__toastTimer = setTimeout(() => setToast(null), 2500)
  }

  const w = useItems(doc, notify)

  // klik na okvir bloka: u mapiranju/ispravljanju/odabiru sidra ide u stavke, inače kopira tekst
  function onBlockClick(pageIndex, block) {
    if (w.headerField) return w.headerFromBlock(pageIndex, block.bbox, block.text)
    if (!w.handleRegion(pageIndex, block.bbox)) copyBlock(block)
  }

  // okviri polja koji se crtaju preko stranice (mapiranje ili pregled stavke)
  function overlaysFor(pageIndex) {
    let regions = null
    let anchorField = null
    if (w.mode === 'map' && w.draft.page === pageIndex) {
      regions = w.draft.regions
      anchorField = w.draft.anchorField
    } else if (w.mode === 'review' && w.proposal?.page === pageIndex) {
      regions = w.proposal.regions
      anchorField = w.template?.anchor_field
    }
    const out = []
    // okviri zaglavlja (dok je zaglavlje otvoreno)
    if (!w.headerCollapsed) {
      for (const f of HEADER_FIELDS) {
        const e = w.header[f.key]
        if (e?.bbox && e.page === pageIndex) out.push({ bbox: e.bbox, color: HEADER_COLOR, label: f.label })
      }
    }
    if (!regions) return out
    for (const [key, list] of Object.entries(regions)) {
      list.forEach((bbox, i) => {
        const isAnchor = key === anchorField && i === 0
        out.push({
          bbox, color: FIELD_BY_KEY[key].color,
          label: FIELD_BY_KEY[key].label + (isAnchor ? ' ⚓' : ''),
          id: isAnchor && w.mode === 'review' ? 'proposal-anchor' : undefined,
        })
      })
    }
    return out
  }

  // dodane stavke: kvačica uz sidro i zeleno označena sva područja stavke (osim one koja se upravo uređuje)
  const itemsOn = (pageIndex) => w.items.filter((it) => it.page === pageIndex && it.id !== w.editingId)
  const marksFor = (pageIndex) =>
    itemsOn(pageIndex).map((it) => ({ bbox: it.anchor.bbox, text: it.values.opis || '' }))
  const doneFor = (pageIndex) =>
    itemsOn(pageIndex).flatMap((it) => Object.values(it.regions).flat())

  const busyWithItems = w.mode !== 'view'

  async function copyBlock(block) {
    try {
      await copyText(block.text)
      setToast(`Kopirano: ${block.text.replace(/\n/g, ' ↵ ')}`)
    } catch {
      setToast('Kopiranje nije uspjelo (preglednik ne dopušta pristup međuspremniku)')
    }
    clearTimeout(window.__toastTimer)
    window.__toastTimer = setTimeout(() => setToast(null), 2500)
  }

  return (
    <div className="app" style={{ gridTemplateColumns: `${showNav ? '290px' : '34px'} 14px minmax(0, 1fr) 14px ${panelW}px 14px ${showList ? `${listW}px` : '34px'}` }}>
      <Sidebar visible={showNav} onToggle={() => setShowNav(!showNav)} loading={loading} onFile={onFile} onDocs={() => setShowDocs(true)}
        showSettings={showSettings} onSettings={() => setShowSettings(!showSettings)}
        settingsPanel={<SettingsPanel settings={settings} onChange={setSettings} onReprocess={onReprocess} canReprocess={!!doc} busy={loading} />} />
      <div />
      <main>


      {error && <div className="error">{error}</div>}
      {loading && <ProgressBar progress={progress} />}
      {!doc && !loading && !error && (
        <div className="empty-drop">
          <b>Učitaj novi račun</b> gumbom lijevo ili ga <b>povuci mišem</b> ovdje.
          <div className="muted">Stare račune nađeš lijevo pod Učitani računi.</div>
        </div>
      )}

      {doc && !loading && (
        <div className="doc-toolbar">
          <div className="doc-bar">
            <div className="doc-name" title={`${doc.pages.reduce((n, p) => n + p.blocks.length, 0)} blokova · obrada ${doc.seconds}s`}>
              <b>{doc.filename}</b>
              <span className="muted">{doc.pages.length} str.</span>
            </div>
            <StepBar w={w} onHeader={() => w.setHeaderCollapsed(false)} />
            <div className="doc-actions">
              {w.savedAt && <span className="saved muted" title="Zadnje spremanje"><Icon name="check" size={13} /> {w.savedAt.toLocaleTimeString('hr-HR', { hour: '2-digit', minute: '2-digit' })}</span>}
              <button type="button" className="save-btn" onClick={() => w.saveNow()}
                title="Spremi stavke i zaglavlje (Ctrl+S). Sprema se i samo kod svake promjene."><Icon name="save" /> Spremi</button>
              <button type="button" className="export-btn" onClick={exportExcel}
                title={`Preuzmi Excel: 1. list zaglavlje, 2. list stavke${w.exportedAt ? ' (već izvezeno)' : ''}`}>
                <Icon name={w.exportedAt ? 'check' : 'download'} /> Export u Excel
              </button>
            </div>
          </div>
          <PageNav pages={doc.pages} zoom={zoom} setZoom={setZoom} completed={w.completedPages} />
        </div>
      )}

      {w.mode === 'pick' && <div className="sticky-hint"><PickHint w={w} /></div>}
      <div className="pages-scroll">
        <div className="pages" style={{ width: `${zoom}%` }}>
          {doc?.pages.map((page) => (
            <PageView key={page.index} page={page} onBlockClick={onBlockClick} completed={w.completedPages.has(page.index)}
              overlays={overlaysFor(page.index)} marks={marksFor(page.index)} done={doneFor(page.index)} dimBlocks={busyWithItems}
              drawMode={w.drawMode} onDraw={(pi, bbox) => w.handleRegion(pi, bbox)} />
          ))}
        </div>
      </div>
      </main>
      <Resizer width={panelW} onChange={setPanelW} min={280} />
      <ItemPanel w={w} hasDoc={!!doc} header={<HeaderPanel w={w} hasDoc={!!doc} />} />
      {showList ? <Resizer width={listW} onChange={setListW} min={180} /> : <div />}
      <ItemsList w={w} visible={showList} onToggle={() => setShowList(!showList)} />

      {toast && <div className="toast">{toast}</div>}
      {dragging && <div className="drop-overlay">Pusti PDF ovdje za učitavanje</div>}
      {showDocs && <DocumentsDialog currentId={doc?.id} onOpen={openDocument} onClose={() => setShowDocs(false)} />}
    </div>
  )
}
