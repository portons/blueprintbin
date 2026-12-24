// Brings an element to new markup by changing only what differs. Pictures,
// focus, typed text and running animations survive, so a page that takes in
// fresh data does not blink.
export function morph(el, html) {
  const next = document.createElement('template')
  next.innerHTML = html
  children(el, next.content)
}
// These draw their own contents after the page is there. They are left alone
// unless they are about something else now.
const own = '#grid, #people, #filters, #cites, #comments, .face'
// What an element is about, so that it is found again when the order changes.
const key = (n) =>
  n.nodeType === 1 ? n.id || n.dataset.item || n.getAttribute('href') || '' : ''
function children(el, next) {
  const kept = new Map()
  for (const c of el.children)
    if (key(c) && !kept.has(key(c))) kept.set(key(c), c)
  let at = el.firstChild
  for (const n of [...next.childNodes]) {
    const k = key(n),
      old = k ? kept.get(k) : at && !key(at) ? at : null
    if (old?.nodeName !== n.nodeName) {
      el.insertBefore(n, at)
      continue
    }
    if (k) kept.delete(k)
    if (old === at) at = at.nextSibling
    else el.insertBefore(old, at)
    become(old, n)
  }
  while (at) {
    const after = at.nextSibling
    at.remove()
    at = after
  }
}
function become(old, n) {
  if (n.nodeType !== 1) {
    if (old.data !== n.data) old.data = n.data
    return
  }
  // A canvas goes blank when its size is set, even to the same size.
  if (n.nodeName === 'CANVAS') return
  const filled = n.matches(own) && old.dataset.id === n.dataset.id
  for (const { name, value } of n.attributes)
    if (old.getAttribute(name) !== value) old.setAttribute(name, value)
  for (const { name } of [...old.attributes])
    if (!n.hasAttribute(name) && name !== 'style') old.removeAttribute(name)
  if (!filled) children(old, n)
  if (/^(INPUT|SELECT)$/.test(n.nodeName) && old.value !== n.value)
    old.value = n.value
}
