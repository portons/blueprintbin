import { rank } from '/find.js'
import { morph } from '/morph.js'
const $ = (s) => document.querySelector(s),
  main = $('#main'),
  modal = $('#modal'),
  toast = $('#toast')
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
// Icons are drawn inline from a small set built for this page.
const ic = (n) =>
  `<svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.PB_ICONS?.[n] || ''}</svg>`
const github =
  '<svg class="ico" viewBox="0 0 24 24"><path d="M12 .6a11.7 11.7 0 0 0-3.7 22.8c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.4-4-1.4-.5-1.3-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.9 2.7 1.4 3.4 1.1.1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11.4 11.4 0 0 1 5.9 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.8 1.2 3.1 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2v2.9c0 .3.2.7.8.6A11.7 11.7 0 0 0 12 .6Z"/></svg>'
const icons = {
  Atmosphere: 'cloud',
  Rendering: 'box',
  Water: 'waves',
  Terrain: 'mountain',
  Vegetation: 'trees',
  Physics: 'orbit',
  Gameplay: 'gamepad-2',
  Camera: 'camera',
  Performance: 'gauge',
  World: 'globe',
  Audio: 'volume-2',
  Animation: 'person-standing',
  AI: 'brain',
  Procgen: 'dices',
  Netcode: 'network',
  Tools: 'wrench',
  UI: 'layout-panel-top',
  Engine: 'cog',
  Engineering: 'blocks',
}
const iconize = () => {}
for (const i of document.querySelectorAll('[data-lucide]'))
  i.outerHTML = ic(i.dataset.lucide)
let db,
  filter = 'All',
  stack = '',
  maker = '',
  license = '',
  order = 'Featured',
  term = '',
  tab = 'explore',
  timer,
  scan,
  query = '',
  focus = '',
  modalVersion = 0,
  missing,
  spy,
  pager,
  listed,
  drawn = 0,
  // Draws the gallery's cards down to a scroll position. Set by grid().
  fillTo = () => {}
const missed = new Set()
const tech = (id) => db.techniques.find((t) => t.id === id)
const spec = (id) => db.specs.find((s) => s.id === id)
const pack = (id) => db.packs.find((p) => p.id === id)
const lead = (t) => spec(t.implementations[0])
const techOf = (s) => tech(s.technique)
// Two addresses that show the same technique, each through its own guide.
const related = (a, b) => {
  const of = (id) => (tech(id) || techOf(spec(id) || {}))?.id
  return !!of(a) && of(a) === of(b)
}
const goal = (id) => db.goals.find((g) => g.id === id)
// What a guide is called: its technique, and its variant when that says more.
const naming = (s) =>
  s.variant && s.variant !== s.title ? s.title + ' · ' + s.variant : s.title
// Creators: the people and teams whose repositories the guides read. A
// creator's address is their GitHub login in lower case: /by/<login>.
const creators = () => {
  const by = new Map()
  for (const g of db.specs) {
    if (g.preview || !/^[\w.-]+\/[\w.-]+$/.test(g.repo || '')) continue
    const name = g.repo.split('/')[0],
      id = name.toLowerCase()
    if (!by.has(id)) by.set(id, { id, name, guides: [] })
    by.get(id).guides.push(g)
  }
  return [...by.values()].sort(
    (a, b) => b.guides.length - a.guides.length || a.id.localeCompare(b.id),
  )
}
const creator = (id) => creators().find((c) => c.id === id.toLowerCase())
const reposOf = (c) => [...new Set(c.guides.map((g) => g.repo.split('/')[1]))]
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
// A pack entry is a technique or one exact guide.
const entryOf = (id) => spec(id) || tech(id)
const label = (id) => (spec(id) ? naming(spec(id)) : tech(id)?.title)
// A pack, an implementation, or the leading implementation of a technique.
const item = (id) => pack(id) || spec(id) || (tech(id) && lead(tech(id)))
const permissive = (license) =>
  /^(MIT|Apache-2\.0|BSD-[23]-Clause|Zlib|ISC|Unlicense|CC0-1\.0|0BSD|BSL-1\.0)$/.test(
    license || '',
  )
function notify(t) {
  ;(modal.open ? modal : document.body).append(toast)
  toast.textContent = t
  toast.className = 'show'
  clearTimeout(timer)
  timer = setTimeout(() => (toast.className = ''), 2700)
}
// Where this page runs. The local app sets { hosted: false }; the published
// site is static files plus a small API, and keeps personal state in the
// browser. repo is the Blueprint Bin repository, for issue links.
const site = window.BLUEPRINTBIN || {}
const issue = (template, fields = {}) =>
  site.repo
    ? 'https://github.com/' +
      site.repo +
      '/issues/new?template=' +
      template +
      Object.entries(fields)
        .map(([k, v]) => '&' + k + '=' + encodeURIComponent(v))
        .join('')
    : ''
let catalog, format
const texts = new Map()
// Shared state on the published site: who is signed in, if anyone, and the
// votes everyone cast. Reading needs neither.
let account = { user: null, providers: [], admin: false },
  tally = { counts: {}, mine: [] },
  hearts = { counts: {}, mine: [] },
  // A comment written before sign-in, waiting to be posted.
  draft = null,
  totals = { download: {}, copy: {}, read: {} },
  cloud = []
const social = () => site.hosted && !!site.api
async function remote(path, data) {
  const r = await fetch(
    site.api + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {},
  )
  const j = await r.json()
  if (!r.ok) throw Object.assign(Error(j.error), { status: r.status })
  return j
}
const votesFor = (id) => tally.counts[id] || 0
// A guide is taken by downloading it, copying its prompt, or an agent reading
// it over MCP. The number on the site is all three.
const usesOf = (id) =>
  ['download', 'copy', 'read'].reduce((n, k) => n + (totals[k]?.[id] || 0), 0)
const allUses = () =>
  Object.fromEntries(
    Object.values(totals)
      .flatMap(Object.keys)
      .map((id) => [id, usesOf(id)]),
  )
// One request brings who is signed in and everything shared: votes, likes,
// use counts and, for a signed-in person, their own packs.
async function sync() {
  const s = await remote('/state')
  account = { user: s.user, providers: s.providers, admin: s.admin }
  tally = s.votes
  hearts = s.likes
  totals = s.counts
  cloud = s.packs
  // What was saved on this device before signing in moves to the account once.
  if (account.user && !localStorage.getItem('pb-moved-' + account.user.uid)) {
    const local = mine()
    for (const id of local.likes)
      if (!hearts.mine.includes(id))
        hearts = await remote('/like', { id }).catch(() => hearts)
    const fresh = local.packs.filter((p) => !cloud.some((c) => c.id === p.id))
    if (fresh.length)
      cloud = await remote('/packs', { packs: [...fresh, ...cloud] }).catch(
        () => cloud,
      )
    localStorage.setItem('pb-moved-' + account.user.uid, '1')
  }
}
const initials = (u) =>
  `<span class="who">${e((u.name || u.handle || '?').trim().slice(0, 1).toUpperCase())}</span>`
function mine() {
  try {
    return {
      likes: [],
      counts: {},
      packs: [],
      ...JSON.parse(localStorage.getItem('pb-library') || '{}'),
    }
  } catch {
    return { likes: [], counts: {}, packs: [] }
  }
}
// The hosted site's stand-in for the local server's API.
// The published site ships a light index. A guide's full text arrives when
// it is opened, or a moment earlier when the pointer rests on its link.
const guides = new Map()
function fetchGuide(id) {
  if (!guides.has(id))
    guides.set(
      id,
      fetch('/guides/' + id + '.json')
        .then((r) => (r.ok ? r.json() : Promise.reject(Error('Guide missing'))))
        .then((g) => {
          Object.assign(
            catalog.specs.find((s) => s.id === id),
            g,
            { full: true },
          )
        })
        .catch((err) => {
          guides.delete(id)
          throw err
        }),
    )
  return guides.get(id)
}
// Everything a page or a prompt for `id` needs: one guide, or a pack's guides.
async function ensure(id) {
  if (!site.hosted || !db) return
  const x = item(id)
  if (!x) return
  const ids = x.ids ? x.ids.map((i) => item(i)?.id).filter(Boolean) : [x.id]
  await Promise.all(
    ids.filter((i) => !spec(i)?.full && !spec(i)?.local).map(fetchGuide),
  )
}
async function hosted(path, data) {
  format ||= await import('/format.mjs')
  catalog ||= await (await fetch('/index.json')).json()
  const me = mine()
  const keep = () => localStorage.setItem('pb-library', JSON.stringify(me))
  const view = () => ({
    proposals: [],
    goals: catalog.goals,
    techniques: catalog.techniques.map((t) => ({
      ...t,
      // Ranked by everyone's votes.
      implementations: [...t.implementations].sort(
        (a, b) => votesFor(b) - votesFor(a),
      ),
    })),
    specs: catalog.specs,
    // Signed in, saved items and packs live with the account.
    packs: [...(account.user ? cloud : me.packs), ...catalog.packs],
    likes: account.user ? hearts.mine : me.likes,
    counts: social() ? allUses() : me.counts,
    watches: [],
  })
  if (path === 'library') return view()
  if (path.startsWith('source?id=')) {
    const s = catalog.specs.find(
      (x) => x.id === decodeURIComponent(path.slice(10)),
    )
    const ranges = []
    for (const r of s.evidence) {
      const url =
        'https://raw.githubusercontent.com/' +
        s.repo +
        '/' +
        s.sha +
        '/' +
        r.path.split('/').map(encodeURIComponent).join('/')
      if (!texts.has(url)) {
        const res = await fetch(url)
        if (!res.ok) throw Error('Source not reachable')
        texts.set(url, (await res.text()).split(/\r?\n/))
      }
      ranges.push({
        ...r,
        lines: texts
          .get(url)
          .slice(r.start - 1, r.end)
          .map((line, i) => [r.start + i, line]),
      })
    }
    return { ranges }
  }
  const id = data?.id
  switch (path) {
    case 'like':
      if (account.user) {
        hearts = await remote('/like', { id })
        return { ok: true }
      }
      me.likes = me.likes.includes(id)
        ? me.likes.filter((x) => x !== id)
        : [...me.likes, id]
      keep()
      return { ok: true }
    case 'download': {
      await ensure(id)
      me.counts[id] = (me.counts[id] || 0) + 1
      keep()
      if (social()) {
        const r = await remote('/count', { what: 'download', id }).catch(
          () => ({}),
        )
        if (r.counted) totals.download[id] = (totals.download[id] || 0) + 1
      }
      return {
        markdown: format.markdown(format.resolveItem(view(), id), view()),
        count: social() ? usesOf(id) : me.counts[id],
      }
    }
    case 'pack': {
      const own = account.user ? cloud : me.packs
      const ids = [...new Set(data.ids || [])]
      if (
        !String(data.title || '').trim() ||
        !ids.length ||
        !ids.every((a) =>
          [...catalog.techniques, ...catalog.specs].some((t) => t.id === a),
        )
      )
        throw Error('Choose a name and at least one technique.')
      const made = {
        id:
          data.id && own.some((p) => p.id === data.id)
            ? data.id
            : 'pack-' + format.slug(data.title) + '-' + Date.now().toString(36),
        local: true,
        title: data.title.trim().slice(0, 100),
        ids,
        summary: String(data.summary || '').slice(0, 450),
        notes: String(data.notes || '').slice(0, 4000),
      }
      if (account.user)
        cloud = await remote('/packs', {
          packs: [made, ...cloud.filter((p) => p.id !== made.id)],
        })
      else {
        me.packs = [made, ...me.packs.filter((p) => p.id !== made.id)]
        keep()
      }
      return made
    }
    case 'remove':
      if (account.user)
        cloud = await remote('/packs', {
          packs: cloud.filter((p) => p.id !== id),
        })
      else {
        me.packs = me.packs.filter((p) => p.id !== id)
        me.likes = me.likes.filter((x) => x !== id)
        keep()
      }
      return { ok: true }
    case 'miss':
      if (site.api)
        fetch(site.api + '/miss', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }).catch(() => {})
      return { ok: true }
  }
  throw Error('That needs the local app.')
}
async function api(path, data) {
  if (site.hosted) return hosted(path, data)
  const r = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {},
  )
  const j = await r.json()
  if (!r.ok) throw Error(j.error)
  return j
}
async function load() {
  db = await api('library')
}
// Draws a page. The page that is already open takes the new markup in place,
// so counts and votes that arrive late change numbers and nothing else, and
// so does another implementation of the technique that is open.
let painted = {}
function paint(html) {
  const page = here(),
    open = painted.page === page || related(painted.page, page)
  if (open && painted.top === main.firstElementChild) morph(main, html)
  else {
    main.innerHTML = html
    // A gallery someone arrives at starts from its first cards.
    drawn = 0
  }
  painted = { page, top: main.firstElementChild }
}
const button = (action, text, icon = '', id = '', cls = '', label = text) =>
  `<button type="button" class="${cls}" data-a="${action}" data-id="${e(id)}" title="${e(label)}" aria-label="${e(label)}">${icon ? ic(icon) : ''}${e(text)}</button>`
