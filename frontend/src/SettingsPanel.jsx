// Postavke OCR-a. Vrijede samo za skenirane stranice (tekstualni PDF se ne OCR-a).

export const DEFAULT_SETTINGS = {
  min_conf: 0,
  deshear: true,
  remove_lines: true,
  split_at_lines: true,
  psm: 3,
  dpi: 300,
  fix_numbers: true,
}

const PSM_OPTIONS = [
  [3, 'Automatski raspored'],
  [4, 'Stupci'],
  [6, 'Jedan blok teksta'],
  [11, 'Razbacani komadići teksta'],
]

export default function SettingsPanel({ settings, onChange, onReprocess, canReprocess, busy }) {
  const set = (key, value) => onChange({ ...settings, [key]: value })

  return (
    <fieldset className="settings" disabled={busy}>
      <legend>Postavke prepoznavanja (za skenove)</legend>

      <label title="Ako su okomite crte tablice nagnute (papir je u skeneru proklizao), a retci ravni, izravna ih. Postojeće poravnanje redaka radi uvijek.">
        <input type="checkbox" checked={settings.deshear ?? true}
          onChange={(e) => set('deshear', e.target.checked)} />
        Izravnaj okomite crte
      </label>

      <label title="Prije čitanja obriše crte tablice, da ne prolaze kroz brojeve i slova.">
        <input type="checkbox" checked={settings.remove_lines}
          onChange={(e) => set('remove_lines', e.target.checked)} />
        Ukloni linije tablice
      </label>

      <label title="Riječi s dvije strane crte tablice se ne spajaju u isti okvir (npr. količina i šifra). Isključi ako ti negdje razdvaja tekst koji ide zajedno.">
        <input type="checkbox" checked={settings.split_at_lines ?? true}
          onChange={(e) => set('split_at_lines', e.target.checked)} />
        Crte dijele okvire
      </label>

      <label title="U riječima koje su većinom brojke zamijeni slova koja liče na znamenke (B→8, O→0, l→1).">
        <input type="checkbox" checked={settings.fix_numbers}
          onChange={(e) => set('fix_numbers', e.target.checked)} />
        Popravi brojeve
      </label>

      <label title="Veća rezolucija bolje čita sitna slova, ali je sporija.">
        Rezolucija:{' '}
        <select value={settings.dpi} onChange={(e) => set('dpi', Number(e.target.value))}>
          {[200, 300, 400].map((v) => <option key={v} value={v}>{v} DPI</option>)}
        </select>
      </label>

      <button type="button" onClick={onReprocess} disabled={!canReprocess || busy}>
        Obradi ponovno
      </button>
      <button type="button" className="link" onClick={() => onChange(DEFAULT_SETTINGS)}>
        Vrati zadano
      </button>

      <div className="advanced">
        <span className="advanced-title">Napredno:</span>
        <label title="Riječi u koje je OCR manje siguran od ovog postotka se ne prikazuju. 0 = prikaži sve.">
        Min. pouzdanost: <b>{settings.min_conf}%</b>
        <input type="range" min="0" max="95" step="5" value={settings.min_conf}
          onChange={(e) => set('min_conf', Number(e.target.value))} />
        </label>

        <label title="Kako OCR gleda raspored teksta na stranici.">
        Način čitanja:{' '}
        <select value={settings.psm} onChange={(e) => set('psm', Number(e.target.value))}>
          {PSM_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        </label>

      </div>
    </fieldset>
  )
}
