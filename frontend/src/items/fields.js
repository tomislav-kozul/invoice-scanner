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

// Tip polja: što polje sadrži. OCR rezultat se svede na taj tip (npr. "2n" -> "2" za broj).
export const FIELD_TYPES = [
  { key: 'text', label: 'Tekst' },
  { key: 'number', label: 'Broj' },
  { key: 'amount', label: 'Iznos' },
  { key: 'date', label: 'Datum' },
  { key: 'list', label: 'Popis vrijednosti' },
]

// prijedlog tipa za polja kojima tip još nije zadan u predlošku
const SUGGESTED = { kolicina: 'number', jed_cijena: 'amount', iznos: 'amount', datum_isteka: 'date' }

/** Tip polja u predlošku: {type, options}. */
export function fieldType(template, key) {
  const t = template?.types?.[key]
  if (t?.type) return { type: t.type, options: t.options || [] }
  return { type: SUGGESTED[key] || 'text', options: [] }
}

// Polja zaglavlja računa (generička, isto za sve dobavljače). Kasnije se usklađuju s OperaOpus uvozom.
export const HEADER_FIELDS = [
  { key: 'dobavljac', label: 'Dobavljač' },
  { key: 'oib', label: 'OIB / PDV broj dobavljača' },
  { key: 'broj_racuna', label: 'Broj računa' },
  { key: 'datum_racuna', label: 'Datum računa' },
  { key: 'datum_dospijeca', label: 'Datum dospijeća' },
  { key: 'valuta', label: 'Valuta' },
  { key: 'osnovica', label: 'Osnovica (bez PDV-a)' },
  { key: 'pdv', label: 'Iznos PDV-a' },
  { key: 'ukupno', label: 'Ukupno za platiti' },
]
export const HEADER_COLOR = '#0b7a75'
