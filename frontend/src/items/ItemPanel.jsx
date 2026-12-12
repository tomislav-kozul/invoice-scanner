// Desni panel: odabir predloška, mapiranje stavke, pregled stavke prije dodavanja.
import { useState } from 'react'
import { FIELDS, FIELD_BY_KEY } from './fields.js'

function FieldRow({ field, active, onSelect, children }) {
  return (
    <div className={`field-row${active ? ' active' : ''}`} onClick={onSelect} style={{ '--c': field.color }}>
      <span className="dot" style={{ background: field.color }} />
      <span className="field-name">{field.label}</span>
      {children}
    </div>
  )
}

function DrawToggle({ w }) {
  return (
    <button type="button" className={w.drawMode ? 'on' : ''} onClick={() => w.setDrawMode(!w.drawMode)}
      title="Povuci mišem vlastiti okvir na dokumentu, ako OCR okviri ne odgovaraju">
      {w.drawMode ? '✏ Crtanje uključeno' : '✏ Nacrtaj okvir'}
    </button>
  )
}

function MappingForm({ w }) {
  const editing = w.editingTemplateId ? w.templates.find((t) => t.id === w.editingTemplateId) : null
  const [supplier, setSupplier] = useState(editing?.supplier || '')
  const [name, setName] = useState(editing?.name || '')
  const suppliers = [...new Set(w.templates.map((t) => t.supplier))]

  return (
    <div className="panel-section">
      <h3>{editing ? 'Uredi predložak' : 'Mapiraj stavku'}</h3>
      <p className="hint">
        Klikni polje ovdje, pa okvir na dokumentu. Za isto polje možeš kliknuti više okvira.
        Ponovni klik na okvir ga makne. Označi jednu cijelu stavku (prvu u tablici).
      </p>
      {FIELDS.map((f) => {
        const regs = w.draft.regions[f.key] || []
        return (
          <FieldRow key={f.key} field={f} active={w.activeField === f.key} onSelect={() => w.setActiveField(f.key)}>
            <label className="anchor-radio" title="Sidro: po ovom polju se traži početak svake stavke"
              onClick={(e) => e.stopPropagation()}>
              <input type="radio" name="anchor" checked={w.draft.anchorField === f.key}
                onChange={() => w.setDraft((d) => ({ ...d, anchorField: f.key }))} /> sidro
            </label>
            <div className="field-value">
              {regs.length ? w.draftValues[f.key] || <i>(prazno)</i> : <i>nije označeno</i>}
            </div>
            {regs.length > 0 && (
              <span className="field-actions">
                {regs.length} okv.
                <button type="button" className="link" title="Dodaj još okvira ovom polju"
                  onClick={(e) => { e.stopPropagation(); w.setActiveField(f.key) }}>+ dodaj još</button>
                <button type="button" className="link" onClick={(e) => { e.stopPropagation(); w.clearDraftField(f.key) }}>očisti</button>
              </span>
            )}
          </FieldRow>
        )
      })}
      <div className="row"><DrawToggle w={w} /></div>

      <label className="stack">Dobavljač
        <input list="suppliers" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="npr. Instrumentation Laboratory" />
        <datalist id="suppliers">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
      </label>
      <label className="stack">Naziv predloška (opcionalno)
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="npr. standardni račun" />
      </label>
      <div className="row">
        <button type="button" className="primary" onClick={() => w.saveTemplate(supplier, name)}>Spremi predložak</button>
        <button type="button" onClick={w.resetWork}>Odustani</button>
      </div>
      {editing && (
        <div className="row">
          <button type="button" className="danger-btn" onClick={w.deleteTemplate}>Obriši predložak</button>
        </div>
      )}
    </div>
  )
}

/** Uputa kod odabira sidra: točno koji element treba kliknuti. */
export function PickHint({ w }) {
  const color = FIELD_BY_KEY[w.template?.anchor_field]?.color || '#222'
  return (
    <div className="pick-hint" style={{ borderColor: color }}>
      👉 Klikni na dokumentu <b style={{ color }}>{w.anchorLabel}</b> prve stavke od koje želiš nastaviti
      (npr. prve stavke na idućoj stranici).
      <button type="button" className="link" onClick={w.resetWork}>odustani</button>
    </div>
  )
}