function popup(s) {
  modalVersion++
  if (modal.contains(toast)) document.body.append(toast)
  modal.innerHTML = s
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  iconize()
}
const close = () => button('close', '', 'x', '', 'plain x', 'Close panel')
function panel(title, content) {
  popup(
    `<div class="panel"><div class="split"><h2>${e(title)}</h2>${close()}</div>${content}</div>`,
  )
}
function hero() {
  const c = $('canvas')
  if (!c) return
  const w = c.clientWidth,
    h = c.clientHeight,
    dpr = Math.min(2, window.devicePixelRatio)
  c.width = w * dpr
  c.height = h * dpr
  const ctx = c.getContext('2d')
  ctx.scale(dpr, dpr)
  let seed = 489,
    rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 180; i++) {
    let x = rand() * w,
      y = rand() * h
    ctx.fillStyle = 'rgba(130,245,200,' + rand() * 0.45 + ')'
    ctx.fillRect(x, y, 1.2, 1.2)
  }
  const g = (x, y, r) => Math.exp(-((x * x + y * y) / r))
  const height = (x, z) =>
    0.56 * g(x - 0.64, z - 0.34, 0.027) +
    0.22 * g(x - 0.36, z - 0.12, 0.015) +
    0.33 * g(x - 0.9, z - 0.39, 0.03) +
    0.39 * g(x - 0.43, z - 0.69, 0.019) +
    0.21 * g(x - 0.86, z - 0.84, 0.024) +
    0.09 * Math.sin(x * 22 + z * 4) * Math.cos(z * 8 + x * 4) +
    0.035 * Math.cos(x * 40 + 5 * z) * Math.sin(z * 16) +
    0.021 * Math.sin(88 * x + 12 * z + Math.cos(x * 27 + z * 5))
  let prev = []
  for (let k = 0; k <= 56; k++) {
    let z = k / 56,
      row = []
    for (let j = -8; j <= 114; j++) {
      let x = j / 100,
        y = height(x, z)
      row.push([
        (x + (x - 0.6) * z * 0.12 + Math.sin(z * 6) * 0.032) * w,
        (0.5 + 0.76 * z - y) * h,
        y,
      ])
    }
    ctx.beginPath()
    ctx.moveTo(-10, h + 8)
    for (const p of row) ctx.lineTo(p[0], p[1])
    ctx.lineTo(w + 80, h + 8)
    ctx.closePath()
    ctx.fillStyle = '#101d1d'
    ctx.fill()
    if (prev.length) {
      ctx.beginPath()
      row.forEach(([x, y, v], i) => {
        ctx.moveTo(x, y)
        ctx.lineTo(prev[i][0], prev[i][1])
      })
      ctx.strokeStyle = 'rgba(83,208,164,' + (0.19 + 0.16 * z) + ')'
      ctx.lineWidth = 0.62
      ctx.stroke()
    }
    ctx.beginPath()
    for (let p of row) ctx.lineTo(p[0], p[1])
    ctx.lineWidth = 0.74
    ctx.strokeStyle =
      'rgba(97,239,181,' + (0.22 + 0.28 * Math.sin(z * 3.14)) + ')'
    ctx.stroke()
    for (let i = 0; i < row.length; i += 4) {
      let [x, y, v] = row[i]
      if (rand() > 0.96) {
        ctx.fillStyle = '#94ffca'
        ctx.fillRect(x - 1, y - 1, 2, 2)
      }
    }
    prev = row
  }
  const fade = ctx.createLinearGradient(0, 0, 0, h)
  fade.addColorStop(0, '#0e121500')
  fade.addColorStop(0.58, '#0e12150c')
  fade.addColorStop(1, '#0e1215ed')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, w, h)
}
window.addEventListener('resize', () => {
  hero()
  measure()
})
// x is a technique, shown by its leading guide, or one guide. The picture
// when the guide has one, otherwise the cited file names.
function art(x, c = '') {
  const s = x.implementations ? lead(x) : x
  if (!s.thumb)
    return `<div class="art source-art ${c}"><strong>${e(s.repo)}</strong>${[
      ...new Set(s.files.map((f) => f.split('#')[0].split('/').at(-1))),
    ]
      .slice(0, 3)
      .map((f) => `<span>${e(f)}</span>`)
      .join('')}</div>`
  return `<div class="art ${c}"><img class="tile" src="/thumbs/${s.id}.${s.thumb}" alt="${e(naming(s))} illustration" width="640" height="360" decoding="async" ${c.includes('header-art') ? 'fetchpriority="high"' : 'loading="lazy"'}></div>`
}
const repoLink = (s) =>
  github +
  '<a target="_blank" rel="noreferrer" href="https://github.com/' +
  e(s.repo) +
  '">' +
  e(s.repo) +
  '</a>'
const liked = (id) => db.likes.includes(id)
const likesFor = (id) => hearts.counts[id] || 0
// Uses of a technique count every guide under it.
const usesFor = (x) =>
  [x.id, ...(x.implementations || [])].reduce(
    (n, id) => n + (db.counts[id] || 0),
    0,
  )
// Shared numbers on a card, shown once there is something to show.
const stats = (x) => {
  const one = (n, icon, title) =>
    n ? `<span title="${title}">${ic(icon)}${n}</span>` : ''
  const all =
    social() &&
    one(likesFor(x.id), 'heart', 'People who saved it') +
      one(usesFor(x), 'download', 'Downloads, prompt copies and agent reads')
  return all ? `<span class="stats">${all}</span>` : ''
}
const heart = (x) =>
  button(
    'like',
    '',
    'heart',
    x.id,
    'heart' + (liked(x.id) ? ' liked' : ''),
    liked(x.id) ? 'Remove from saved' : 'Save ' + x.title,
  )
// One line of plain facts: what it is written in, and on what terms.
const terms = (s) =>
  `<span>${e(s.tech.split(' / ').slice(0, 2).join(', '))}</span><span class="${s.license ? '' : 'warn'}"${s.license ? '' : ' title="GitHub names no standard license for this repository. Read its license file before you rely on it."'}>${e(s.license || 'License unclear')}</span>`
function card(x) {
  const s = x.ids ? null : lead(x),
    n = x.ids ? x.ids.length : x.implementations.length
  return `<article class="card" data-item="${x.id}"><div class="shot">${
    x.ids
      ? '<div class="packart">' +
        x.ids
          .slice(0, 3)
          .map((id) => art(entryOf(id)))
          .join('') +
        '</div>'
      : art(x)
  }${heart(x)}<div class="quick">${button('copy', 'Copy for AI', 'sparkles', x.id, 'primary')}${button(x.ids ? 'edit' : 'add', '', x.ids ? 'square-pen' : 'folder-plus', x.id, '', x.ids ? (x.local ? 'Edit pack' : 'Duplicate and edit') : 'Add to pack')}</div></div>
 <div class="body"><h3><a href="/${x.id}">${e(x.title)}</a></h3>${x.summary ? `<p class="sum">${e(x.summary)}</p>` : ''}<div class="meta"><span class="count-of">${n} ${x.ids ? 'guides' : n === 1 ? 'guide' : 'guides'}</span>${s ? terms(s) : `<span>${x.local ? 'Your pack' : 'Starter pack'}</span>`}${stats(x)}</div></div></article>`
}
// What changed about one thing is changed where it stands. Drawing the page
// again would drop pictures and move what someone is looking at.
function touch(id) {
  for (const b of document.querySelectorAll(
    `[data-a="like"][data-id="${id}"]`,
  )) {
    const on = liked(id),
      vote = b.classList.contains('vote')
    if (on && !b.classList.contains('liked')) pulse(b, 'pop')
    b.classList.toggle('liked', on)
    if (b.classList.contains('heart'))
      b.title = on ? 'Remove from saved' : 'Save ' + item(id).title
    else
      b.lastChild.textContent = vote
        ? on
          ? 'Your pick'
          : 'Mark this one as best'
        : on
          ? 'Saved'
          : 'Save'
    b.ariaLabel = b.title
  }
  const t = pack(id) || tech(id) || tech(spec(id)?.technique)
  for (const c of document.querySelectorAll(`.card[data-item="${t?.id}"]`)) {
    c.querySelector('.stats')?.remove()
    c.querySelector('.meta').insertAdjacentHTML('beforeend', stats(t))
  }
}
// Runs a one-off animation, also when the last one has not finished.
function pulse(el, name) {
  el.classList.remove(name)
  void el.offsetWidth
  el.classList.add(name)
  el.addEventListener('animationend', () => el.classList.remove(name), {
    once: true,
  })
}
// A button that did its job says so itself, right under the pointer.
function done(b) {
  if (!b?.isConnected || b.dataset.done) return
  const was = b.innerHTML
  b.dataset.done = '1'
  b.innerHTML = ic('check') + (b.textContent.trim() ? 'Copied' : '')
  setTimeout(() => {
    b.innerHTML = was
    delete b.dataset.done
  }, 1700)
}
const empty = (title, body, btn = '') =>
  `<div class="empty"><h3>${e(title)}</h3>${e(body)}<div>${btn}</div></div>`
const stacks = (t) =>
  t.implementations.flatMap((id) => spec(id).tech.split(' / '))
// Published techniques only. Proposals live on the Review screen.
const shelf = () => db.techniques.filter((t) => !t.preview)
const makerFits = (t) =>
  !maker ||
  t.implementations.some(
    (id) => spec(id).repo.split('/')[0].toLowerCase() === maker,
  )
const licenseFits = (t) =>
  !license ||
  t.implementations.some((id) =>
    license === 'permissive'
      ? permissive(spec(id).license)
      : spec(id).license === license,
  )
// What a technique says about itself, the most telling first.
const about = (t) => {
  const own = t.implementations.map(spec)
  const all = (...keys) =>
    own.flatMap((s) => keys.map((k) => s[k] || '')).join(' ')
  return [
    t.title,
    all('variant') + ' ' + t.category + ' ' + t.id,
    t.summary + ' ' + all('repo', 'tech'),
    all('summary', 'mechanism', 'contract', 'integration'),
  ]
}
function grid() {
  let list =
    tab === 'saved'
      ? [...shelf(), ...db.packs].filter((x) => liked(x.id))
      : tab === 'packs'
        ? [...db.packs]
        : shelf().filter(
            (t) =>
              (filter === 'All' || filter === t.category) &&
              (!stack || stacks(t).includes(stack)) &&
              makerFits(t) &&
              licenseFits(t),
          )
  // The front page shows goals until someone searches.
  $('#grid').className =
    tab === 'explore' && !term.trim()
      ? 'home'
      : 'grid' + (tab === 'packs' ? ' packgrid' : '')
  if (tab === 'explore' && !term.trim()) {
    morph($('#grid'), goals())
    return iconize()
  }
  if (tab === 'explore') list = shelf()
  const typed = ['explore', 'browse'].includes(tab) && term.trim()
  if (typed) list = rank(list, term, about)
  if (order === 'Downloads') list.sort((a, b) => usesFor(b) - usesFor(a))
  if (order === 'Name') list.sort((a, b) => a.title.localeCompare(b.title))
  if (order === 'Liked')
    list.sort((a, b) =>
      social()
        ? likesFor(b.id) - likesFor(a.id)
        : Number(liked(b.id)) - Number(liked(a.id)),
    )
  if (order === 'Newest')
    list.sort((a, b) =>
      (lead(b).verified_at || lead(b).created || '').localeCompare(
        lead(a).verified_at || lead(a).created || '',
      ),
    )
  if ($('#count'))
    $('#count').textContent =
      list.length === shelf().length
        ? list.length + ' techniques'
        : list.length + (list.length === 1 ? ' technique' : ' techniques')
  // Cards are drawn as the page scrolls to them. The same list drawn again,
  // after a like or a download, keeps as many cards as it had.
  const key = [tab, filter, stack, maker, license, order, term].join('\n')
  if (key !== listed) drawn = 0
  listed = key
  drawn = Math.min(drawn, list.length)
  pager?.disconnect()
  fillTo = () => {}
  const drawing = list.length
    ? list.slice(0, drawn).map(card).join('') +
      '<div class="more-cards" aria-hidden="true"></div>'
    : tab === 'saved'
      ? empty(
          'Nothing saved yet',
          'Use the heart on a technique or pack to keep it here.',
          button('explore', 'Explore gallery', 'compass'),
        )
      : empty(
          typed ? 'Nothing matches “' + typed + '”' : 'No matching techniques',
          site.hosted
            ? 'Nothing in the catalog covers that yet. Searches that come up empty tell the pipeline what to look for next.'
            : 'Try a different category or research this topic on GitHub.',
          site.hosted
            ? site.repo
              ? `<a class="btn" target="_blank" rel="noreferrer" href="${issue('2-request-technique.yml', { technique: term.trim() })}">${ic('message-square-plus')}Ask for this technique</a> <a class="btn" target="_blank" rel="noreferrer" href="${issue('1-suggest-repo.yml', { subsystem: term.trim() })}">${ic('plus')}Suggest a repository</a>`
              : ''
            : button('query', 'Research this topic', 'search'),
        ) + nearest(typed)
  if (drawn) morph($('#grid'), drawing)
  else $('#grid').innerHTML = drawing
  const tail = $('#grid .more-cards')
  if (tail) {
    const add = (n) => {
      tail.insertAdjacentHTML(
        'beforebegin',
        list
          .slice(drawn, drawn + n)
          .map(card)
          .join(''),
      )
      drawn = Math.min(list.length, drawn + n)
    }
    // One row at a time, until the cards reach a screen below the fold, or
    // below y for a page about to be scrolled there.
    const fill = (y = scrollY) => {
      const row =
        getComputedStyle($('#grid')).gridTemplateColumns.split(' ').length || 1
      while (
        drawn < list.length &&
        tail.getBoundingClientRect().top + scrollY < y + innerHeight * 2
      )
        add(row)
      if (drawn >= list.length) {
        pager.disconnect()
        tail.remove()
      }
    }
    // Watching afresh after each fill asks again where the end is, so a jump
    // straight to the bottom of the page never leaves it waiting there.
    pager = new IntersectionObserver(
      (seen) => {
        if (!seen.some((x) => x.isIntersecting)) return
        fill()
        if (!tail.isConnected) return
        pager.unobserve(tail)
        pager.observe(tail)
      },
      { rootMargin: '100% 0px' },
    )
    fillTo = (y) => tail.isConnected && fill(y)
    fill()
    if (tail.isConnected) pager.observe(tail)
  }
  iconize()
  // A search that found nothing is worth remembering, once it settles.
  clearTimeout(missing)
  const q = term.trim().toLowerCase()
  if (typed && !narrowed() && !list.length && q.length > 3 && !missed.has(q))
    missing = setTimeout(() => {
      missed.add(q)
      api('miss', { q }).catch(() => {})
    }, 2500)
}
const narrowed = () => filter !== 'All' || !!stack || !!maker || !!license
// A search that found nothing still points somewhere.
function nearest(q) {
  const close = q ? rank(shelf(), q, about, true).slice(0, 3) : []
  return (
    (narrowed() && tab === 'browse'
      ? `<div class="near">${button('clear', 'Clear filters', 'x')}</div>`
      : '') +
    (close.length
      ? `<div class="near"><h2>Closest matches</h2>${close.map(choice).join('')}</div>`
      : '')
  )
}
// Every category, with how many techniques it holds under the other filters.
function filters() {
  const pool = shelf().filter(
    (t) =>
      (!stack || stacks(t).includes(stack)) && makerFits(t) && licenseFits(t),
  )
  const found = term.trim() ? rank(pool, term, about) : pool
  const count = (c) => found.filter((t) => t.category === c).length
  const cats = [...new Set(shelf().map((t) => t.category))].sort()
  morph(
    $('#filters'),
    ['All', ...cats]
      .map((c) => {
        const n = c === 'All' ? found.length : count(c)
        return `<button type="button" class="${c === filter ? 'on' : ''}${n ? '' : ' none'}" data-a="filter" data-id="${e(c)}" aria-pressed="${c === filter}">${ic(c === 'All' ? 'layout-grid' : icons[c] || 'layers')}<span>${c === 'All' ? 'Everything' : e(c)}</span><b>${n}</b></button>`
      })
      .join(''),
  )
}
const pick = (id, label, icon, text, options) =>
  `<label class="sort">${ic(icon)}<span>${e(text)}</span>${ic('chevron-down')}<select id="${id}" aria-label="${label}">${options}</select></label>`
// Goals first: what a game developer wants to do, in their words. Goals with
// guides lead; the rest show what is mapped and still missing.
const guided = (g) =>
  g.techniques.filter((t) => tech(t.id) && !tech(t.id).preview)
// The names of a goal's techniques, so the right card is found by reading it.
const named = (have) =>
  e(
    have
      .slice(0, 3)
      .map((t) => tech(t.id).title)
      .join(', '),
  ) + (have.length > 3 ? ` <b>+${have.length - 3} more</b>` : '')
