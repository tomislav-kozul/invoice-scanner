// Geometrija stavki: sidro, traženje iduće stavke, izrezivanje teksta iz okvira.
// Sve koordinate su normalizirane (0-1) u odnosu na stranicu: [x0, y0, x1, y1].

/** Riječi stranice. Stariji rezultati nemaju riječi, pa se koriste blokovi. */
export function pageWords(page) {
  if (page.words?.length) return page.words
  return page.blocks.map((b) => ({ text: b.text.replace(/\n/g, ' '), bbox: b.bbox, conf: b.conf }))
}

/** "066701267" -> "999999999", "B40311" -> "A99999". Služi za prepoznavanje sidra iduće stavke. */
export function shapeOf(text) {
  return text.trim().replace(/\d/g, '9').replace(/[^\W\d_]/gu, 'A')
}

/**
 * Odgovara li riječ obliku sidra. Osim točnog oblika prihvaća i riječ u kojoj se oblik
 * nalazi kao dio, jer se rukom dopisani brojevi uz šifru često zalijepe za nju ("(_5,,066701148").
 */
export function matchesShape(text, shape) {
  if (shapeOf(text) === shape) return true
  return shape.length >= 4 && shapeRegex(shape).test(text)
}

/**
 * Iz "1066701123" izvuci dio oblika sidra. Kad ih ima više ("106670112" i "066701123"),
 * uzmi onaj koji ima najduži zajednički početak sa sidrom iz predloška ("066701101").
 */
function bestShapeMatch(text, anchor) {
  const re = new RegExp(`^${shapeRegex(anchor.shape).source}`, 'u')
  const prefixLen = (s) => { let i = 0; while (i < s.length && s[i] === anchor.text[i]) i++; return i }
  let best = null
  for (let i = 0; i < text.length; i++) {
    const m = text.slice(i).match(re)
    if (m && (!best || prefixLen(m[0]) >= prefixLen(best))) best = m[0]
  }
  return best
}

function shapeRegex(shape) {
  const pattern = shape.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/9/g, '\\d').replace(/A/g, '\\p{L}')
  return new RegExp(pattern, 'u')
}

const center = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]

/**
 * Riječi koje su barem napola unutar okvira (po površini). Tako se ne uvuče riječ iz susjednog
 * retka koja okvir samo dotiče (npr. "Flash" iz opisa iznad datuma).
 */
export function wordsInRegion(words, region, minOverlap = 0.5) {
  return words.filter((w) => {
    const [x0, y0, x1, y1] = w.bbox
    const ix = Math.min(x1, region[2]) - Math.max(x0, region[0])
    const iy = Math.min(y1, region[3]) - Math.max(y0, region[1])
    if (ix <= 0 || iy <= 0) return false
    const area = Math.max((x1 - x0) * (y1 - y0), 1e-9)
    return (ix * iy) / area >= minOverlap
  })
}

/** Tekst riječi posloženih u retke (odozgo prema dolje, slijeva nadesno), retci spojeni razmakom. */
export function wordsToText(words) {
  const sorted = [...words].sort((a, b) => center(a.bbox)[1] - center(b.bbox)[1])
  const lines = []
  for (const w of sorted) {
    const h = w.bbox[3] - w.bbox[1]
    const line = lines.find((l) => Math.abs(center(l[0].bbox)[1] - center(w.bbox)[1]) < h * 0.5)
    if (line) line.push(w)
    else lines.push([w])
  }
  return lines
    .map((l) => l.sort((a, b) => a.bbox[0] - b.bbox[0]).map((w) => w.text).join(' '))
    .join(' ')
}

export function textInRegions(words, regions) {
  const seen = new Set()
  const inside = []
  for (const r of regions || []) {
    for (const w of wordsInRegion(words, r)) {
      if (!seen.has(w)) { seen.add(w); inside.push(w) }
    }
  }
  return wordsToText(inside)
}

/** Iz okvira polja-sidra odabere riječ-sidro (najduža riječ; kod nje je oblik najpouzdaniji). */
export function pickAnchorWord(words, regions) {
  const inside = (regions || []).flatMap((r) => wordsInRegion(words, r))
  if (!inside.length) return null
  return inside.reduce((best, w) => (w.text.length > best.text.length ? w : best))
}

/** Iz kliknutog okvira na dokumentu uzmi riječ koja najbolje odgovara sidru predloška. */
export function anchorWordInRegion(words, region, template) {
  const inside = wordsInRegion(words, region)
  if (!inside.length) return null
  return inside.find((w) => shapeOf(w.text) === template.anchor.shape)
    || inside.find((w) => matchesShape(w.text, template.anchor.shape))
    || inside.reduce((best, w) => (w.text.length > best.text.length ? w : best))
}

function isAnchorCandidate(word, template) {
  if (!matchesShape(word.text, template.anchor.shape)) return false
  const [ax0, , ax1] = template.anchor.bbox
  const tol = Math.max(0.02, (ax1 - ax0) * 0.5)
  const cx = center(word.bbox)[0]
  return cx >= ax0 - tol && cx <= ax1 + tol // mora biti u istom stupcu kao sidro u predlošku
}