function ReviewForm({ w }) {
  const p = w.proposal
  const keys = FIELDS.map((f) => f.key).filter((k) => k in (w.template?.fields || {}) || k in p.values)
  return (
    <div className="panel-section">
      <h3>{w.editingId ? 'Uredi stavku' : 'Pregledaj stavku'} <small>(str. {p.page + 1})</small>
        {w.reading && <small className="reading"> · čitam polja…</small>}</h3>
      <p className="hint">
        {w.correcting
          ? 'Klikni polje, pa okvir(e) na dokumentu. Tekst možeš i upisati ručno.'
          : 'Provjeri jesu li polja dobro uhvaćena. Boje odgovaraju okvirima na dokumentu.'}
      </p>
      {keys.map((k) => {
        const f = FIELD_BY_KEY[k]
        return (
          <FieldRow key={k} field={f} active={w.correcting && w.activeField === k}
            onSelect={() => w.correcting && w.setActiveField(k)}>
            {w.correcting && (
              <button type="button" className="link" onClick={(e) => { e.stopPropagation(); w.clearProposalField(k) }}>očisti</button>
            )}
            <input className="field-input" value={p.values[k] || ''} onChange={(e) => w.setValue(k, e.target.value)}
              onClick={(e) => e.stopPropagation()} style={{ borderColor: f.color }} />
          </FieldRow>
        )
      })}
      {w.correcting && (
        <div className="row">
          <DrawToggle w={w} />
          {!w.editingId && (
            <button type="button" onClick={w.updateTemplate} title="Okviri ove stavke postaju okviri predloška">
              Ažuriraj predložak
            </button>
          )}
        </div>
      )}
      <div className="row">
        <button type="button" className="primary" onClick={w.confirmItem} disabled={w.reading}>{w.editingId ? 'Spremi izmjene' : 'Dodaj'}</button>
        <button type="button" className={w.correcting ? 'on' : ''}
          onClick={() => { w.setCorrecting(!w.correcting); w.setActiveField(null); w.setDrawMode(false) }}>
          Ispravi
        </button>
        {!w.editingId && <button type="button" onClick={w.skipItem} title="Ovaj redak nije stavka">Preskoči</button>}
        <button type="button" onClick={w.cancelReview}>Odustani</button>
      </div>
    </div>
  )
}

export default function ItemPanel({ w, hasDoc }) {
  return (
    <aside className="side right">
      <div className="panel-section">
        <h3>Predložak stavki</h3>
        <select value={w.templateId || ''} onChange={(e) => w.selectTemplate(e.target.value)} disabled={w.mode === 'map'}>
          <option value="">— odaberi predložak —</option>
          {w.templates.map((t) => (
            <option key={t.id} value={t.id}>{t.supplier}{t.name ? ` · ${t.name}` : ''}</option>
          ))}
        </select>
        <div className="row">
          <button type="button" onClick={w.startMapping} disabled={!hasDoc || w.mode === 'map'}>Mapiraj novu stavku</button>
          <button type="button" onClick={w.startEditTemplate} disabled={!hasDoc || !w.template || w.mode === 'map'}
            title="Promijeni okvire polja odabranog predloška">Uredi predložak</button>
        </div>
      </div>

      {w.mode !== 'map' && (
        <div className="panel-section">
          <div className="row">
            <button type="button" className="primary" onClick={() => w.nextItem()}
              disabled={!hasDoc || !w.template || w.mode === 'review'}
              title={w.template ? '' : 'Najprije spremi ili odaberi predložak'}>
              Dodaj stavke
            </button>
            <button type="button" onClick={w.startPickAnchor} disabled={!hasDoc || !w.template}
              title="Ručno odaberi stavku od koje se nastavlja (npr. na idućoj stranici)">
              Odaberi {w.anchorAcc}
            </button>
          </div>
          {w.mode === 'pick' && <PickHint w={w} />}
        </div>
      )}

      {w.notice && <div className="notice">{w.notice}</div>}
      {w.mode === 'map' && <MappingForm key={w.editingTemplateId || 'new'} w={w} />}
      {w.mode === 'review' && w.proposal && <ReviewForm w={w} />}
    </aside>
  )
}
