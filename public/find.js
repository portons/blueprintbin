// Finding things by typing: one ranking for the gallery and the search panel.
// Words that say nothing about the subject, so "how do I make water" finds
// what "water" finds.
const filler = new Set(
  'a an and add are build can create do does for game get have how i in into is it make me my of on or some something that the to want with'.split(
    ' ',
  ),
)
const plain = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
export function terms(q) {
  const all = plain(q)
    .split(/[^\p{L}\p{N}+#.]+/u)
    .filter(Boolean)
  const said = all.filter((w) => !filler.has(w))
  // "oceans" also finds "ocean".
  return (said.length ? said : all).map((w) =>
    w.length > 3 ? w.replace(/(?<=[^s])s$/, '') : w,
  )
}
// How well one word fits one field: a whole word, a word's start, or inside.
function fit(word, text) {
  const at = text.indexOf(word)
  if (at < 0) return 0
  const parts = text.split(/[^\p{L}\p{N}+#.]+/u)
  if (parts.some((p) => p === word || p === word + 's')) return 4
  return parts.some((p) => p.startsWith(word)) ? 3 : 1
}
// fields(x) lists what x says about itself, the most telling first. Every
// word has to be found somewhere. With `loose`, one is enough.
export function rank(list, q, fields, loose = false) {
  const words = terms(q)
  if (!words.length) return [...list]
  const whole = plain(q).trim()
  const out = []
  for (const [at, x] of list.entries()) {
    const texts = fields(x).map(plain)
    const each = words.map((w) =>
      Math.max(...texts.map((t, i) => fit(w, t) * 5 ** (texts.length - i))),
    )
    const found = each.filter(Boolean).length
    if (loose ? !found : found < words.length) continue
    let score = each.reduce((a, b) => a + b, 0)
    if (texts[0] === whole) score *= 4
    out.push({ x, at, found, score })
  }
  return out
    .sort((a, b) => b.found - a.found || b.score - a.score || a.at - b.at)
    .map((r) => r.x)
}
