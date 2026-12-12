// Sekcija Zaglavlje: generički podaci računa. Klikni polje, pa okvir na dokumentu (ili upiši ručno).
// Kad je zaglavlje popunjeno, skupi se u jedan redak da ne zauzima mjesto.
import { HEADER_COLOR, HEADER_FIELDS } from '../items/fields.js'
import Icon from '../Icon.jsx'

export default function HeaderPanel({ w, hasDoc }) {
  const h = w.header
  const filled = HEADER_FIELDS.filter((f) => h[f.key]?.value).length

  if (w.headerCollapsed) {
    const summary = [h.broj_racuna?.value && `br. ${h.broj_racuna.value}`, h.dobavljac?.value, h.ukupno?.value]
      .filter(Boolean).join(' · ')
    return (
      <section className="big-section">
        <h2 className="big-title">Zaglavlje <span className="ok-badge"><Icon name="check" size={13} /> {filled}/{HEADER_FIELDS.length}</span></h2>
        <div className="header-summary" onClick={() => w.setHeaderCollapsed(false)} title="Klikni za uređivanje zaglavlja">
          <span>{summary || 'popunjeno'}</span>
        </div>
        <button type="button" className="header-edit" onClick={() => w.setHeaderCollapsed(false)}>
          <Icon name="pencil" size={14} /> Uredi zaglavlje
        </button>
      </section>
    )
  }

  return (
    <section className="big-section">
      <h2 className="big-title">Zaglavlje <small>{filled}/{HEADER_FIELDS.length}</small></h2>
      <p className="hint">Klikni polje, pa okvir na dokumentu. Vrijednost možeš i upisati ili ispraviti ručno.</p>
      {HEADER_FIELDS.map((f) => {
        const active = w.headerField === f.key
        return (
          <div key={f.key} className={`field-row${active ? ' active' : ''}`} style={{ '--c': HEADER_COLOR }}
            onClick={() => hasDoc && w.setHeaderField(active ? null : f.key)}>
            <span className="field-name">{f.label}</span>
            {h[f.key]?.bbox && (
              <button type="button" className="chip" onClick={(e) => { e.stopPropagation(); w.setHeaderValue(f.key, null) }}><Icon name="x" size={12} /> očisti</button>
            )}
            <input className="field-input" value={h[f.key]?.value || ''} placeholder={active ? 'klikni okvir na dokumentu…' : ''}
              onClick={(e) => e.stopPropagation()} onFocus={() => w.setHeaderField(f.key)}
              onChange={(e) => w.setHeaderValue(f.key, { ...h[f.key], value: e.target.value })}
              style={{ borderColor: active ? HEADER_COLOR : '#ccc' }} />
          </div>
        )
      })}
      <div className="row">
        <button type="button" className="primary" onClick={() => { w.setHeaderField(null); w.setHeaderCollapsed(true) }}>
          Gotovo
        </button>
      </div>
    </section>
  )
}
