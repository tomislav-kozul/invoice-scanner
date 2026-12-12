import { useEffect, useState } from 'react'
import { getDocument, getProgress, reprocess, uploadPdf } from './api.js'
import PageView from './PageView.jsx'
import SettingsPanel, { DEFAULT_SETTINGS } from './SettingsPanel.jsx'
import ItemPanel, { PickHint } from './items/ItemPanel.jsx'
import ItemsList from './items/ItemsList.jsx'
import HeaderPanel from './header/HeaderPanel.jsx'
import useItems from './items/useItems.js'
import { FIELD_BY_KEY, HEADER_COLOR, HEADER_FIELDS } from './items/fields.js'

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('ocrSettings') || '{}') }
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

  // postavke se pamte u pregledniku
  useEffect(() => localStorage.setItem('ocrSettings', JSON.stringify(settings)), [settings])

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

  async function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setDoc(null)
    await run((job) => uploadPdf(file, settings, job))
    e.target.value = ''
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
    <div className="app" style={{ gridTemplateColumns: `minmax(0, 1fr) 14px ${panelW}px 14px ${showList ? `${listW}px` : '34px'}` }}>
      <main>
      <header>
        <h1>Invoice Scanner</h1>
        <label className="upload">
          {loading ? 'Obrađujem…' : 'Učitaj PDF račun'}
          <input type="file" accept="application/pdf" onChange={onFile} disabled={loading} />
        </label>
        {doc && (
          <span className="meta">
            {doc.filename} · {doc.pages.length} str. ·{' '}
            {doc.pages.reduce((n, p) => n + p.blocks.length, 0)} blokova · obrada {doc.seconds}s
          </span>
        )}
        <a className={`export-btn${doc ? '' : ' disabled'}`} href={doc ? `/api/documents/${doc.id}/export.xlsx` : undefined}
          title="Preuzmi Excel: 1. list zaglavlje, 2. list stavke">⬇ Export u Excel</a>
      </header>

      <SettingsPanel settings={settings} onChange={setSettings} onReprocess={onReprocess}
        canReprocess={!!doc} busy={loading} />

      {error && <div className="error">{error}</div>}
      {loading && <ProgressBar progress={progress} />}
      {!doc && !loading && !error && (
        <div className="info">Učitaj PDF. Klik na obojeni okvir kopira njegov tekst.</div>
      )}

      {w.mode === 'pick' && <div className="sticky-hint"><PickHint w={w} /></div>}
      {doc?.pages.map((page) => (
        <PageView key={page.index} page={page} onBlockClick={onBlockClick}
          overlays={overlaysFor(page.index)} marks={marksFor(page.index)} done={doneFor(page.index)} dimBlocks={busyWithItems}
          drawMode={w.drawMode} onDraw={(pi, bbox) => w.handleRegion(pi, bbox)} />
      ))}
      </main>
      <Resizer width={panelW} onChange={setPanelW} min={280} />
      <ItemPanel w={w} hasDoc={!!doc} header={<HeaderPanel w={w} hasDoc={!!doc} />} />
      {showList ? <Resizer width={listW} onChange={setListW} min={180} /> : <div />}
      <ItemsList w={w} visible={showList} onToggle={() => setShowList(!showList)} />

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