function goals() {
  const want = (g) => e(g.title.replace(/^I want to /, ''))
  const row = (g) => {
    const have = guided(g)
    return `<a class="goal ${have.length ? '' : 'bare'}" href="/goal/${g.id}">${
      have.length
        ? `<div class="goal-art">${have
            .slice(0, 3)
            .map((t) => art(tech(t.id)))
            .join('')}</div>`
        : ''
    }<div class="goal-body"><h3>${want(g)}</h3><p>${
      have.length
        ? named(have)
        : g.techniques.length + ' techniques mapped, no guide yet'
    }</p></div></a>`
  }
  const ready = db.goals.filter((g) => guided(g).length)
  const bare = db.goals.filter((g) => !guided(g).length)
  const groups = [...new Set(ready.map((g) => g.group || 'More'))]
  const last = recent()
    .slice(0, 3)
    .map((id) => entryOf(id))
  const again = (x) =>
    `<a class="again" href="/${x.id}">${art(x)}<span><strong>${e(x.repo ? naming(x) : x.title)}</strong><small>${e(x.repo || x.category)}</small></span></a>`
  return (
    (last.length
      ? `<section class="shelf"><h2>Pick up where you left off</h2><div class="agains">${last.map(again).join('')}</div></section>`
      : '') +
    groups
      .map(
        (name) =>
          `<section class="shelf"><h2>${e(name)}</h2><div class="goals">${ready
            .filter((g) => (g.group || 'More') === name)
            .map(row)
            .join('')}</div></section>`,
      )
      .join('') +
    (bare.length
      ? `<section class="shelf"><h2>Mapped, waiting for their first guide</h2><div class="goals">${bare.map(row).join('')}</div></section>`
      : '') +
    connect()
  )
}
// The other way in: the agent searches and reads the catalog by itself.
const connect = () =>
  social()
    ? `<section class="connect"><div><h2>Or let your agent look things up</h2><p>Connect it once. It can then search the catalog and read guides while it works on your game.</p></div><div>${command('claude mcp add --transport http blueprintbin ' + endpoint())}<p class="fine"><a class="link inline" href="/docs/mcp">Codex, Cursor, ChatGPT and the Claude app</a> connect with the same address.</p></div></section>`
    : ''
// One technique of a goal: what it does, and each project's take on it.
function way(t) {
  return `<article class="card way" data-item="${t.id}">${art(t)}<div class="body"><h3><a href="/${t.id}">${e(t.title)}</a></h3><p class="sum">${e(t.summary)}</p><div class="takes">${t.implementations
    .map((id) => {
      const s = spec(id)
      return `<a href="/${id}"><strong>${e(s.variant || s.title)}</strong><small>${e(s.repo)}</small></a>`
    })
    .join('')}</div></div>${heart(t)}</article>`
}
function goalPage(g) {
  tab = 'explore'
  chrome()
  const have = guided(g)
  const gaps = g.techniques.filter((t) => !have.includes(t))
  paint(`<div class="wrap entry"><a class="crumb" href="/explore">${ic('arrow-left')}Goals</a>
 <h1 class="goal-title">${e(g.title)}</h1><p class="lede">${
   have.length
     ? have.length === 1
       ? 'One technique does this. Open it, or go straight to a guide.'
       : have.length +
         ' ways to get there. They solve different parts, so you may want more than one.'
     : 'No technique under this goal has a guide yet.'
 }</p>
 ${have.length ? `<div class="ways">${have.map((t) => way(tech(t.id))).join('')}</div>` : ''}
 ${
   gaps.length
     ? `<h2 class="goals-rest">Mapped, no guide yet</h2><div class="gaps">${gaps
         .map(
           (t) =>
             `<div class="gap">${ic(icons[t.category] || 'layers')}<span><strong>${e(t.title)}</strong><small>${e(t.category)}</small></span>${
               site.hosted
                 ? site.repo
                   ? `<a class="btn" target="_blank" rel="noreferrer" href="${issue('1-suggest-repo.yml', { subsystem: t.title, goal: g.title })}">Suggest a repository</a>`
                   : ''
                 : button('gap', 'Research this', 'search', t.title)
             }</div>`,
         )
         .join('')}</div>`
     : ''
 }</div>`)
  iconize()
  land()
}
// One guide, on a creator's page: what it explains and which repository.
function piece(g) {
  return `<article class="card piece"><div class="shot">${art(g)}</div><div class="body"><h3><a href="/${g.id}">${e(naming(g))}</a></h3><p class="sum">${e(g.gist || g.summary)}</p><div class="meta"><span class="count-of">${e(g.repo.split('/')[1])}</span>${terms(g)}</div></div></article>`
}
// Everything in the catalog that reads one creator's code, at an address
// that can be sent to someone.
function creatorPage(c) {
  tab = 'creators'
  chrome()
  const repos = reposOf(c)
  const guides = [...c.guides].sort(
    (a, b) =>
      a.repo.localeCompare(b.repo) || naming(a).localeCompare(naming(b)),
  )
  paint(`<div class="wrap entry creator"><a class="crumb" href="/creators">${ic('arrow-left')}Creators</a>
 <h1 class="goal-title by-name">${face(c)}<span>${e(c.name)}</span></h1><p class="lede">${plural(guides.length, 'guide')} to the open-source code in ${plural(repos.length, 'repository', 'repositories')} by ${e(c.name)}. Each one explains how a technique works, so you can build your own.</p>
 <div class="buttons">${button('share', 'Copy link', 'link', 'by/' + c.id, 'primary')}<a class="btn" target="_blank" rel="noreferrer" href="https://github.com/${e(c.name)}">${github}${e(c.name)} on GitHub</a></div>
 <div class="grid">${guides.map(piece).join('')}</div></div>`)
  iconize()
  land()
}
// A creator's picture is their GitHub one. Their initial shows until it
// arrives, and stays if it never does.
const face = (c) =>
  `<span class="face" data-i="${e(c.name[0].toUpperCase())}"><img src="https://github.com/${e(c.name)}.png?size=96" alt="" width="40" height="40" loading="lazy" decoding="async"></span>`
