// Postavke OCR-a. Vrijede samo za skenirane stranice (tekstualni PDF se ne OCR-a).
// Otvaraju se gumbom ⚙ u gornjem retku; rijetko mijenjane postavke su pod "Napredno".
import { useRef, useState } from 'react'
import Icon from './Icon.jsx'

export const SETTINGS_VERSION = 2 // povećaj kad se promijeni zadana vrijednost koju treba primijeniti svima

export const DEFAULT_SETTINGS = {
  min_conf: 0,
  deshear: true,
  remove_lines: true,
  color_invoice: false,
  split_at_lines: true,
  psm: 3,
  dpi: 400,
  fix_numbers: true,
}

const PSM_OPTIONS = [
  [3, 'Automatski raspored'],
  [4, 'Stupci'],
  [6, 'Jedan blok teksta'],
  [11, 'Razbacani komadići teksta'],
]

/** Kružić s "i": objašnjenje postavke (prikaže se kad prijeđeš mišem ili klikneš). */
export function Info({ text }) {
  const [open, setOpen] = useState(false) // otvoreno klikom
  const [hover, setHover] = useState(false)
  const [pos, setPos] = useState(null)
  const ref = useRef(null)
  // oblačić je "fixed" (iznad svega), da ga ne odreže rub sidebara ili panela
  function place() {
    const r = ref.current.getBoundingClientRect()
    const width = 280
    const left = Math.max(8, Math.min(r.left - 10, window.innerWidth - width - 8))
    setPos({ top: r.bottom + 6, left, width })
  }
  const shown = open || hover
  return (
    <span ref={ref} className={`info-dot${shown ? ' open' : ''}`} tabIndex={0}
      onMouseEnter={() => { place(); setHover(true) }} onMouseLeave={() => setHover(false)}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); place(); setOpen(!open) }} onBlur={() => setOpen(false)}>
      i{shown && pos && <span className="info-pop" style={{ display: 'block', position: 'fixed', ...pos }}>{text}</span>}
    </span>
  )
}

function Check({ label, info, checked, onChange }) {
  return (
    <span className="setting">
      <label><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
      <Info text={info} />
    </span>
  )
}

export default function SettingsPanel({ settings, onChange, onReprocess, canReprocess, busy }) {
  const set = (key, value) => onChange({ ...settings, [key]: value })
  const [advanced, setAdvanced] = useState(false)

  return (
    <fieldset className="settings" disabled={busy}>
      <div className="settings-title">Postavke prepoznavanja <span className="muted">(za skenove)</span></div>

      <Check label="Izravnaj okomite crte" checked={settings.deshear ?? true} onChange={(v) => set('deshear', v)}
        info="Kad papir u skeneru prokliže, retci su ravni, a okomite crte tablice nagnute. Ovo ih izravna, pa okviri polja bolje pogađaju stupce. Obično poravnanje redaka radi uvijek." />

      <Check label="Račun u boji" checked={settings.color_invoice ?? false} onChange={(v) => set('color_invoice', v)}
        info="Uključi samo za račune skenirane u boji, s markerom ili kemijskom u boji. Prije čitanja se boje neutraliziraju: marker nestane, tekst ispod njega postane crn, a rukom nacrtani kružići oko brojeva se obrišu. Slika stranice se prikazuje očišćena. Za čiste crno-bijele originale ostavi isključeno." />

      <Check label="Popravi brojeve" checked={settings.fix_numbers} onChange={(v) => set('fix_numbers', v)}
        info="U iznosima i datumima (riječi koje su većinom znamenke i imaju točku ili zarez) slova koja liče na znamenke zamijeni znamenkama: B→8, O→0, l→1. Šifre i lotovi se ne diraju." />

      <span className="setting">
        <label>Rezolucija{' '}
          <select value={settings.dpi} onChange={(e) => set('dpi', Number(e.target.value))}>
            {[200, 300, 400].map((v) => <option key={v} value={v}>{v} DPI</option>)}
          </select>
        </label>
        <Info text="Koliko se detaljno sken čita. Veća rezolucija bolje čita sitna slova i brojeve, ali je obrada sporija. 400 DPI je zadano." />
      </span>

      <button type="button" onClick={onReprocess} disabled={!canReprocess || busy}>Obradi ponovno</button>
      <button type="button" className="chip" onClick={() => onChange(DEFAULT_SETTINGS)}>Vrati zadano</button>

      <div className="advanced">
        <button type="button" className="link advanced-title" onClick={() => setAdvanced(!advanced)}>
          <Icon name={advanced ? 'chevronDown' : 'chevronRight'} size={14} /> Napredno
        </button>
        {advanced && (
          <>
            <Check label="Ukloni linije tablice" checked={settings.remove_lines} onChange={(v) => set('remove_lines', v)}
              info="Prije čitanja obriše crte tablice (samo za čitanje, slika ostaje ista). Crte koje prolaze kroz brojeve i slova inače jako zbunjuju OCR." />

            <Check label="Crte dijele okvire" checked={settings.split_at_lines ?? true} onChange={(v) => set('split_at_lines', v)}
              info="Riječi s dvije strane crte tablice se ne spajaju u isti okvir (npr. količina i šifra). Riječ koja leži preko crte ostaje cijela. Isključi ako ti razdvaja tekst koji ide zajedno." />

            <span className="setting">
              <label>Min. pouzdanost: <b>{settings.min_conf}%</b>{' '}
                <input type="range" min="0" max="95" step="5" value={settings.min_conf}
                  style={{ '--fill': `${(settings.min_conf / 95) * 100}%` }}
                  onChange={(e) => set('min_conf', Number(e.target.value))} />
              </label>
              <Info text="OCR za svaku riječ procijeni koliko je siguran (0–100 %). Riječi ispod ovog postotka se ne prikazuju. 0 % = prikaži sve (preporučeno): bolje je vidjeti krivo pročitanu riječ nego nikakvu." />
            </span>

            <span className="setting">
              <label>Način čitanja{' '}
                <select value={settings.psm} onChange={(e) => set('psm', Number(e.target.value))}>
                  {PSM_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </label>
              <Info text="Kakav je raspored teksta na stranici. Automatski raspored je najbolji za većinu računa. Stupci: kad se miješa tekst susjednih stupaca. Jedan blok: stranica kao jedan odlomak. Razbacani komadići: traži svaku riječ zasebno, ponekad uhvati sitnice (npr. brojeve u kružićima)." />
            </span>
          </>
        )}
      </div>
    </fieldset>
  )
}
