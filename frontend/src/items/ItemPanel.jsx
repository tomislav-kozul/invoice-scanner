// Desni panel: odabir predloška, mapiranje stavke, pregled stavke prije dodavanja.
import { useEffect, useState } from 'react'
import { FIELDS, FIELD_BY_KEY, FIELD_TYPES, fieldType } from './fields.js'
import Icon from '../Icon.jsx'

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
      <Icon name="pencil" size={14} /> {w.drawMode ? 'Crtanje uključeno' : 'Nacrtaj okvir'}
    </button>
  )
}

/** Popis dopuštenih vrijednosti polja: svaka u svom retku, prva je zadana. */
function OptionsEditor({ options, onChange }) {
  const [text, setText] = useState('')
  const add = () => {
    const v = text.trim()
    if (v && !options.includes(v)) onChange([...options, v])
    setText('')
  }
  const makeDefault = (i) => onChange([options[i], ...options.filter((_, j) => j !== i)])
  return (
    <div className="options-editor">
      <div className="options-title">Dopuštene vrijednosti (od pročitanog se uzme najsličnija):</div>
      {options.length === 0 && <div className="options-empty">Još nema vrijednosti. Upiši prvu ispod (npr. B1).</div>}
      {options.map((o, i) => (
        <div key={o} className="option-row">
          <span className="option-value">{o}</span>
          {i === 0
            ? <span className="chip chip-static ok" title="Ova se uzme ako se ništa ne pročita"><Icon name="check" size={12} /> zadana</span>
            : <button type="button" className="chip" onClick={() => makeDefault(i)}>postavi kao zadanu</button>}
          <button type="button" className="icon-btn sm danger" title="Ukloni vrijednost"
            onClick={() => onChange(options.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
        </div>
      ))}
      <div className="option-add">
        <input value={text} placeholder="nova vrijednost, npr. B1" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" onClick={add} disabled={!text.trim()}><Icon name="plus" size={14} /> Dodaj</button>
      </div>
    </div>
  )
}

/** Odabir tipa polja (i dopuštenih vrijednosti za popis) kod mapiranja predloška. */
function TypePicker({ value, onChange }) {
  const stop = (e) => e.stopPropagation()
  return (
    <div className="type-picker" onClick={stop}>
      <label className="type-select">Tip polja:
        <select value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value })}
          title="Što polje sadrži. Pročitani tekst se svede na taj tip (npr. broj: 2n postaje 2).">
          {FIELD_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </label>
      {value.type === 'list' && (
        <OptionsEditor options={value.options} onChange={(options) => onChange({ ...value, options })} />
      )}
    </div>
  )
}

