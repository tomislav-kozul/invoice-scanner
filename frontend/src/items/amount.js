// Pretvaranje iznosa s računa u broj: "6.843,20", "6,843.20", "1234.5", "1.234" ...
export function parseAmount(text) {
  if (!text) return null
  let s = String(text).replace(/[^\d.,-]/g, '')
  if (!/\d/.test(s)) return null
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // zadnji od dva znaka je decimalni
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (lastComma >= 0) {
    // jedan zarez = decimalni (hrvatski zapis), više zareza = tisućice (1,234,567)
    s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.')
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '') // 1.234 = tisuću dvjesto...
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export const formatAmount = (n) =>
  n == null ? '—' : n.toLocaleString('hr-HR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Kontrola: zbroj iznosa stavki prema osnovici iz zaglavlja. */
export function sumCheck(items, header) {
  const sum = items.reduce((acc, it) => acc + (parseAmount(it.values.iznos) || 0), 0)
  const missing = items.filter((it) => parseAmount(it.values.iznos) == null).length
  const base = parseAmount(header?.osnovica?.value)
  const ok = base != null && items.length > 0 && Math.abs(sum - base) < 0.015
  return { sum, base, missing, ok, diff: base == null ? null : sum - base }
}