/** Prvo sidro ispod zadane visine na stranici (ili null). */
export function findAnchorBelow(page, template, afterY) {
  const candidates = pageWords(page)
    .filter((w) => w.bbox[1] > afterY && isAnchorCandidate(w, template))
    .sort((a, b) => a.bbox[1] - b.bbox[1])
  return candidates[0] || null
}

/**
 * Sidro prve stavke na dokumentu. Traži od visine na kojoj je sidro bilo u predlošku
 * (tako se preskače zaglavlje), a ako tamo nema ničega, od vrha stranice.
 */
export function findFirstAnchor(doc, template) {
  for (const page of doc.pages) {
    const fromTemplateY = findAnchorBelow(page, template, template.anchor.bbox[1] - 0.05)
    const found = fromTemplateY || findAnchorBelow(page, template, -1)
    if (found) return { page: page.index, word: found }
  }
  return null
}

/** Iduće sidro nakon trenutnog (samo na istoj stranici). */
export function findNextAnchor(doc, template, cursor) {
  const page = doc.pages[cursor.page]
  const h = cursor.bbox[3] - cursor.bbox[1]
  const found = findAnchorBelow(page, template, cursor.bbox[1] + h * 0.5)
  return found ? { page: cursor.page, word: found } : null
}

/** Pretvori okvire iz apsolutnih (na stranici) u relativne prema sidru i obratno. */
export const toRelative = (region, anchorBbox) =>
  [region[0] - anchorBbox[0], region[1] - anchorBbox[1], region[2] - anchorBbox[0], region[3] - anchorBbox[1]]
export const toAbsolute = (rel, anchorBbox) =>
  [rel[0] + anchorBbox[0], rel[1] + anchorBbox[1], rel[2] + anchorBbox[0], rel[3] + anchorBbox[1]]

/**
 * Primijeni predložak na sidro: za svako polje izračunaj okvire na stranici i pročitaj tekst.
 * Okviri se odrežu na vrhu iduće stavke, da se ne pokupi tekst iz nje.
 */
export function applyTemplate(doc, template, pageIndex, anchorWord) {
  const page = doc.pages[pageIndex]
  const words = pageWords(page)
  const next = findAnchorBelow(page, template, anchorWord.bbox[1] + (anchorWord.bbox[3] - anchorWord.bbox[1]) * 0.5)
  const limitY = next ? next.bbox[1] - 0.002 : Infinity

  // Polazna točka stavke: stupci tablice su fiksni, pa se x uzima iz predloška, a y iz sredine
  // pronađene riječi-sidra (rukom dopisani znakovi uz šifru mogu riječ produžiti ili povisiti).
  const ta = template.anchor.bbox
  const cy = (anchorWord.bbox[1] + anchorWord.bbox[3]) / 2
  const base = [ta[0], cy - (ta[3] - ta[1]) / 2]

  const regions = {}
  const values = {}
  for (const [key, rels] of Object.entries(template.fields)) {
    regions[key] = rels.map((rel) => {
      const abs = toAbsolute(rel, base)
      return abs[1] < limitY ? [abs[0], abs[1], abs[2], Math.min(abs[3], limitY)] : abs
    })
    values[key] = textInRegions(words, regions[key])
  }
  // vrijednost sidra = samo dio koji odgovara obliku (bez zalijepljenih znakova)
  const m = bestShapeMatch(anchorWord.text, template.anchor)
  if (m) values[template.anchor_field] = m
  return {
    page: pageIndex,
    anchor: { bbox: anchorWord.bbox, text: anchorWord.text, base },
    regions,
    values,
  }
}

/** Napravi predložak iz označene stavke. Vraća { template } ili { error }. */
export function buildTemplate(doc, draft, supplier, name, types = {}) {
  const page = doc.pages[draft.page]
  const words = pageWords(page)
  const anchorRegions = draft.regions[draft.anchorField] || []
  const anchorWord = pickAnchorWord(words, anchorRegions)
  if (!anchorWord) return { error: 'Polje označeno kao sidro nema teksta. Označi ga na dokumentu.' }

  const fields = {}
  for (const [key, regs] of Object.entries(draft.regions)) {
    if (regs.length) fields[key] = regs.map((r) => toRelative(r, anchorWord.bbox).map((v) => +v.toFixed(5)))
  }
  return {
    template: {
      supplier: supplier.trim(),
      name: name.trim(),
      anchor_field: draft.anchorField,
      anchor: { bbox: anchorWord.bbox, shape: shapeOf(anchorWord.text), text: anchorWord.text, page: draft.page },
      fields,
      types,
    },
  }
}

/** Okviri ispravljene stavke postaju novi okviri predloška (sidro ostaje isto). */
export function templateFromProposal(template, proposal) {
  const fields = {}
  for (const [key, regs] of Object.entries(proposal.regions)) {
    if (regs.length) fields[key] = regs.map((r) => toRelative(r, proposal.anchor.base || proposal.anchor.bbox).map((v) => +v.toFixed(5)))
  }
  return { ...template, fields }
}