function MappingForm({ w }) {
  const editing = w.editingTemplateId ? w.templates.find((t) => t.id === w.editingTemplateId) : null
  const [supplier, setSupplier] = useState(editing?.supplier || '')
  const [name, setName] = useState(editing?.name || '')
  const [types, setTypes] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, fieldType(editing, f.key)])))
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
                <button type="button" className="chip" title="Dodaj još okvira ovom polju"
                  onClick={(e) => { e.stopPropagation(); w.setActiveField(f.key) }}><Icon name="plus" size={12} /> dodaj još</button>
                <button type="button" className="chip" onClick={(e) => { e.stopPropagation(); w.clearDraftField(f.key) }}><Icon name="x" size={12} /> očisti</button>
              </span>
            )}
            {regs.length > 0 && w.draft.anchorField !== f.key && (
              <TypePicker value={types[f.key]} onChange={(t) => setTypes((all) => ({ ...all, [f.key]: t }))} />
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
        <button type="button" className="primary" onClick={() => w.saveTemplate(supplier, name, savedTypes(types, w.draft))}>Spremi predložak</button>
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

/** U predložak se spremaju tipovi samo označenih polja (sidro je uvijek tekst). */
function savedTypes(types, draft) {
  return Object.fromEntries(Object.entries(types)
    .filter(([k]) => (draft.regions[k] || []).length && k !== draft.anchorField)
    .map(([k, t]) => [k, t.type === 'list' ? t : { type: t.type }]))
}

/** Ispod polja u pregledu: što je OCR stvarno pročitao, kad se razlikuje od upisane vrijednosti. */
function OcrNote({ ocr }) {
  if (!ocr || ocr.status === 'ok') return null
  const raw = ocr.raw ? `„${ocr.raw}“` : '(ništa)'
  return ocr.status === 'doubt'
    ? <div className="ocr-note doubt"><Icon name="alert" size={13} /> Pročitano {raw}. Provjeri!</div>
    : <div className="ocr-note">pročitano {raw}</div>
}

/** Uputa kod odabira sidra: točno koji element treba kliknuti. */
export function PickHint({ w }) {
  const color = FIELD_BY_KEY[w.template?.anchor_field]?.color || '#222'
  return (
    <div className="pick-hint" style={{ borderColor: color }}>
      <div className="pick-text">
        <Icon name="pointer" size={14} /> Klikni na dokumentu <b style={{ color }}>{w.anchorLabel}</b> prve stavke od koje želiš nastaviti
        (npr. prve stavke na idućoj stranici).
      </div>
      <button type="button" className="pick-cancel" onClick={w.resetWork}>Odustani <kbd>Esc</kbd></button>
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
        const ocr = p.ocr?.[k]
        return (
          <FieldRow key={k} field={f} active={w.correcting && w.activeField === k}
            onSelect={() => w.correcting && w.setActiveField(k)}>
            {w.correcting && (
              <button type="button" className="chip" onClick={(e) => { e.stopPropagation(); w.clearProposalField(k) }}><Icon name="x" size={12} /> očisti</button>
            )}
            <input className="field-input" value={p.values[k] || ''} onChange={(e) => w.setValue(k, e.target.value)}
              onClick={(e) => e.stopPropagation()}
              style={{ borderColor: ocr?.status === 'doubt' ? '#d00' : f.color }} />
            <OcrNote ocr={ocr} />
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
      <button type="button" className="primary big-btn" onClick={w.confirmItem} disabled={w.reading}>
        {w.editingId ? 'Spremi izmjene' : 'Dodaj'} <kbd>Enter</kbd>
      </button>
      <div className="row fill-row">
        <button type="button" className={w.correcting ? 'on' : ''}
          onClick={() => { w.setCorrecting(!w.correcting); w.setActiveField(null); w.setDrawMode(false) }}>
          Ispravi
        </button>
        {!w.editingId && <button type="button" onClick={w.skipItem} title="Ovaj redak nije stavka">Preskoči</button>}
        <button type="button" onClick={w.cancelReview}>Odustani <kbd>Esc</kbd></button>
      </div>
    </div>
  )
}

/** Prečaci: F2 Dodaj stavke, F3 Odaberi šifru, Enter Dodaj (u pregledu stavke), Esc Odustani. */
function useShortcuts(w, hasDoc) {
  useEffect(() => {
    function onKey(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      const canAdd = hasDoc && w.template && w.mode !== 'map'
      if (e.key === 'F2') {
        e.preventDefault()
        if (canAdd && w.mode !== 'review') w.nextItem()
      } else if (e.key === 'F3') {
        e.preventDefault()
        if (canAdd) w.startPickAnchor()
      } else if (e.key === 'Enter' && w.mode === 'review' && w.proposal) {
        // Enter na gumbu ga klikne (npr. Preskoči), pa se tada ne dodaje stavka
        if (e.target.tagName === 'BUTTON' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return
        if (e.target.closest?.('.big-section')) return // Enter u polju zaglavlja ne dodaje stavku
        e.preventDefault()
        if (!w.reading) w.confirmItem()
      } else if (e.key === 'Escape' && (w.mode === 'review' || w.mode === 'pick')) {
        w.cancelReview()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}

export default function ItemPanel({ w, hasDoc, header }) {
  useShortcuts(w, hasDoc)
  return (
    <aside className="side right">
      {header}
      <h2 className="big-title">Stavke</h2>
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
        // crta ispod se vidi samo kad je ispod otvoren pregled stavke
        <div className={`panel-section${w.mode === 'review' && w.proposal ? '' : ' no-line'}`}>
          <h3>Dodavanje stavki</h3>
          <div className="row">
            <button type="button" className="primary" onClick={() => w.nextItem()}
              disabled={!hasDoc || !w.template || w.mode === 'review'}
              title={w.template ? '' : 'Najprije spremi ili odaberi predložak'}>
              Dodaj stavke <kbd>F2</kbd>
            </button>
            <button type="button" onClick={w.startPickAnchor} disabled={!hasDoc || !w.template}
              title="Ručno odaberi stavku od koje se nastavlja (npr. na idućoj stranici)">
              Odaberi {w.anchorAcc} <kbd>F3</kbd>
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