addEventListener(
  'error',
  (ev) => ev.target.matches?.('.face img') && ev.target.remove(),
  true,
)
const makes = (c) => [...new Set(c.guides.map((g) => g.category))]
const stacksOf = (c) => [
  ...new Set(c.guides.flatMap((g) => g.tech.split(' / '))),
]
// What a search of creators reads: the name, the libraries, the guides.
const aboutCreator = (c) => [
  c.name,
  reposOf(c).join(' '),
  c.guides.map(naming).join(' ') + ' ' + makes(c).join(' '),
]
// A creator with several guides shows some of them. Pictures from different
// repositories come first.
function makerCard(c) {
  const seen = new Set()
  const first = c.guides.filter((g) => !seen.has(g.repo) && seen.add(g.repo))
  const shots = [...first, ...c.guides.filter((g) => !first.includes(g))].slice(
    0,
    3,
  )
  return `<a class="maker" href="/by/${e(c.id)}"><div class="maker-art">${shots.map((g) => art(g)).join('')}</div><div class="maker-body">${face(c)}<span><strong>${e(c.name)}</strong><small>${plural(c.guides.length, 'guide')} · ${e(makes(c).join(', '))}</small></span></div></a>`
}
// A creator with one guide is one line: who, and what the guide is about.
function makerRow(c) {
  const g = c.guides[0]
  return `<a class="maker-row" href="/by/${e(c.id)}">${face(c)}<span><strong>${e(c.name)}</strong><small>${e(naming(g))}</small></span>${art(g)}</a>`
}
// The creators that fit the search, the category and the stack.
function people() {
  const pool = creators().filter((c) => !stack || stacksOf(c).includes(stack))
  const found = term.trim() ? rank(pool, term, aboutCreator) : pool
  const cats = [...new Set(creators().flatMap(makes))].sort()
  morph(
    $('#filters'),
    ['All', ...cats]
      .map((c) => {
        const n =
          c === 'All'
            ? found.length
            : found.filter((x) => makes(x).includes(c)).length
        return `<button type="button" class="${c === filter ? 'on' : ''}${n ? '' : ' none'}" data-a="filter" data-id="${e(c)}" aria-pressed="${c === filter}">${ic(c === 'All' ? 'users' : icons[c] || 'layers')}<span>${c === 'All' ? 'Everyone' : e(c)}</span><b>${n}</b></button>`
      })
      .join(''),
  )
  const list = found.filter(
    (c) => filter === 'All' || makes(c).includes(filter),
  )
  const many = list.filter((c) => c.guides.length > 1),
    one = list.filter((c) => c.guides.length === 1)
  $('#count').textContent = plural(list.length, 'creator')
  morph(
    $('#people'),
    list.length
      ? (many.length
          ? `<div class="makers">${many.map(makerCard).join('')}</div>`
          : '') +
          (one.length
            ? `${many.length ? '<h2 class="makers-rest">One guide each</h2>' : ''}<div class="maker-rows">${one.map(makerRow).join('')}</div>`
            : '')
      : empty(
          term.trim()
            ? 'Nobody matches “' + term.trim() + '”'
            : 'No creator fits these filters',
          'Search reads creator names, their libraries and what the guides are about.',
          filter !== 'All' || stack
            ? button('clear', 'Clear filters', 'x')
            : '',
        ),
  )
  iconize()
}
// Every creator, the ones with the most guides first, with the gallery's
// search, categories and stack filter.
function creatorsPage() {
  tab = 'creators'
  recall()
  // A category counts here when any creator makes it.
  if (filter !== 'All' && !creators().some((c) => makes(c).includes(filter)))
    filter = 'All'
  chrome()
  const all = [...new Set(creators().flatMap(stacksOf))].sort()
  paint(`<div class="wrap"><div class="subhead slim"><h1>Creators</h1><div class="search">${ic('search')}<input id="search" type="search" aria-label="Search creators" placeholder="Search creators, libraries, topics…" value="${e(term)}"><kbd>/</kbd></div></div>
 <div class="gallery"><aside class="filters" id="filters" aria-label="What they make"></aside><div><div class="tools"><span class="count" id="count"></span><div class="picks">${pick('stack', 'Filter by stack', 'cpu', stack || 'Any stack', '<option value="">Any stack</option>' + all.map((x) => '<option ' + (x === stack ? 'selected' : '') + '>' + e(x) + '</option>').join(''))}</div></div><div id="people"></div></div></div></div>`)
  $('#search').oninput = (ev) => {
    term = ev.target.value
    keep()
    people()
  }
  people()
  land()
}
// Header state: the active tab, and Review only when something waits.
function chrome() {
  spy?.disconnect()
  const link = $('#review-link')
  link.hidden = !db.proposals.length && tab !== 'review'
  link.textContent =
    'Review' + (db.proposals.length ? ' · ' + db.proposals.length : '')
  document
    .querySelectorAll('header a[href^="/"]:not(.logo)')
    .forEach((a) => a.classList.toggle('on', a.pathname === '/' + tab))
  // On a narrow screen the links scroll sideways. Keep the open one in view.
  const on = $('header nav a.on'),
    nav = $('header nav')
  if (
    on &&
    (on.offsetLeft < nav.scrollLeft ||
      on.offsetLeft + on.offsetWidth > nav.scrollLeft + nav.clientWidth)
  )
    nav.scrollTo({
      left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2,
      behavior: calm() ? 'auto' : 'smooth',
    })
  ink()
}
// The line under the open link slides from one to the next.
function ink() {
  const on = $('header nav a.on'),
    line = $('#ink')
  line.style.opacity = on ? 1 : 0
  if (on)
    line.style.transform = `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth / 100})`
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
function review() {
  const kinds = {
    'new-technique': 'New technique',
    'new-implementation': 'New implementation',
    redraft: 'Refreshed guide',
    're-pin': 'Re-pin',
    flag: 'Upstream flag',
    removal: 'Removal',
  }
  main.innerHTML = `<div class="wrap"><div class="subhead"><div><h1>Review</h1><p>What the pipeline wants to publish. Nothing goes into the catalog until you accept it here.</p></div></div>
 <div class="proposals">${
   db.proposals
     .map((p) => {
       const s = db.specs.find((x) => x.preview === p.id)
       return `<article class="proposal"><div class="split"><div><div class="label">${e(kinds[p.kind] || p.kind)}</div><h3>${e(p.title)}</h3></div>${p.score != null ? `<span class="fact">${ic('badge-check')}${Math.round(p.score * 100)}% of claims supported</span>` : ''}</div>
 <ul class="changes">${p.changes.map((c) => '<li>' + e(c) + '</li>').join('')}</ul>
 <div class="buttons">${s ? `<a class="btn primary" href="/${s.id}">${ic('book-open')}Read the guide</a>` : ''}${button('report', 'Report', 'file-text', p.id)}${
   p.pr
     ? `<a class="btn" target="_blank" rel="noreferrer" href="${e(p.pr.url)}">Pull request ${ic('arrow-up-right')}</a>`
     : button('accept', 'Accept', 'check', p.id) +
       `<select data-id="${e(p.id)}" class="turn" aria-label="Turn away"><option value="">Turn away…</option><option value="shallow">Too shallow</option><option value="wrong">Wrong</option><option value="duplicate">Duplicate</option><option value="not-notable">Not notable</option><option value="closed">Other</option></select>`
 }</div></article>`
     })
     .join('') ||
   empty(
     'Nothing is waiting',
     'Run the pipeline on a repository, or wait for the next scheduled tick.',
   )
 }</div></div>`
  iconize()
}
const searchBox = (hint) =>
  `<div class="search">${ic('search')}<input id="search" type="search" aria-label="Search techniques" placeholder="${hint}" value="${e(term)}"><kbd>/</kbd></div>`
function render() {
  chrome()
  if (tab === 'review') return review()
  const packs = tab === 'packs',
    browse = tab === 'browse'
  const all = [...new Set(shelf().flatMap(stacks))].sort()
  const names = {
    Featured: 'Featured',
    Newest: 'Newest',
    Downloads: social() ? 'Most used' : 'Most downloaded',
    Liked: social() ? 'Most liked' : 'Liked first',
    Name: 'Name A–Z',
  }
  paint(
    (tab === 'explore'
      ? `<div class="hero"><canvas aria-hidden="true"></canvas><div class="wrap"><h1>What do you want to build?</h1><p>See how open-source projects solved it, then hand the guide to your AI and build your own.</p>
 ${searchBox('Search techniques, repos, stacks…')}
 <div class="by"><span>${ic('users')}Browse by creator</span>${creators()
   .slice(0, 5)
   .map(
     (c) =>
       `<a href="/by/${e(c.id)}">${e(c.name)}<b>${c.guides.length}</b></a>`,
   )
   .join(
     '',
   )}<a class="all" href="/creators">All ${creators().length} creators${ic('arrow-right')}</a></div></div></div>`
      : '') +
      `<div class="wrap">${
        tab === 'explore'
          ? ''
          : browse
            ? `<div class="subhead slim"><h1>All techniques</h1>${searchBox('Search techniques, repos, stacks…')}</div><div class="gallery"><aside class="filters" id="filters" aria-label="Categories"></aside><div><div class="tools"><span class="count" id="count"></span><div class="picks">${pick(
                'license',
                'Filter by upstream license',
                'scale',
                {
                  '': 'Any license',
                  permissive: 'Permissive',
                  MIT: 'MIT only',
                }[license],
                [
                  ['', 'Any license'],
                  ['permissive', 'Permissive licenses'],
                  ['MIT', 'MIT only'],
                ]
                  .map(
                    ([v, l]) =>
                      '<option value="' +
                      v +
                      '" ' +
                      (v === license ? 'selected' : '') +
                      '>' +
                      l +
                      '</option>',
                  )
                  .join(''),
              )}${pick(
                'maker',
                'Filter by creator',
                'user-round',
                maker ? creator(maker).name : 'Any creator',
                '<option value="">Any creator</option>' +
                  [...creators()]
                    .sort((a, b) => a.id.localeCompare(b.id))
                    .map(
                      (c) =>
                        '<option value="' +
                        e(c.id) +
                        '" ' +
                        (c.id === maker ? 'selected' : '') +
                        '>' +
                        e(c.name) +
                        ' (' +
                        c.guides.length +
                        ')</option>',
                    )
                    .join(''),
              )}${pick('stack', 'Filter by stack', 'cpu', stack || 'Any stack', '<option value="">Any stack</option>' + all.map((x) => '<option ' + (x === stack ? 'selected' : '') + '>' + e(x) + '</option>').join(''))}${pick(
                'sort',
                'Sort gallery',
                'arrow-down-wide-narrow',
                names[order],
                Object.entries(names)
                  .map(
                    ([k, v]) =>
                      '<option value="' +
                      k +
                      '" ' +
                      (k === order ? 'selected' : '') +
                      '>' +
                      v +
                      '</option>',
                  )
                  .join(''),
              )}</div></div>`
            : `<div class="subhead"><div><h1>${packs ? 'Packs' : 'Saved'}</h1><p>${packs ? 'Ordered sets of techniques for one AI handoff.' : 'Your saved techniques and packs, ' + (account.user ? 'kept with your account.' : 'on this device.')}</p></div>${packs ? button('newpack', 'New pack', 'plus', '', 'primary') : ''}</div>`
      }
 <div class="grid ${packs ? 'packgrid' : ''}" id="grid"></div>${browse ? '</div></div>' : ''}<div class="fine foot">Blueprint Bin · ${db.goals.length} goals · ${shelf().length} techniques · ${db.specs.filter((s) => !s.preview).length} implementations · ${new Set(db.specs.filter((s) => !s.preview).map((s) => s.repo)).size} repositories · Illustrations are generated, not upstream screenshots${social() ? '' : ' · Likes and downloads stay on this device'}</div></div>`,
  )
  if (tab === 'explore') hero()
  if ($('#search'))
    $('#search').oninput = (ev) => {
      term = ev.target.value
      keep()
      if (tab === 'browse') filters()
      grid()
    }
  if (browse) filters()
  grid()
}
// Docs are their own script and file, fetched the first time they are opened.
let manual
const loadDocs = () =>
  (manual ||= Promise.all([
    import('/docs.js'),
    fetch('/docs.json').then((r) => (r.ok ? r.json() : Promise.reject())),
  ]))
async function docsPage(id) {
  tab = 'docs'
  chrome()
  let docs, file
  try {
    ;[docs, file] = await loadDocs()
  } catch {
    manual = null
    main.innerHTML = `<div class="wrap"><div class="empty"><h3>The docs did not load</h3><p>Check the connection, then try again.</p>${button('docs', 'Try again', 'rotate-cw')}</div></div>`
    return
  }
  // Someone who moved on while it loaded gets the page they asked for.
  if (!/^docs(\/|$)/.test(here())) return
  main.innerHTML = docs.view(
    file.pages,
    id || 'start',
    { e, ic, command },
    {
      site: site.hosted ? location.origin : site.site || 'https://<site>',
      repo: site.repo,
      hosted: site.hosted,
    },
  ).html
  land()
}
// The changelog is its own script and file too.
let changes,
  logArea = '',
  logPage = 0
const loadChanges = () =>
  (changes ||= Promise.all([
    import('/changelog.js'),
    fetch('/changelog.json').then((r) => (r.ok ? r.json() : Promise.reject())),
  ]))
async function changelogPage() {
  tab = 'changelog'
  chrome()
  let page, log
  try {
    ;[page, log] = await loadChanges()
  } catch {
    changes = null
    main.innerHTML = `<div class="wrap"><div class="empty"><h3>The changelog did not load</h3><p>Check the connection, then try again.</p>${button('docs', 'Try again', 'rotate-cw')}</div></div>`
    return
  }
  if (here() !== 'changelog') return
  main.innerHTML = page.view(
    log,
    logArea,
    logPage,
    { e, ic, button },
    { has: (id) => !!item(id), repo: site.repo, hosted: site.hosted },
  )
}
// The crew: the automated jobs behind the site, live. The page and the
// widget in the corner are one script, fetched with the first answer from
// /api/agents, and both are fed by the same poll: every few seconds while
// someone is working or the page is open, once a minute otherwise.
let crewKit,
  crewData,
  crewTimer,
  crewTurn = 0,
  crewBeat = 0,
  crewOpen = sessionStorage.getItem('pb-crew') === 'open'
// Whether visitors see the crew: its page, its link in the header and its
// pill. Off while the agents have no model credit to work with. worker/crew.mjs
// has the same switch.
const crewOn = false
const onCrew = () => crewOn && here() === 'crew'
function crewShow() {
  if (!crewOn || !crewData || !crewKit) return
  $('#crew-link').classList.toggle('live', crewData.working > 0)
  const box = $('#crew')
  // On its own page the crew needs no widget.
  box.hidden = onCrew()
  document.body.classList.toggle('crewed', !box.hidden)
  if (!box.hidden) {
    const html = crewKit.widget(
      crewData,
      crewOpen,
      crewTurn,
      { e, ic },
      { has: (id) => !!item(id) },
    )
    if (box.dataset.html !== html) {
      box.dataset.html = html
      box.innerHTML = html
    }
    box.classList.toggle('open', crewOpen)
  }
  if (onCrew() && crewData.feed)
    crewKit.paint(main, crewData, { e, ic }, { has: (id) => !!item(id) })
}
async function crewPoll() {
  clearTimeout(crewTimer)
  if (!crewOn || !social()) return
  const full = onCrew()
  if (!document.hidden)
    try {
      const [kit, data] = await Promise.all([
        (crewKit ||= import('/crew.js')),
        remote('/agents' + (full ? '' : '?brief')),
      ])
      crewKit = kit
      // Someone who moved on while it loaded gets the page they asked for.
      if (full === onCrew()) crewData = data
      crewShow()
    } catch {
      if (full && !$('.crew'))
        main.innerHTML = `<div class="wrap"><div class="empty"><h3>The crew did not answer</h3><p>Check the connection. This page tries again by itself.</p></div></div>`
    }
  const busy = crewData?.working > 0
  clearTimeout(crewTimer)
  crewTimer = setTimeout(
    crewPoll,
    full ? (busy ? 4000 : 12000) : busy ? 6000 : crewOpen ? 20000 : 60000,
  )
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) crewPoll()
})
// Between two answers: stopwatches run, and the pill takes turns when
// several agents work at once.
setInterval(() => {
  if (!crewKit?.tick || document.hidden) return
  crewKit.tick()
  if (++crewBeat % 4 === 0 && crewData?.working > 1) {
    crewTurn++
    crewShow()
  }
}, 1000)
async function crewPage() {
  tab = 'crew'
  chrome()
  // What is already known is shown at once, and the fresh answer follows.
  if (crewData?.feed && crewKit?.paint) crewShow()
  else
    main.innerHTML = `<div class="wrap"><div class="empty"><h3>Calling the crew…</h3></div></div>`
  await crewPoll()
}
// The page's address is its path: /crew, /docs/mcp, /<guide id>.
const here = () => {
  try {
    return decodeURIComponent(location.pathname.slice(1))
  } catch {
    return ''
  }
}
// from is the row of a guide's list of implementations that was clicked. The
// list then stays where it is while the guide around it changes.
function go(to, from) {
  const url = '/' + String(to).replace(/^[#/]+/, '')
  if (url === location.pathname + location.search) return route()
  leave()
  history.pushState({ k: Date.now().toString(36) }, '', url)
  at = history.state.k
  return travel(0, from)
}
// Back and Forward return to where the page was left, not to its top.
history.scrollRestoration = 'manual'
const places = JSON.parse(sessionStorage.getItem('pb-places') || '{}')
let at = history.state?.k || 'first',
  landing = 0,
  held,
  trip = 0,
  shown = ''
function leave() {
  places[at] = Math.round(scrollY)
  sessionStorage.setItem('pb-places', JSON.stringify(places))
}
addEventListener('pagehide', leave)
function land() {
  // The header stays as it was too, so that nothing on screen moves.
  if (held) {
    const row = document.querySelector('.rank.on')
    scrollTo(0, scrollY + row.getBoundingClientRect().top - held.top)
    held = null
    lastY = scrollY
    return
  }
  if (landing) fillTo(landing)
  scrollTo(0, landing)
  landing = 0
  lastY = scrollY
  document.documentElement.classList.remove('up')
}
// What a page needs before it can be drawn, so that the change itself is
// instant and the old page stays until the new one is ready.
async function prepare(page) {
  if (/^docs(\/|$)/.test(page)) await loadDocs().catch(() => {})
  else if (page === 'changelog') await loadChanges().catch(() => {})
  else if (page && item(page)) await ensure(page).catch(() => {})
}
// Moves to the address in the bar. The picture someone clicked grows into
// the picture on the page, and shrinks back on return.
async function travel(y, row) {
  const mine = ++trip,
    page = here(),
    from = shown,
    root = document.documentElement
  if (modal.open) modal.close()
  const slow = setTimeout(() => root.classList.add('loading'), 140)
  await prepare(page)
  clearTimeout(slow)
  // Someone who moved on while it loaded gets the page they asked for.
  if (mine !== trip) return
  root.classList.remove('loading')
  const draw = async () => {
    landing = y
    // Measured now: the reader may have scrolled while the guide loaded.
    held = row?.isConnected ? { top: row.getBoundingClientRect().top } : null
    await route()
  }
  if (!document.startViewTransition || calm() || document.hidden) return draw()
  const seen = (el) => {
    const r = el?.getBoundingClientRect()
    return r && r.bottom > 0 && r.top < innerHeight ? el : null
  }
  const picture = (id) =>
    seen(
      document.querySelector(
        `.card[data-item="${CSS.escape(techOf(spec(id) || {})?.id || id)}"] .art`,
      ),
    ) || seen($('.header-art'))
  const old = picture(page)
  if (old) old.style.viewTransitionName = 'art'
  const move = document.startViewTransition(async () => {
    await draw()
    const now = old && picture(from)
    if (!now) return
    now.style.viewTransitionName = 'art'
    await Promise.race([
      now
        .querySelector('img')
        ?.decode()
        .catch(() => {}),
      new Promise((ok) => setTimeout(ok, 90)),
    ])
  })
  // A second click cuts the first move short. That is not an error.
  move.ready.catch(() => {})
  move.finished
    .catch(() => {})
    .then(() => {
      for (const el of document.querySelectorAll('.art'))
        el.style.viewTransitionName = ''
    })
  return move.updateCallbackDone
}
// A search and its filters are part of the address: they survive Back and a
// reload, and can be sent to someone.
const knobs = {
  q: [() => term, (v) => (term = v), ''],
  category: [() => filter, (v) => (filter = v), 'All'],
  stack: [() => stack, (v) => (stack = v), ''],
  creator: [() => maker, (v) => (maker = v), ''],
  license: [() => license, (v) => (license = v), ''],
  sort: [() => order, (v) => (order = v), 'Featured'],
}
function keep() {
  const q = new URLSearchParams()
  for (const [k, [get, , none]] of Object.entries(knobs))
    if (get().trim() !== none) q.set(k, get().trim())
  history.replaceState(
    history.state,
    '',
    location.pathname + (q.size ? '?' + q : ''),
  )
}
function recall() {
  const q = new URLSearchParams(location.search)
  for (const [k, [, set, none]] of Object.entries(knobs)) set(q.get(k) || none)
  const known = {
    filter: filter === 'All' || shelf().some((t) => t.category === filter),
    stack: !stack || shelf().some((t) => stacks(t).includes(stack)),
    license: ['', 'permissive', 'MIT'].includes(license),
    order: ['Featured', 'Newest', 'Downloads', 'Liked', 'Name'].includes(order),
  }
  if (!known.filter) filter = 'All'
  if (!known.stack) stack = ''
  if (maker && !creator(maker)) maker = ''
  maker = maker.toLowerCase()
  if (!known.license) license = ''
  if (!known.order) order = 'Featured'
}
// Addresses used to keep the page after a "#", such as /#crew. Those links
// still land: the address is rewritten to the plain one.
function legacy() {
  const old = location.hash.slice(1)
  if (location.pathname !== '/' || old === 'signin-failed') return false
  if (!/^[\w.%-]+(\/[\w.%-]+)*$/.test(old)) return false
  history.replaceState(null, '', '/' + old + location.search)
  return true
}
let settled
async function route() {
  // While the crew is hidden, its address leads home.
  if (!crewOn && here() === 'crew') history.replaceState(null, '', '/')
  const page = here()
  if (modal.open) modal.close()
  // The entrance plays when someone arrives, not when data refreshes.
  // One that is still playing is left to finish.
  if (page !== shown) {
    main.classList.toggle('fresh', !landing && !related(page, shown))
    clearTimeout(settled)
    settled = setTimeout(() => main.classList.remove('fresh'), 1600)
  }
  shown = page
  name(page)
  if (page === 'crew' && crewOn && social()) {
    await crewPage()
    return land()
  }
  if (crewData) crewShow()
  if (page === 'changelog') {
    await changelogPage()
    return land()
  }
  if (page === 'docs' || page.startsWith('docs/'))
    return docsPage(page.slice(5))
  if (page.startsWith('goal/') && goal(page.slice(5)))
    return goalPage(goal(page.slice(5)))
  if (page === 'creators') return creatorsPage()
  if (page.startsWith('by/') && creator(page.slice(3)))
    return creatorPage(creator(page.slice(3)))
  if (page && item(page)) {
    if (site.hosted && !item(page).ids && !item(page).full) {
      await ensure(page).catch(() => {})
      // Someone who moved on while it loaded gets the page they asked for.
      if (here() !== page) return
    }
    remember(page)
    return entry(page)
  }
  if (!['', 'explore', 'browse', 'saved', 'packs', 'review'].includes(page))
    return lost(page)
  tab = page || 'explore'
  recall()
  render()
  land()
}
// The tab, the history and a bookmark say which page it is.
function name(page) {
  const x = page && (pack(page) || spec(page) || tech(page))
  const own = x
    ? x.repo
      ? naming(x)
      : x.title
    : page.startsWith('goal/')
      ? goal(page.slice(5))?.title
      : page.startsWith('by/')
        ? creator(page.slice(3)) &&
          'Guides to ' + creator(page.slice(3)).name + '’s code'
        : {
            browse: 'All techniques',
            packs: 'Packs',
            saved: 'Saved',
            docs: 'Docs',
            changelog: 'Changelog',
            crew: 'Crew',
            review: 'Review',
            creators: 'Creators',
          }[page.split('/')[0]]
  document.title = own
    ? own + ' · Blueprint Bin'
    : 'Blueprint Bin · Blueprints for game tech'
}
// An address with nothing behind it says so, and offers what it may have meant.
function lost(page) {
  tab = ''
  chrome()
  const close = rank(
    shelf(),
    page.split('/').at(-1).replace(/[-_]+/g, ' '),
    about,
    true,
  ).slice(0, 4)
  main.innerHTML = `<div class="wrap lost"><div class="empty"><h3>There is no page at this address</h3>It may have been renamed or taken out of the catalog.<div class="buttons">${button('find', 'Search', 'search', '', 'primary')}<a class="btn" href="/explore">See all goals</a></div></div>${close.length ? `<div class="near"><h2>You may be after</h2>${close.map(choice).join('')}</div>` : ''}</div>`
  land()
}
// The last guides opened on this device, offered first in the search panel.
const recent = () => {
  try {
    return JSON.parse(localStorage.getItem('pb-recent') || '[]').filter(entryOf)
  } catch {
    return []
  }
}
const remember = (id) =>
  localStorage.setItem(
    'pb-recent',
    JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 6)),
  )
