// Učitani računi: popis svih obrađenih računa s paginacijom, otvaranjem i preuzimanjem (CSV, Excel).
import { useEffect, useState } from 'react'
import { listDocuments } from './api.js'
import Icon from './Icon.jsx'

const PAGE_SIZE = 10
const STATUS = { novo: 'Novo', 'u tijeku': 'U tijeku', izvezeno: 'Izvezeno' }

const fmtDate = (ts) => new Date(ts * 1000).toLocaleString('hr-HR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

export default function DocumentsDialog({ currentId, onOpen, onClose }) {
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = (p) => listDocuments(p, PAGE_SIZE).then(setData).catch((e) => setError(e.message))
  useEffect(() => { load(page) }, [page])
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1
  // nakon preuzimanja se status promijeni u "Izvezeno"
  const afterDownload = () => setTimeout(() => load(page), 800)

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Učitani računi {data && <small>({data.total})</small>}</h2>
          <button type="button" className="close" onClick={onClose} title="Zatvori (Esc)"><Icon name="x" size={20} /></button>
        </div>
        {error && <div className="error">{error}</div>}
        <table className="docs">
          <thead>
            <tr><th>Učitano</th><th>Datoteka</th><th>Dobavljač</th><th>Broj računa</th><th>Str.</th><th>Stavke</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {data?.documents.map((d) => (
              <tr key={d.id} className={d.id === currentId ? 'current' : ''} onDoubleClick={() => onOpen(d.id)}>
                <td className="nowrap">{fmtDate(d.created)}</td>
                <td className="filename" title={d.filename}>{d.filename}</td>
                <td>{d.supplier || <span className="muted">—</span>}</td>
                <td>{d.invoice_no || <span className="muted">—</span>}</td>
                <td className="num">{d.pages}</td>
                <td className="num">{d.items}</td>
                <td><span className={`status ${d.status.replace(' ', '-')}`}>{STATUS[d.status] || d.status}</span></td>
                <td className="actions">
                  <button type="button" className="primary" onClick={() => onOpen(d.id)} title="Pregled i uređivanje">Otvori</button>
                  <a href={`/api/documents/${d.id}/export.csv`} onClick={afterDownload} title="Preuzmi CSV (zaglavlje + stavke)">CSV</a>
                  <a href={`/api/documents/${d.id}/export.xlsx`} onClick={afterDownload} title="Preuzmi Excel">Excel</a>
                </td>
              </tr>
            ))}
            {data && !data.documents.length && (
              <tr><td colSpan={8} className="muted center">Još nema učitanih računa.</td></tr>
            )}
          </tbody>
        </table>
        <div className="pager">
          <button type="button" onClick={() => setPage(1)} disabled={page <= 1} title="Prva"><Icon name="chevronLeft" size={14} /><Icon name="chevronLeft" size={14} className="dbl" /></button>
          <button type="button" onClick={() => setPage(page - 1)} disabled={page <= 1}><Icon name="chevronLeft" size={14} /> Prethodna</button>
          <span>Stranica {page} od {pages}</span>
          <button type="button" onClick={() => setPage(page + 1)} disabled={page >= pages}>Sljedeća <Icon name="chevronRight" size={14} /></button>
          <button type="button" onClick={() => setPage(pages)} disabled={page >= pages} title="Zadnja"><Icon name="chevronRight" size={14} /><Icon name="chevronRight" size={14} className="dbl" /></button>
        </div>
      </div>
    </div>
  )
}
