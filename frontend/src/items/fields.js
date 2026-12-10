// Polja jedne stavke računa. acc = oblik za rečenicu "klikni ___". Kasnije se usklađuju s XML-om za OperaOpus.
export const FIELDS = [
  { key: 'kolicina', label: 'Količina', acc: 'količinu', color: '#e6194b' },
  { key: 'sifra', label: 'Šifra', acc: 'šifru', color: '#4363d8' },
  { key: 'lot', label: 'Lot / serija', acc: 'lot', color: '#3cb44b' },
  { key: 'opis', label: 'Opis', acc: 'opis', color: '#f58231' },
  { key: 'datum_isteka', label: 'Datum isteka', acc: 'datum isteka', color: '#911eb4' },
  { key: 'jed_cijena', label: 'Jed. cijena', acc: 'jediničnu cijenu', color: '#0fa5b5' },
  { key: 'jedinica', label: 'Jedinica', acc: 'jedinicu', color: '#9a6324' },
  { key: 'iznos', label: 'Iznos', acc: 'iznos', color: '#d4239c' },
  { key: 'pdv', label: 'PDV', acc: 'PDV', color: '#6b8e23' },
]

export const FIELD_BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.key, f]))
export const DEFAULT_ANCHOR = 'sifra'