// Search from any page: goals, techniques, single guides, packs and pages.
function finder() {
  const row = (href, icon, title, sub) =>
    `<a class="hit" role="option" href="${href}">${ic(icon)}<span><strong>${e(title)}</strong>${sub ? `<small>${e(sub)}</small>` : ''}</span>${ic('corner-down-left')}</a>`
  const block = (title, rows) =>
    rows.length ? `<h3>${title}</h3>` + rows.join('') : ''
  const goalRow = (g) =>
    row('/goal/' + g.id, 'compass', g.title, guided(g).length + ' techniques')
  const techRow = (t) =>
    row('/' + t.id, icons[t.category] || 'layers', t.title, t.summary)
  const specRow = (s) =>
    row('/' + s.id, 'file-code', naming(s), s.repo + ' · ' + s.tech)
  const places = [
    ['/browse', 'layout-grid', 'All techniques'],
    ['/packs', 'layers', 'Packs'],
    ['/saved', 'heart', 'Saved'],
    ['/creators', 'users', 'Creators'],
    ['/docs/mcp', 'terminal', 'Connect your agent'],
    ['/docs', 'book-open', 'Docs'],
    ['/changelog', 'history', 'Changelog'],
  ]
  popup(
    `<div class="finder"><div class="search">${ic('search')}<input id="find" type="search" role="combobox" aria-expanded="true" aria-controls="hits" aria-label="Search everything" placeholder="Search goals, techniques, repos…" autocomplete="off" spellcheck="false">${close()}</div><div id="hits" role="listbox" aria-label="Results"></div><div class="keys"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div></div>`,
  )
  const input = $('#find'),
    hits = $('#hits')
  let n = 0
  const mark = (to) => {
    const rows = [...hits.querySelectorAll('.hit')]
    if (!rows.length) return
    n = (to + rows.length) % rows.length
    rows.forEach((r, i) => {
      r.classList.toggle('on', i === n)
      r.ariaSelected = i === n
      r.id = 'hit-' + i
    })
    input.setAttribute('aria-activedescendant', 'hit-' + n)
    rows[n].scrollIntoView({ block: 'nearest' })
  }
  const show = () => {
    const q = input.value.trim()
    if (!q)
      hits.innerHTML =
        block(
          'Opened lately',
          recent().map((id) => {
            const x = entryOf(id) || pack(id)
            return x.repo ? specRow(x) : techRow(x)
          }),
        ) +
        block('Goals', db.goals.filter((g) => guided(g).length).map(goalRow))
    else {
      const goals = rank(db.goals, q, (g) => [
        g.title,
        g.techniques.map((t) => t.title).join(' '),
      ])
      const techs = rank(shelf(), q, about)
      const specs = rank(
        db.specs.filter((s) => !s.preview),
        q,
        (s) => [s.variant || s.title, s.repo + ' ' + s.tech],
      )
      hits.innerHTML =
        block('Techniques', techs.slice(0, 6).map(techRow)) +
          block('Goals', goals.slice(0, 3).map(goalRow)) +
          block('Guides', specs.slice(0, 6).map(specRow)) +
          block(
            'Packs',
            rank(db.packs, q, (p) => [p.title, p.summary])
              .slice(0, 3)
              .map((p) => row('/' + p.id, 'layers', p.title, p.summary)),
          ) +
          block(
            'Creators',
            rank(creators(), q, (c) => [c.name, reposOf(c).join(' ')])
              .slice(0, 3)
              .map((c) =>
                row(
                  '/by/' + c.id,
                  'user-round',
                  c.name,
                  plural(c.guides.length, 'guide'),
                ),
              ),
          ) +
          block(
            'Pages',
            rank(places, q, (p) => [p[2]]).map((p) => row(...p)),
          ) || `<p class="none">Nothing matches “${e(q)}”.</p>`
      hits.insertAdjacentHTML(
        'beforeend',
        techs.length > 6
          ? row(
              '/browse?q=' + encodeURIComponent(q),
              'layout-grid',
              'See all ' + techs.length + ' techniques',
            )
          : '',
      )
    }
    hits.scrollTop = 0
    mark(0)
  }
  input.oninput = show
  input.onkeydown = (ev) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[ev.key]
    if (by) mark(n + by)
    else if (ev.key === 'Enter') hits.querySelector('.hit.on')?.click()
    // A search box spends the first Escape on emptying itself.
    else if (ev.key === 'Escape') modal.close()
    else return
    ev.preventDefault()
  }
  hits.onpointermove = (ev) => {
    const hit = ev.target.closest('.hit')
    if (hit && !hit.classList.contains('on'))
      mark([...hits.querySelectorAll('.hit')].indexOf(hit))
  }
  show()
  input.focus()
}
// The bar steps aside while someone reads down, and is back as soon as they
// turn around. The crew pill does the same.
let lastY = 0,
  ticking = false
addEventListener(
  'scroll',
  () => {
    if (ticking) return
    ticking = true
    requestAnimationFrame(() => {
      ticking = false
      const y = Math.max(0, scrollY)
      if (Math.abs(y - lastY) < 6) return
      document.documentElement.classList.toggle('up', y > lastY && y > 140)
      lastY = y
    })
  },
  { passive: true },
)
if (!/Mac|iP(hone|ad)/.test(navigator.platform))
  $('header kbd').textContent = 'Ctrl K'
function measure() {
  document.documentElement.style.setProperty(
    '--head',
    $('header').offsetHeight + 'px',
  )
  ink()
}
function choice(x) {
  return `<a class="choice" href="/${x.id}">${ic(icons[x.category] || 'layers')}<span><strong>${e(x.repo ? naming(x) : x.title)}</strong><small>${e(x.repo || x.summary)}</small></span>${ic('arrow-up-right')}</a>`
}
// Two or three sentences per paragraph keep dense guide prose readable.
// A guide's own paragraph breaks are kept.
// lead: the opening sentence stands out, so a section can be skimmed.
function prose(text, lead = false) {
  const out = []
  for (const block of String(text).split(/\n\s*\n/)) {
    const parts = block.trim().split(/(?<=[.!?])\s+(?=[A-Z(“"])/)
    for (let i = 0; i < parts.length; i += 3) {
      const first =
        lead && !out.length && parts.length > 1 && parts[0].length < 200
      out.push(
        '<p>' +
          (first ? '<span class="key">' + e(parts[i]) + '</span> ' : '') +
          e(parts.slice(i + (first ? 1 : 0), i + 3).join(' ')) +
          '</p>',
      )
    }
  }
  return out.join('')
}
const words = (s) =>
  [
    s.needs,
    s.mechanism,
    s.differs,
    s.contract,
    ...s.steps,
    s.integration,
    s.cost,
    s.risks,
    s.fixture,
    s.test,
  ]
    .join(' ')
    .split(/\s+/).length
const fileUrl = (s, f) =>
  `https://github.com/${e(s.repo)}/blob/${s.sha}/${e(f.split('#')[0].split('/').map(encodeURIComponent).join('/') + (f.includes('#') ? '#' + f.split('#')[1] : ''))}`
function facts(s) {
  const origin = {
    curated: ['badge-check', 'Curated'],
    pipeline: ['bot', 'Pipeline, verified'],
    community: ['users', 'Community'],
  }[s.origin] || ['file-search', s.status]
  const row = (icon, name, value, cls = '', title = '') =>
    `<div class="${cls}"${title ? ` title="${title}"` : ''}><dt>${ic(icon)}${name}</dt><dd>${value}</dd></div>`
  return `<dl class="facts">${row(
    'scale',
    'License',
    e(s.license || (s.local ? 'Not checked' : 'Unclear')),
    s.license ? '' : 'warn',
    'Upstream license. It is shown as information, not as permission to copy.',
  )}${row(origin[0], 'Origin', e(origin[1]))}${s.verify?.score != null ? row('list-checks', 'Claims confirmed', Math.round(s.verify.score * 100) + '%', '', 'A second model compared the guide with the cited lines.') : ''}${
    s.checked || s.verified_at
      ? row(
          'calendar-check',
          'Last checked',
          e(day(s.checked || s.verified_at)),
          '',
          'The last day this guide was compared with its repository. Every guide is checked daily.',
        )
      : ''
  }${row('git-commit-horizontal', 'Revision', `<a target="_blank" rel="noreferrer" href="https://github.com/${e(s.repo)}/tree/${s.sha}">${e(s.sha.slice(0, 8))}</a>`)}${s.steps ? row('clock', 'Reading time', Math.max(1, Math.round(words(s) / 220)) + ' min') : ''}${s.upstream ? row('triangle-alert', 'Upstream', e(s.upstream), 'warn') : ''}</dl>`
}
const day = (d) =>
  new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
function sections(s) {
  const out = [['Inputs and assumptions', prose(s.needs, true)]],
    numbered = s.steps.every((x) => /^\d+[.)]\s/.test(x)),
    claims = s.verify
      ? s.verify.supported + s.verify.unsupported + s.verify.contradicted
      : 0
  if (s.mechanism) out.push(['Reference mechanism', prose(s.mechanism, true)])
  if (s.differs) out.push(['How this one differs', prose(s.differs, true)])
  if (s.contract) out.push(['Data contract', prose(s.contract, true)])
  out.push([
    s.mechanism ? 'Implementation sequence' : 'Preliminary source map',
    '<ol class="seq">' +
      s.steps
        .map(
          (x) =>
            '<li>' +
            // Many guides number their own steps; the list already does.
            e(numbered ? x.replace(/^\d+[.)]\s+/, '') : x) +
            '</li>',
        )
        .join('') +
      '</ol>',
  ])
  if (s.integration)
    out.push(['Integration and parameters', prose(s.integration, true)])
  if (s.cost) out.push(['Cost and scaling', prose(s.cost, true)])
  out.push(['Tradeoffs', prose(s.risks, true)])
  if (s.fixture) out.push(['Worked acceptance case', prose(s.fixture, true)])
  out.push(['Validation plan', prose(s.test, true)])
  if (s.verify)
    out.push([
      'Audit',
      `<div class="meter" role="img" aria-label="${s.verify.supported} of ${claims} claims supported"><i style="width:${claims ? (100 * s.verify.supported) / claims : 0}%"></i></div><p>A second model checked this guide's factual claims against the cited lines before a person reviewed it. ${s.verify.supported} of ${claims} claims were supported${s.verify.contradicted ? ', ' + s.verify.contradicted + ' contradicted' : ''}. The longest run of text shared with the upstream source is ${s.verify.overlap} tokens.</p>${
        s.verify.flagged?.length
          ? '<p>Claims it could not confirm:</p><ul class="flagged">' +
            s.verify.flagged
              .map(
                (c) =>
                  '<li><strong>' +
                  e(c.verdict) +
                  '</strong> ' +
                  e(c.claim) +
                  '<small>' +
                  e(c.note) +
                  '</small></li>',
              )
              .join('') +
            '</ul>'
          : ''
      }`,
    ])
  out.push([
    'Source',
    `<p class="note">${ic('book-open')}Read the source to understand it, then write your own. Nothing here is meant to be copied.</p>${s.excerpted?.length ? '<p class="fine">Partial file coverage for ' + e(s.excerpted.join(', ')) + '</p>' : ''}<div id="cites" data-id="${s.id}">${s.files
      .map(
        (f, i) =>
          `<div class="cite" data-n="${i}"><div class="cite-head">${ic('file-code')}<a target="_blank" rel="noreferrer" href="${fileUrl(s, f)}">${s.evidence?.[i] ? '<strong>' + e(s.evidence[i].symbol) + '</strong> · ' : ''}${e(f)}</a>${ic('arrow-up-right')}</div></div>`,
      )
      .join(
        '',
      )}</div><p class="fine">Pinned to ${e(s.sha.slice(0, 10))}. ${permissive(s.license) && s.evidence?.length ? 'Cited lines are shown under the ' + e(s.license) + ' license of ' + e(s.repo) + '.' : s.evidence?.length ? 'Cited lines are not shown here because the repository declares no permissive license. Follow the links to read them on GitHub.' : ''}</p>`,
  ])
  return out
}
const anchor = (title) => 'sec-' + title.toLowerCase().replace(/[^a-z]+/g, '-')
function entry(id) {
  const p = pack(id),
    s = p ? null : item(id),
    t = p ? null : techOf(s)
  tab = p ? 'packs' : s.preview ? 'review' : 'explore'
  chrome()
  const save = (x) =>
    button(
      'like',
      liked(x.id) ? 'Saved' : 'Save',
      'heart',
      x.id,
      liked(x.id) ? 'liked' : '',
      'Toggle saved',
    )
  if (p) {
    const steps = p.ids.map((x) => entryOf(x)),
      repos = new Set(steps.map((x) => (x.repo ? x : lead(x)).repo)),
      unclear = [
        ...new Set(
          steps
            .map((x) => (x.repo ? x : lead(x)))
            .filter((i) => !i.license)
            .map((i) => i.repo),
        ),
      ],
      row = (icon, name, value, cls = '', title = '') =>
        `<div class="${cls}"${title ? ` title="${title}"` : ''}><dt>${ic(icon)}${name}</dt><dd>${value}</dd></div>`
    paint(`<div class="wrap entry"><a class="crumb" href="/packs">${ic('arrow-left')}Packs</a>
 <div class="entry-head set" id="overview"><div><div class="label">${p.local ? 'Your pack' : 'Starter pack'}</div><h1>${e(p.title)}</h1><p class="lede">${e(p.summary)}</p><div class="meta"><span>${steps.length} ${steps.length === 1 ? 'guide' : 'guides'}, built in order</span><span>${repos.size} ${repos.size === 1 ? 'repository' : 'repositories'}</span></div></div><div class="packart">${p.ids
   .slice(0, 3)
   .map((x) => art(entryOf(x)))
   .join('')}</div></div>
 <div class="entry-body set-body"><aside class="rail lead" aria-label="Use this pack"><section class="use"><h2>Give it to your AI</h2><div id="jobs">${seg(p.id)}</div>
 ${button('copy', 'Copy for AI', 'sparkles', p.id, 'primary')}${button('modes', 'See what it receives', '', p.id, 'plain')}</section>
 <div class="keepers">${button('download', 'Download', 'download', p.id)}${save(p)}${button('edit', p.local ? 'Edit' : 'Duplicate', p.local ? 'square-pen' : 'copy', p.id)}${button('share', 'Copy link', 'link', p.id)}${p.local ? button('remove', 'Remove', 'trash-2', p.id, 'plain') : ''}</div>
 <dl class="facts">${row('layers', 'Guides', steps.length)}${row('git-branch', 'Repositories', repos.size)}${row(
   'scale',
   'Licenses',
   e(
     [
       ...new Set(
         steps.map((x) => (x.repo ? x : lead(x)).license).filter(Boolean),
       ),
     ].join(', '),
   ) +
     (unclear.length
       ? `<span class="unsure">${unclear.length < repos.size ? 'Unclear for ' + unclear.length + ' of ' + repos.size + ' repositories' : 'Unclear for every repository'}</span>`
       : ''),
   unclear.length ? 'mixed' : '',
   'Upstream licenses. They are shown as information, not as permission to copy.',
 )}</dl>${unclear.length ? `<p class="unsure-note">${ic('triangle-alert')}<span>GitHub names no standard license for ${unclear.map((r) => `<a target="_blank" rel="noreferrer" href="https://github.com/${e(r)}">${e(r)}</a>`).join(', ')}. Read ${unclear.length === 1 ? 'its' : 'their'} license ${unclear.length === 1 ? 'file' : 'files'} before you rely on ${unclear.length === 1 ? 'it' : 'them'}.</span></p>` : ''}</aside>
 <article class="guide"><h2>Build it in this order</h2>${p.notes ? prose(p.notes) : ''}<ol class="order">${steps
   .map((x, n) => {
     const i = x.repo ? x : lead(x),
       t = techOf(i)
     return `<li><a class="stage" href="/${x.id}"><span class="n">${n + 1}</span>${art(x)}<span class="what"><strong>${e(t.title)}</strong>${i.variant && i.variant !== t.title ? `<em>${e(i.variant)}</em>` : ''}<span class="gist">${e((i.summary || '').match(/^.*?[.!?](?=\s|$)/)?.[0] || '')}</span><small><span>${e(i.repo)}</span><span class="${i.license ? '' : 'warn'}">${e(i.license || 'License unclear')}</span></small></span>${ic('arrow-right')}</a></li>`
   })
   .join('')}</ol></article></div></div>`)
    iconize()
    return land()
  }
  const parts = sections(s),
    watch = db.watches.find((x) => x.repo === s.repo),
    many = t.implementations.length > 1
  const waiting = s.preview && db.proposals.find((x) => x.id === s.preview)
  paint(`<div class="wrap entry"><a class="crumb" href="/${waiting ? 'review' : goal(t.goal) ? 'goal/' + t.goal : 'explore'}">${ic('arrow-left')}${waiting ? 'Review' : goal(t.goal) ? e(goal(t.goal).title) : 'Goals'}</a>
 ${
   waiting
     ? `<div class="banner">${ic('hourglass')}<span><strong>Proposed, not published.</strong> Check it against the cited lines, then decide.</span>${
         waiting.pr
           ? `<a class="btn" target="_blank" rel="noreferrer" href="${e(waiting.pr.url)}">Pull request ${ic('arrow-up-right')}</a>`
           : button('accept', 'Accept', 'check', waiting.id, 'primary') +
             `<select data-id="${e(waiting.id)}" class="turn" aria-label="Turn away"><option value="">Turn away…</option><option value="shallow">Too shallow</option><option value="wrong">Wrong</option><option value="duplicate">Duplicate</option><option value="not-notable">Not notable</option><option value="closed">Other</option></select>`
       }</div>`
     : ''
 }
 <div class="entry-head" id="overview"><div><h1>${e(t.title)}</h1>${s.variant && s.variant !== t.title ? `<div class="variant">${e(s.variant)}</div>` : ''}<p class="lede">${e(s.summary)}</p><div class="meta">${repoLink(s)}<span>${e(s.tech)}</span>${creator(s.repo.split('/')[0])?.guides.length > 1 ? `<a class="more-by" href="/by/${e(s.repo.split('/')[0].toLowerCase())}">${ic('user-round')}More from ${e(s.repo.split('/')[0])}</a>` : ''}</div></div>${art(s.thumb ? s : t, 'header-art')}</div>
 <div class="entry-body"><nav class="toc" aria-label="Sections"><button type="button" class="top" data-a="jump" data-id="overview">Overview</button>${parts.map(([h]) => `<button type="button" data-a="jump" data-id="${anchor(h)}">${e(h)}</button>`).join('')}${social() ? '<button type="button" class="top" data-a="jump" data-id="talk">Comments</button>' : ''}${button('copy', 'Copy for AI', 'sparkles', s.id, 'toc-copy')}</nav>
 ${rail(s, t, many)}
 <article class="guide">
 ${
   many
     ? `<div class="ranked"><div class="split"><h2>${t.implementations.length} implementations to choose from</h2>${social() ? ballot(s) : button('like', liked(s.id) ? 'Your pick' : 'Mark this one as best', 'thumbs-up', s.id, 'vote' + (liked(s.id) ? ' liked' : ''), 'Vote for this implementation')}</div>${t.implementations
         .map((x, n) => {
           const i = spec(x)
           return `<a class="rank ${x === s.id ? 'on' : ''}" href="/${x}" ${x === s.id ? 'aria-current="true"' : ''}><span class="n">${n + 1}</span><span class="what"><strong>${e(i.variant || i.repo)}</strong><small>${e(i.repo)} · ${e(i.tech)} · ${e(i.license || 'license unclear')}${i.preview ? ' · proposed' : ''}${social() && votesFor(x) ? ' · ' + votesFor(x) + (votesFor(x) === 1 ? ' vote' : ' votes') : ''}</small></span><span class="diff">${e((i.gist || i.differs || i.summary || '').match(/^.*?[.!?](?=\s|$)/)?.[0] || '')}</span></a>`
         })
         .join('')}</div>`
     : ''
 }
 ${parts.map(([h, body]) => `<section id="${anchor(h)}"><h2>${e(h)}</h2>${body}</section>`).join('')}
 ${social() ? `<section id="talk" class="talk" data-id="${s.id}"><h2>Comments</h2><div id="comments" data-id="${s.id}" class="fine">Loading…</div></section>` : ''}
 ${
   site.repo && !s.local
     ? `<section class="local-tools"><h2>About this entry</h2><div class="buttons"><a class="btn" target="_blank" rel="noreferrer" href="${issue('3-guide-problem.yml', { entry: s.id })}">${ic('message-square-warning')}Report a problem with this guide</a><a class="btn" target="_blank" rel="noreferrer" href="${issue('6-remove-my-repo.yml', { repository: 'https://github.com/' + s.repo })}">${ic('shield-x')}I maintain ${e(s.repo.split('/')[1])}: flag or remove it</a></div>${social() && account.user?.provider === 'github' && account.user.handle.toLowerCase() === s.repo.split('/')[0].toLowerCase() ? button('removal', 'Remove my repository now', 'trash-2', s.repo, 'plain') : ''}<p class="fine">Maintainers can also add the topic <code>blueprintbin-optout</code> to their repository. The next upstream check then removes it without anyone asking.</p></section>`
     : ''
 }
 ${
   site.hosted
     ? ''
     : `<section class="local-tools"><h2>On this device</h2><div class="buttons"><a class="btn" href="/specs/${s.id}.md" target="_blank">View Markdown ${ic('arrow-up-right')}</a>${button('rescan', 'Scan repository', 'scan-search', s.id)}<select id="watch" data-id="${s.id}" aria-label="Watch repository">${[0, 1, 24].map((n, i) => `<option value="${n}" ${watch?.hours === n ? 'selected' : ''}>${['Watch for updates', 'Check hourly', 'Check daily'][i]}</option>`).join('')}</select>${s.local ? button('remove', 'Remove', 'trash-2', s.id, 'plain') : ''}</div>
 ${watch ? `<div class="fine spacer">${e(watch.error || (!watch.checked ? 'Checking on the next server cycle.' : watch.latest !== s.sha ? 'A different revision is available. Scan to review it.' : 'Up to date.'))} Checks run while Blueprint Bin is open.</div>` : ''}</section>`
 }</article></div>${onward(t)}</div><i class="readbar" aria-hidden="true"></i>`)
  iconize()
  land()
  const links = [...document.querySelectorAll('.toc [data-a="jump"]')]
  spy = new IntersectionObserver(
    (rows) => {
      for (const r of rows)
        if (r.isIntersecting)
          links.forEach((l) => {
            const on = l.dataset.id === r.target.id
            l.classList.toggle('on', on)
            // The index is a horizontal strip on narrow screens.
            if (on && innerWidth < 1400)
              l.parentNode.scrollTo({
                // Clear of the copy button, which stays at the start.
                left: l.offsetLeft - $('.toc-copy').offsetWidth - 34,
                behavior: 'smooth',
              })
          })
    },
    { rootMargin: '-10% 0px -75% 0px' },
  )
  document
    .querySelectorAll('#overview, .guide section[id]')
    .forEach((x) => spy.observe(x))
  if (permissive(s.license) && s.evidence?.length) cites(s)
  if (social()) {
    talk(s.id)
    // Someone else may have voted since this page loaded.
    remote('/votes')
      .then(async (fresh) => {
        if (JSON.stringify(fresh) === JSON.stringify(tally)) return
        tally = fresh
        await load()
        if (item(here()) === item(id)) {
          const y = scrollY
          entry(id)
          scrollTo(0, y)
        }
      })
      .catch(() => {})
  }
}
const jobs = {
  Research: 'Compare with my project and suggest an experiment. No edits.',
  Implement: 'Build the relevant parts and validate them.',
  Improve: 'Target a weakness and check before and after.',
}
const job = () => {
  const m = localStorage.getItem('pb-mode')
  return jobs[m] ? m : 'Research'
}
const seg = (id) =>
  `<div class="seg" role="group" aria-label="What your AI should do">${Object.keys(
    jobs,
  )
    .map(
      (m) =>
        `<button type="button" aria-pressed="${m === job()}" class="${m === job() ? 'on' : ''}" data-a="job" data-mode="${m}" data-id="${id}">${m}</button>`,
    )
    .join('')}</div><small class="job">${jobs[job()]}</small>`
// Everything someone does with a guide, beside it while they read.
function rail(s, t, many) {
  return `<aside class="rail lead" aria-label="Use this guide"><section class="use"><h2>Give it to your AI</h2><div id="jobs">${seg(s.id)}</div>
 ${button('copy', 'Copy for AI', 'sparkles', s.id, 'primary')}${button('modes', 'See what it receives', '', s.id, 'plain')}</section>
 <div class="keepers">${button('download', 'Download', 'download', s.id)}${s.preview ? '' : button('like', liked(t.id) ? 'Saved' : 'Save', 'heart', t.id, liked(t.id) ? 'liked' : '', 'Toggle saved') + button('add', 'Add to pack', 'folder-plus', t.id)}${button('share', 'Copy link', 'link', s.id)}${social() && !many ? ballot(s) : ''}</div>
 ${facts(s)}</aside>`
}
// The end of a guide leads to the others under the same goal, starting with
// the one after it.
function onward(t) {
  const g = goal(t.goal),
    all = g ? guided(g).map((x) => tech(x.id)) : [],
    i = all.findIndex((x) => x.id === t.id)
  const next = [...all.slice(i + 1), ...all.slice(0, Math.max(i, 0))]
  return next.length
    ? `<section class="onward"><div class="split"><h2>${e(g.title)}</h2><a class="more-link" href="/goal/${g.id}">See all ${all.length}${ic('arrow-right')}</a></div><div class="grid">${next.slice(0, 4).map(card).join('')}</div></section>`
    : ''
}
// The vote button on the published site: everyone's count, and yours.
function ballot(s) {
  const n = votesFor(s.id),
    mine = tally.mine.includes(s.id)
  return button(
    'vote',
    (mine ? 'Voted' : 'Vote') + (n ? ' · ' + n : ''),
    'thumbs-up',
    s.id,
    'vote' + (mine ? ' liked' : ''),
    mine ? 'Take your vote back' : 'Vote for this implementation',
  )
}
const ago = (iso) => {
  const d = (Date.now() - new Date(iso)) / 864e5
  return d < 1 ? 'today' : d < 2 ? 'yesterday' : Math.floor(d) + ' days ago'
}
async function talk(id) {
  const box = $('#comments')
  try {
    const list = await remote('/comments?id=' + encodeURIComponent(id))
    if ($('#talk')?.dataset.id !== id) return
    box.className = ''
    morph(
      box,
      (list
        .map(
          (c) =>
            `<article class="say">${initials(c.by)}<div><div class="by"><strong>${e(c.by.name)}</strong>${c.by.handle ? ' <span>@' + e(c.by.handle) + '</span>' : ''}${c.agent ? ' <span class="tag">through their agent</span>' : ''}${c.hidden ? ' <span class="tag">hidden</span>' : ''} <span>· ${ago(c.at)}</span>${c.mine && !c.hidden ? button('hide', 'Hide', '', c.key, 'plain small') : ''}</div><p>${e(c.text)}</p></div></article>`,
        )
        .join('') || '<p class="fine">Nobody has commented yet.</p>') +
        (account.user || account.providers.length
          ? `<form id="say"><textarea id="said" maxlength="2000" placeholder="What worked, what did not, what the guide got wrong. Agents can comment too, with a token from your account menu." required>${e(draft?.id === id ? draft.text : '')}</textarea><div class="buttons spacer"><button class="primary">${account.user ? 'Comment' : 'Sign in and post'}</button></div></form>`
          : ''),
    )
    iconize()
    const form = $('#say')
    if (form)
      form.onsubmit = async (ev) => {
        ev.preventDefault()
        // Signed out: keep what was written and post it after sign-in.
        if (!account.user)
          return signin({ a: 'comment', id, text: $('#said').value })
        try {
          draft = null
          await remote('/comment', { id, text: $('#said').value })
          form.reset()
          await talk(id)
          notify('Comment posted')
        } catch (err) {
          notify(err.message)
        }
      }
  } catch {
    box.textContent = 'Comments could not be loaded.'
  }
}
// intent: what the person was doing when sign-in came up, such as
// { a: 'vote', id } or { a: 'comment', id, text }. It is finished for them
// when they come back, on the page and at the scroll position they left.
const brand = (id) =>
  id === 'github'
    ? github
    : ic(
        id === 'x'
          ? 'at-sign'
          : id === 'google'
            ? 'circle-user'
            : 'flask-conical',
      )
function signin(intent = null) {
  sessionStorage.setItem(
    'pb-resume',
    JSON.stringify({
      intent,
      path: location.pathname + location.search,
      y: scrollY,
    }),
  )
  panel(
    'Sign in',
    `<p>${
      intent?.a === 'vote'
        ? 'One step and your vote is in. You will come straight back here.'
        : intent?.a === 'comment'
          ? 'One step and your comment is posted. What you wrote is kept.'
          : 'Optional. Reading, copying and saving need no account. Signing in keeps your likes and packs with you, and lets you vote and comment.'
    }</p>${account.providers
      .map(
        (p) =>
          `<a class="choice" href="${site.api}/auth/${p.id}/start?next=${encodeURIComponent(location.pathname)}">${brand(p.id)}<span><strong>Continue with ${e(p.name)}</strong></span>${ic('arrow-right')}</a>`,
      )
      .join(
        '',
      )}<p class="fine spacer">Blueprint Bin keeps your public name, handle and avatar address. It does not ask for your email or for access to anything else.</p>`,
  )
}
// Back from signing in: finish what was started, where it was started.
async function resume(failed) {
  let was
  try {
    was = JSON.parse(sessionStorage.getItem('pb-resume'))
  } catch {
    // nothing to pick up
  }
  sessionStorage.removeItem('pb-resume')
  if (failed) {
    if (was?.intent?.a === 'comment') draft = was.intent
    history.replaceState(null, '', was?.path || '/')
    route()
    return notify('Sign-in did not complete. Nothing was changed.')
  }
  if (!was || !account.user) return
  // Whatever the provider did to the address, land on the page left behind.
  if (was.path && location.pathname + location.search !== was.path) {
    history.replaceState(null, '', was.path)
    route()
  }
  const name = account.user.handle
    ? '@' + account.user.handle
    : account.user.name
  const { intent } = was
  let said = 'Signed in as ' + name + '.'
  try {
    if (intent?.a === 'vote') {
      if (!tally.mine.includes(intent.id))
        tally = await remote('/vote', { id: intent.id })
      await load()
      route()
      said += ' Your vote is in.'
    }
    if (intent?.a === 'comment') {
      await remote('/comment', { id: intent.id, text: intent.text })
      said += ' Your comment is posted.'
    }
  } catch (err) {
    if (intent?.a === 'comment') draft = intent
    said += ' ' + err.message
  }
  if (intent?.a === 'comment') {
    route()
    setTimeout(() => $('#talk')?.scrollIntoView({ block: 'center' }), 400)
  } else scrollTo(0, was.y || 0)
  notify(said)
}
function profile() {
  const u = account.user
  const via =
    account.providers.find((p) => p.id === u.provider)?.name || u.provider
  panel(
    u.name,
    `<p class="signed">${brand(u.provider)}<span>Signed in with ${e(via)}${u.handle ? ' · @' + e(u.handle) : ''}${account.admin ? ' · moderator' : ''}</span></p>
 <h3>A token for your agent</h3><p class="fine">With it, your agent can vote and comment as you over MCP. Creating a new one retires the old one.</p><div id="minted">${button('token', 'Create a token', 'key-round')}</div>${account.admin ? '\n <h3>Usage</h3><a class="link" href="/api/usage" target="_blank" rel="noopener">Agents on the MCP endpoint, by day</a><p class="fine">Visitors to the site are in Cloudflare, under Analytics &amp; Logs, Web Analytics.</p>' : ''}
 <div class="leave">${button('signout', 'Sign out', 'log-out')}</div>`,
  )
}
// The header shows who is signed in, or offers to.
function who() {
  $('#who')?.remove()
  if (!social() || (!account.user && !account.providers.length)) return
  $('header .right').insertAdjacentHTML(
    'beforeend',
    account.user
      ? `<button id="who" type="button" class="plain" data-a="profile" title="Your account" aria-label="Your account">${initials(account.user)}<span class="lbl">${e(account.user.handle || account.user.name)}</span></button>`
      : `<button id="who" type="button" class="plain" data-a="signin" aria-label="Sign in">${ic('log-in')}<span class="lbl">Sign in</span></button>`,
  )
  iconize()
}
// Cited line ranges, fetched through the local server at the pinned revision.
async function cites(s) {
  try {
    const { ranges } = await api('source?id=' + encodeURIComponent(s.id))
    ranges.forEach((r, i) => {
      const box = document.querySelector(
        '#cites[data-id="' + s.id + '"] .cite[data-n="' + i + '"]',
      )
      if (!box || !r.lines || box.querySelector('pre')) return
      box.insertAdjacentHTML(
        'beforeend',
        '<pre>' +
          r.lines
            .map(
              ([n, line]) =>
                '<span class="ln">' + n + '</span>' + e(line) + '\n',
            )
            .join('') +
          '</pre>' +
          (r.lines.length > 14
            ? button(
                'unfold',
                'Show all ' + r.lines.length + ' lines',
                'chevrons-up-down',
                '',
                'unfold',
              )
            : ''),
      )
      if (r.lines.length > 14) box.classList.add('clip')
    })
    iconize()
  } catch {
    // The links above still lead to the source.
  }
}

async function copy(text, said = 'Copied to clipboard', b) {
  try {
    await navigator.clipboard.writeText(text)
    notify(said)
    done(b)
  } catch {
    panel(
      'Copy text',
      '<textarea id="manual" style="height:45vh" readonly>' +
        e(text) +
        '</textarea>',
    )
    $('#manual').select()
  }
}
async function handoffText(s, mode = 'Research') {
  if (site.hosted) {
    await ensure(s.id)
    return format.prompt(s, db, mode)
  }
  const res = await fetch('/prompts/' + s.id + '.md?mode=' + mode)
  if (!res.ok) throw Error('Could not prepare prompt')
  return res.text()
}
async function handoff(s, mode, b) {
  await copy(
    await handoffText(s, mode),
    'Copied. Paste it into your AI agent.',
    b,
  )
  // The copy is done. Counting it does not hold up the message that says so.
  if (social())
    remote('/count', { what: 'copy', id: s.id }).then(
      (r) => {
        if (!r.counted) return
        totals.copy[s.id] = (totals.copy[s.id] || 0) + 1
        db.counts[s.id] = usesOf(s.id)
        touch(s.id)
      },
      () => {},
    )
}
function modes(s, mode = localStorage.getItem('pb-mode') || 'Research') {
  localStorage.setItem('pb-mode', mode)
  const notes = jobs
  if ($('#jobs')) $('#jobs').innerHTML = seg(s.id)
  panel(
    'Copy for AI',
    `<p>${e(s.title)}${s.repo ? ' · ' + e(s.repo) : ''}</p>
 <div class="seg" role="tablist">${Object.keys(notes)
   .map(
     (m) =>
       `<button type="button" role="tab" aria-selected="${m === mode}" class="${m === mode ? 'on' : ''}" data-a="modes" data-mode="${m}" data-id="${s.id}">${m}</button>`,
   )
   .join('')}</div><small>${notes[mode]}</small>
 <div class="split spacer"><span class="field flat">What your agent receives</span><span class="fine" id="size"></span></div><pre class="code preview" id="preview" tabindex="0">Preparing…</pre>
 <div class="buttons spacer">${button('mode', 'Copy prompt', 'copy', s.id, 'primary')}<span class="fine">The guide and pinned links travel with the prompt. Upstream code does not.</span></div>`,
  )
  modal.querySelector('[data-a=mode]').dataset.mode = mode
  const token = modalVersion
  const show = async () => {
    try {
      const text = await handoffText(s, mode)
      if (token !== modalVersion) return
      $('#preview').textContent = text
      $('#size').textContent =
        text.length.toLocaleString() +
        ' characters · about ' +
        Math.round(text.length / 4).toLocaleString() +
        ' tokens'
    } catch (err) {
      $('#preview').textContent = err.message
    }
  }
  show()
}
function editor(s, add) {
  const editing = s?.local,
    ids = s ? [...s.ids] : add ? [add] : []
  const held = new Set(ids.map((x) => spec(x)?.technique || x))
  const all = [
    ...ids.map((x) => ({ id: x, title: label(x) })),
    ...shelf().filter((x) => !held.has(x.id)),
  ]
  panel(
    editing ? 'Edit pack' : 'New pack',
    `<form id="edit"><label class="field" for="name">Pack name</label><input id="name" class="box" maxlength="100" required placeholder="Alpine driving" value="${e(s ? s.title + (editing ? '' : ' copy') : '')}">
 <label class="field" for="notes">How should these work together?</label><textarea id="notes" placeholder="Describe shared inputs, constraints and integration order.">${e(s?.notes)}</textarea>
 <label class="field">Techniques · drag selected rows into integration order</label>
 <div class="picklist" id="order">${all.map((x) => `<label class="choice" draggable="true">${ic('grip-vertical')}<input type="checkbox" name="ids" value="${x.id}" ${ids.includes(x.id) ? 'checked' : ''}><span>${e(x.title)}</span></label>`).join('')}</div>
 <div class="error"></div><button class="primary spacer">Save pack</button></form>`,
  )
  let drag
  $('#order').ondragstart = (ev) => (drag = ev.target.closest('label'))
  $('#order').ondragover = (ev) => {
    ev.preventDefault()
    let row = ev.target.closest('label')
    if (row && drag && drag !== row)
      row[
        ev.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2
          ? 'after'
          : 'before'
      ](drag)
  }
  $('#edit').onsubmit = async (ev) => {
    ev.preventDefault()
    try {
      const p = await api('pack', {
        title: $('#name').value,
        id: editing ? s.id : undefined,
        summary: s?.summary,
        notes: $('#notes').value,
        ids: new FormData(ev.target).getAll('ids'),
      })
      await load()
      modal.close()
      go(p.id)
      notify('Pack saved')
    } catch (err) {
      $('.error').textContent = err.message
    }
  }
}
function addTo(t) {
  const packs = db.packs.filter((p) => p.local)
  panel(
    'Add to pack',
    `<p>${e(t.title)}</p>${packs.map((p) => `<button class="choice" data-id="${p.id}" data-a="append" data-spec="${t.id}" ${p.ids.includes(t.id) ? 'disabled' : ''}>${ic('layers')}<span>${e(p.title)}</span>${ic(p.ids.includes(t.id) ? 'check' : 'plus')}</button>`).join('')}
 <div class="spacer">${button('newpack', 'Create a pack', 'plus', t.id, 'primary')}</div>`,
  )
}
function research(input = '', hint = '') {
  query = input
  focus = hint
  panel(
    'New research',
    `<p>Start with a public GitHub repository, a file or folder URL, or describe one subsystem.</p>
 <form id="research"><label class="field" for="source">Repository or subsystem</label>
 <input class="box" id="source" placeholder="owner/repo or procedural cloud shadows" required maxlength="220" value="${e(query)}">
 <label class="field" for="focus">Focus <small>· optional</small></label><input id="focus" class="box" placeholder="Only the surface ripples in shallow rivers" maxlength="90" value="${e(focus)}">
 <div class="spacer buttons"><button class="primary">${ic('scan-search')}Find subsystems</button>${button('live', 'Search GitHub', 'globe')}</div></form>
 <div id="results" class="spacer"><div class="fine">Try a source already in the gallery</div>
 <div class="buttons spacer">${[
   ...new Set(
     db.specs.filter((s) => !s.local && !s.preview).map((s) => s.repo),
   ),
 ]
   .slice(0, 3)
   .map((n) => button('example', n, '', n))
   .join('')}</div>
 <p class="fine spacer">Saved sources work offline. Searching GitHub sends the entered query to GitHub. New imports stay on this device.</p>
 ${db.watches.length ? '<h3>Watched repositories</h3>' + db.watches.map((w) => `<button class="choice" data-a="remote" data-id="${e(w.repo)}">${ic('refresh-cw')}<span><strong>${e(w.repo)}</strong><small>${w.hours === 1 ? 'Hourly' : 'Daily'} · ${e(w.error || (!w.checked ? 'First scan pending' : (w.latest !== w.sha ? 'New revision ' : 'Up to date · ') + w.latest.slice(0, 8)))}${w.groups?.length ? ' · ' + e(w.groups.slice(0, 3).join(', ')) : ''}</small></span>${ic('chevron-right')}</button>`).join('') : ''}</div>`,
  )
  $('#research').onsubmit = (ev) => {
    ev.preventDefault()
    inspect(false)
  }
  $('#source').focus()
}
async function inspect(live) {
  query = $('#source').value.trim()
  focus = $('#focus').value.trim()
  if (!query) return $('#source').focus()
  const results = $('#results')
  results.innerHTML = '<div class="busy">Reading source index…</div>'
  const token = ++modalVersion
  try {
    const r = await api('inspect', { input: query, focus, live })
    if (token !== modalVersion) return
    scan = r
    results.innerHTML =
      (r.groups
        ? `<h3>${e(r.repo)}</h3><small>${r.total} source files · ${r.sha.slice(0, 8)} · ${r.truncated ? 'Partial tree · ' : ''}Suggested from file paths. Select a group to inspect its files.</small>
   <div class="picklist">${r.groups.map((g, i) => `<button class="choice" data-a="group" data-id="${i}">${ic(icons[g.category])}<span><strong>${e(g.title)}</strong><small>${g.count} files · ${e(g.files[0])}</small></span>${ic('chevron-right')}</button>`).join('')}</div>`
        : '') +
      (r.matches?.length
        ? `<h3>Available in Blueprint Bin</h3>${r.matches.map(choice).join('')}`
        : '') +
      (r.repos?.length
        ? `<h3>Public repositories</h3>${r.repos.map((x) => `<button class="choice" data-id="${e(x.name)}" data-a="remote">${github}<span><strong>${e(x.name)}</strong><small>${e(x.desc)}</small></span>${ic('chevron-right')}</button>`).join('')}`
        : '') +
      (r.warning ? `<div class="error">${e(r.warning)}</div>` : '') +
      (r.saved
        ? `<div class="spacer">${button('live', 'Scan current revision', 'refresh-cw')}</div>`
        : '')
    if (!results.innerHTML)
      results.textContent =
        'No matching public sources. Try fewer words or paste a GitHub link.'
    iconize()
  } catch (err) {
    results.innerHTML = '<div class="error">' + e(err.message) + '</div>'
  }
}
function group(i) {
  const g = scan.groups[i]
  panel(
    'Research subsystem',
    `<p>${e(scan.repo)} · ${scan.sha.slice(0, 8)}</p>
 <form id="generate"><label class="field" for="topic">Subsystem focus</label><input id="topic" class="box" maxlength="100" required value="${e(focus || g.title)}">
 <label class="field">Select up to five files · showing ${g.files.length} of ${g.count}</label>
 <div class="picklist" style="max-height:24vh">${g.files.map((p, j) => `<label class="choice"><input name="file" type="checkbox" value="${e(p)}" ${j < 3 ? 'checked' : ''}><span>${e(p)}</span></label>`).join('')}</div>
 <p class="fine spacer">Generate guide sends your focus and up to 64,000 characters per selected public file to the model configured for this device. Usage may count toward your plan. Source map only indexes declarations and dependencies locally.</p>
 <div id="progress"></div><div class="buttons spacer">${button('back', 'Back', 'arrow-left')}<button id="submit" type="submit">Source map only</button><button class="primary" id="guide" type="submit">Generate guide</button></div></form>`,
  )
  const form = $('#generate')
  form.onsubmit = async (ev) => {
    ev.preventDefault()
    const data = new FormData(form),
      selected = data.getAll('file'),
      ai = ev.submitter?.id === 'guide'
    const area = $('#progress'),
      submit = form.querySelectorAll('[type=submit]')
    if (selected.length > 5 || !selected.length) {
      area.innerHTML = '<div class="error">Select one to five files.</div>'
      return
    }
    area.innerHTML = `<div class="busy">${ai ? 'Reading the selected files and writing the guide…' : 'Mapping the selected files…'}</div>`
    submit.forEach((b) => (b.disabled = true))
    const token = modalVersion
    try {
      const made = await api('generate', {
        key: scan.key,
        index: Number(i),
        selected,
        ai,
        focus: $('#topic').value,
      })
      await load()
      filter = 'All'
      stack = ''
      term = ''
      order = 'Featured'
      if (modal.open && modalVersion === token) {
        modal.close()
        go(made.id)
      } else render()
      notify('Saved in your gallery')
    } catch (err) {
      area.innerHTML = '<div class="error">' + e(err.message) + '</div>'
    } finally {
      submit.forEach((b) => (b.disabled = false))
    }
  }
}
// The hosted MCP address, for an agent to connect to with nothing installed.
const endpoint = () => location.origin + site.api + '/mcp'
// A command in a box, with its copy button in the corner.
const command = (text, label = 'Copy') =>
  `<div class="cmd"><pre class="code">${e(text)}</pre><button type="button" data-a="copycmd" title="${label}" aria-label="${label}">${ic('copy')}</button></div>`
function cli() {
  const home = site.repo ? 'https://github.com/' + site.repo : ''
  const tools =
    'Your agent gets tools to browse goals, search techniques, read a guide, take a handoff prompt and compare implementations.'
  const cmd =
    'node cli.mjs search "river" --license MIT\nnode cli.mjs inspect shallow-river-flow\nnode cli.mjs prompt shallow-river-flow --target Rust\nnode cli.mjs pack open-world'
  const local = `<h3>As a local MCP server</h3><pre class="code">claude mcp add blueprintbin -- node /path/to/blueprintbin/mcp.mjs</pre>
 <h3>As a command line</h3>${command(cmd, 'Copy commands')}`
  panel(
    'Use it from your agent',
    social()
      ? `<p>Blueprint Bin is built for coding agents. Nothing to install. Each app keeps its own list, so connect every app you use. <a class="link inline" href="/docs/mcp">ChatGPT, Cursor, VS Code, every tool and tokens</a> are in the docs.</p>
 <h3>Claude app, with cards in the chat</h3><p class="fine">Open Settings, then Connectors, press Add custom connector and paste this address. Then switch it on from the + menu of a new chat. Techniques come back as cards you can act on.</p>${command(endpoint(), 'Copy address')}
 <h3>Claude Code</h3><p class="fine">Text answers in the terminal. This does not add it to the Claude app.</p>${command('claude mcp add --transport http blueprintbin ' + endpoint())}
 <h3>Codex</h3>${command('codex mcp add blueprintbin --url ' + endpoint())}
 <h3>Any other agent</h3><p class="fine">Add a remote MCP server (streamable HTTP) at this address. No sign-in is needed to read.</p>${command(endpoint(), 'Copy address')}
 <p class="fine">${tools} To let it vote and comment as you, ${account.user ? `<button type="button" class="link inline" data-a="profile">create a token</button> in your account.` : `<button type="button" class="link inline" data-a="signin">sign in</button> and create a token.`}</p>
 ${home ? `<h3>Offline, from a clone</h3><p class="fine">Clone <a class="link inline" target="_blank" rel="noreferrer" href="${home}">${e(site.repo)}</a> and run <code>npm ci</code>. Node.js 22 or later is required.</p>${local}` : ''}`
      : `<p>Blueprint Bin is built for coding agents. ${home ? `Clone <a class="link inline" target="_blank" rel="noreferrer" href="${home}">${e(site.repo)}</a>, run <code>npm ci</code>, then pick a way in.` : 'From the Blueprint Bin folder, pick a way in.'} Node.js 22 or later is required.</p>
 <p class="fine">${tools}</p>${local}
 ${
   site.hosted
     ? ''
     : `<h3>Scan a GitHub repository</h3><pre class="code">node cli.mjs research owner/repo --live\nnode cli.mjs research owner/repo --select 1 --ai</pre>
 <h3>Run the content pipeline on one repository</h3><pre class="code">node cli.mjs pipeline run owner/repo\nnode cli.mjs pipeline review</pre>
 <p class="fine">Model stages send selected public source excerpts to the configured model.</p>`
 }`,
  )
}
// Re-render whatever is on screen after data changed.
const refresh = () => route()
document.addEventListener('click', async (ev) => {
  // A crew card's box of text opens to show every line whole, and shuts.
  // Its links stay links, and selecting text does not shut it.
  const box = ev.target.closest('.nowbox')
  if (box && !ev.target.closest('a, summary') && !String(getSelection()))
    box.closest('.agent').classList.toggle('full')
  const b = ev.target.closest('[data-a]')
  if (!b) return
  ev.preventDefault()
  const { a, id, mode, spec: added } = b.dataset,
    s = item(id)
  try {
    switch (a) {
      case 'close':
        modal.close()
        break
      case 'cli':
        cli()
        break
      case 'docs':
        route()
        break
      case 'logarea':
        logArea = id
        logPage = 0
        changelogPage()
        break
      case 'crewtoggle':
        crewOpen = !crewOpen
        sessionStorage.setItem('pb-crew', crewOpen ? 'open' : '')
        crewShow()
        break
      case 'logdays':
        logPage = Math.max(0, logPage + Number(id))
        await changelogPage()
        scrollTo(0, 0)
        break
      case 'lognames': {
        // One long list turns its own pages where it stands.
        const box = b.closest('.batch'),
          items = [...box.querySelectorAll('.names li')],
          size = Number(box.dataset.size),
          at = Number(box.dataset.page || 0) + Number(id),
          [prev, next] = box.querySelectorAll('.pager button')
        box.dataset.page = at
        items.forEach((li, i) => (li.hidden = Math.floor(i / size) !== at))
        box.querySelector('.pager span').textContent =
          at * size +
          1 +
          '–' +
          Math.min(items.length, (at + 1) * size) +
          ' of ' +
          items.length
        prev.disabled = !at
        next.disabled = (at + 1) * size >= items.length
        break
      }
      case 'copycmd':
        await copy(
          b.closest('.cmd').querySelector('.code').textContent,
          undefined,
          b,
        )
        break
      case 'explore':
        go('explore')
        break
      case 'report': {
        const p = db.proposals.find((x) => x.id === id)
        panel(p.title, '<pre class="code report">' + e(p.body) + '</pre>')
        break
      }
      case 'accept':
        b.disabled = true
        await api('proposal', { id, action: 'accept' })
        await load()
        notify('Published to the catalog')
        go('review')
        break
      case 'signin':
        signin()
        break
      case 'profile':
        profile()
        break
      case 'signout':
        await remote('/auth/signout', {})
        await sync()
        await load()
        modal.close()
        who()
        refresh()
        break
      case 'token': {
        const { token } = await remote('/token', {})
        $('#minted').innerHTML =
          `<p class="fine">Shown once. Connect your agent with it now. Run <code>claude mcp remove blueprintbin</code> first if it is already connected.</p><h3>Claude Code</h3>` +
          command(
            `claude mcp add --transport http blueprintbin ${endpoint()} --header "Authorization: Bearer ${token}"`,
          ) +
          `<h3>Claude app and any other agent</h3><p class="fine">Send this header to ${e(endpoint())}. In the Claude app, add the connector again and put it under Request headers: name Authorization, value Bearer and the token.</p>` +
          command('Authorization: Bearer ' + token, 'Copy header')
        iconize()
        break
      }
      case 'vote': {
        if (!account.user) return signin({ a: 'vote', id })
        const y = scrollY
        tally = await remote('/vote', { id })
        await load()
        refresh()
        scrollTo(0, y)
        break
      }
      case 'hide':
        await remote('/comment/hide', { key: id })
        await talk($('#talk').dataset.id)
        break
      case 'removal':
        if (
          confirm(
            'Remove every guide that cites ' +
              id +
              ' and keep the repository out of Blueprint Bin?',
          )
        ) {
          await remote('/removal', { repo: id })
          notify('Removal requested. A maintainer will merge it shortly.')
        }
        break
      case 'unfold':
        b.closest('.cite').classList.remove('clip')
        b.remove()
        break
      case 'jump':
        document
          .getElementById(id)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        break
      case 'modes':
        modes(s, mode)
        break
      case 'job':
        localStorage.setItem('pb-mode', mode)
        $('#jobs').innerHTML = seg(id)
        break
      case 'mode':
      case 'copy':
        await handoff(
          s,
          mode || localStorage.getItem('pb-mode') || 'Research',
          b,
        )
        break
      case 'share':
        await copy(location.origin + '/' + id, 'Link copied', b)
        break
      case 'like': {
        // Shown at once. If saving fails, it is taken back.
        const flip = () => {
          db.likes = liked(id)
            ? db.likes.filter((x) => x !== id)
            : [...db.likes, id]
          touch(id)
        }
        flip()
        try {
          await api('like', { id })
        } catch (err) {
          flip()
          throw err
        }
        await load()
        touch(id)
        if (tab === 'saved' && !liked(id)) grid()
        notify(liked(id) ? 'Saved' : 'Removed from saved')
        break
      }
      case 'find':
        finder()
        break
      case 'clear':
        filter = 'All'
        stack = license = maker = ''
        keep()
        if (tab === 'creators') creatorsPage()
        else render()
        break
      case 'filter':
        filter = id
        keep()
        if (tab === 'creators') people()
        else {
          filters()
          grid()
        }
        break
      case 'download': {
        const result = await api('download', { id })
        const link = document.createElement('a')
        link.href = URL.createObjectURL(
          new Blob([result.markdown], { type: 'text/markdown' }),
        )
        link.download = id + '.md'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 5000)
        db.counts[id] = result.count
        touch(id)
        notify('Markdown exported')
        break
      }
      case 'add':
        addTo(tech(id) || techOf(s))
        break
      case 'newpack':
        editor(null, id)
        break
      case 'edit':
        editor(s)
        break
      case 'append':
        await api('pack', { ...s, ids: [...s.ids, added] })
        await load()
        if ($('#grid')) grid()
        modal.close()
        notify('Added to ' + s.title)
        break
      case 'research':
        await load()
        research()
        break
      case 'query':
        research(term)
        inspect(false)
        break
      case 'gap':
        research(id)
        inspect(false)
        break
      case 'live':
        inspect(true)
        break
      case 'example':
      case 'remote':
        $('#source').value = id
        inspect(a === 'remote')
        break
      case 'rescan':
        research(s.repo, s.title)
        inspect(true)
        break
      case 'group':
        group(id)
        break
      case 'back':
        research(query, focus)
        inspect(true)
        break
      case 'remove':
        if (confirm('Remove ' + s.title + ' from your local library?')) {
          await api('remove', { id })
          await load()
          go(s.ids ? 'packs' : 'explore')
        }
        break
    }
  } catch (err) {
    notify(err.message)
  }
})
document.addEventListener('change', async (ev) => {
  const { id, value, dataset } = ev.target
  if (id === 'sort') {
    order = value
    keep()
    render()
  }
  if (id === 'license') {
    license = value
    keep()
    render()
  }
  if (ev.target.classList.contains('turn') && value) {
    await api('proposal', { id: dataset.id, action: 'reject', reason: value })
    await load()
    notify('Turned away. The pipeline will remember why.')
    go('review')
  }
  if (id === 'stack') {
    stack = value
    keep()
    if (tab === 'creators') creatorsPage()
    else render()
  }
  if (id === 'maker') {
    maker = value
    keep()
    render()
  }
  if (id === 'watch') {
    const y = scrollY
    await api('watch', { id: dataset.id, hours: Number(value) })
    await load()
    refresh()
    scrollTo(0, y)
    notify(value === '0' ? 'Stopped watching' : 'Watching repository')
  }
})
modal.addEventListener('click', (ev) => {
  if (ev.target === modal) {
    let r = modal.getBoundingClientRect()
    if (
      ev.clientX < r.left ||
      ev.clientX > r.right ||
      ev.clientY < r.top ||
      ev.clientY > r.bottom
    )
      modal.close()
  }
})
// Every page has a plain address, such as /crew or /docs/mcp. A link to one
// swaps the page in place, and Back and Forward walk the same pages.
window.onpopstate = () => {
  // The address already changed, and the old page is still on screen.
  leave()
  at = history.state?.k || 'first'
  return travel(places[at] || 0)
}
window.onhashchange = () => legacy() && route()
document.addEventListener('click', (ev) => {
  if (
    ev.defaultPrevented ||
    ev.button ||
    ev.metaKey ||
    ev.ctrlKey ||
    ev.shiftKey ||
    ev.altKey
  )
    return
  const a = ev.target.closest?.('a[href^="/"]')
  // Files and the API are real requests, and so is anything for a new tab.
  if (!a || a.target || /^\/api\/|\.\w+$/.test(a.getAttribute('href'))) return
  ev.preventDefault()
  go(a.getAttribute('href'), a.closest('.rank'))
})
document.addEventListener('keydown', (ev) => {
  const typing = ev.target.closest?.('input, textarea, select')
  if (ev.key.toLowerCase() === 'k' && (ev.metaKey || ev.ctrlKey)) {
    ev.preventDefault()
    if (!$('#find') || !modal.open) finder()
  }
  // The page's own search box when it has one, the search panel elsewhere.
  if (!modal.open && ev.key === '/' && !typing) {
    ev.preventDefault()
    if ($('#search')) {
      $('#search').focus()
      $('#search').scrollIntoView({ block: 'nearest' })
    } else finder()
  }
  if (ev.key === 'Enter' && ev.target.id === 'search' && term) {
    // Straight to the best match. With none, the local app offers research.
    const first = $('#grid .card h3 a')
    if (first) first.click()
    else if (!site.hosted) {
      research(term)
      inspect(false)
    }
  }
})
// The published site cannot run local research. Its button suggests a repo.
if (site.hosted) {
  const b = $('header [data-a=research]')
  if (site.repo)
    b.outerHTML = `<a class="btn" id="suggest" target="_blank" rel="noreferrer" aria-label="Suggest a repo" href="${issue('1-suggest-repo.yml')}">${ic('plus')}<span class="lbl">Suggest a repo</span></a>`
  else b.remove()
  const agents = $('header [data-a=cli]')
  agents.querySelector('.lbl').textContent = 'Agents'
  agents.setAttribute('aria-label', 'Agents')
}
// The crew is only there to see where the jobs run: on the published site.
if (crewOn && social()) {
  $('#crew-link').hidden = false
  crewPoll()
}
// Blueprint Bin is open source: the header and the foot of every page link
// to its repository.
if (site.repo) {
  const home = 'https://github.com/' + e(site.repo)
  $('header .right').insertAdjacentHTML(
    'afterbegin',
    `<a id="source" target="_blank" rel="noreferrer" href="${home}" title="Source on GitHub" aria-label="Source on GitHub">${github}</a>`,
  )
  const foot = $('#foot')
  foot.innerHTML = `<div class="wrap"><p>Blueprint Bin is open source.</p><div class="links"><a target="_blank" rel="noreferrer" href="${home}">${github}${e(site.repo)}</a>${site.hosted ? `<a target="_blank" rel="noreferrer" href="${issue('1-suggest-repo.yml')}">Suggest a repo</a>` : ''}<a href="/creators">Creators</a><a href="/docs">Docs</a><a href="/changelog">Changelog</a></div></div>`
  foot.hidden = false
}
// Warm a guide while the pointer is on its way to the click.
for (const kind of ['pointerover', 'touchstart', 'focusin'])
  document.addEventListener(
    kind,
    (ev) => {
      const a = ev.target.closest?.('a[href^="/"]')
      const id = a && decodeURIComponent(a.getAttribute('href').slice(1))
      if (id && site.hosted && db && item(id) && !item(id).ids)
        ensure(id).catch(() => {})
    },
    { passive: true },
  )
try {
  legacy()
  measure()
  document.fonts.ready.then(measure)
  // Paint from the catalog at once. Who is signed in, and everyone's votes
  // and likes, arrive a moment later and are folded in.
  await load()
  // A reload keeps its place. Following a link here starts at the top.
  if (performance.getEntriesByType('navigation')[0]?.type !== 'navigate')
    landing = places[at] || 0
  await route()
  if (social()) {
    const before = JSON.stringify([tally, hearts, totals])
    await sync().catch(() => {})
    await load()
    who()
    if (location.hash === '#signin-failed') await resume(true)
    else {
      if (account.user || JSON.stringify([tally, hearts, totals]) !== before) {
        // The gallery takes the new numbers in place, so that a search being
        // typed keeps its cursor. Goals show none of them.
        if ($('#grid')) {
          if (tab !== 'explore' || term.trim()) grid()
        } else {
          const y = scrollY
          await route()
          scrollTo(0, y)
        }
      }
      await resume(false)
    }
  }
} catch (err) {
  main.textContent = 'Could not open Blueprint Bin. ' + err.message
}
