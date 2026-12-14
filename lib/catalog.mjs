import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { slug } from './format.mjs'
export {
  slug,
  implId,
  resolveItem,
  primaries,
  search,
  src,
  markdown,
  prompt,
  permissive,
  licensed,
  stored,
  NO_COPY,
} from './format.mjs'
export const root = fileURLToPath(new URL('../', import.meta.url))
export const content = path.resolve(
  process.env.BLUEPRINTBIN_CONTENT || path.join(root, 'content'),
)
export const dir = path.resolve(
  process.env.BLUEPRINTBIN_DATA || path.join(root, '.local'),
)
export const file = path.join(dir, 'library.json')
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const list = (p) => (fs.existsSync(p) ? fs.readdirSync(p).sort() : [])
// Implementation id → its picture on disk, filled as content is read.
const pictures = new Map()
export const picture = (id) => pictures.get(id)
const labels = {
  curated: 'Engineering guide',
  pipeline: 'Verified draft',
  community: 'Community guide',
}
// content/techniques/<id>/technique.json + implementations/*.json, content/packs/*.json
// content/goals.json                                  goals and their techniques
// content/techniques/<id>/technique.json              one technique
// content/techniques/<id>/implementations/<name>.json one guide, <name>.jpg its picture
// content/packs/<id>.json
export function readContent(base = content) {
  const techniques = [],
    guides = new Map()
  const goals = fs.existsSync(path.join(base, 'goals.json'))
    ? read(path.join(base, 'goals.json'))
    : []
  const goalOf = new Map(
    goals.flatMap((g) => g.techniques.map((t) => [t.id, g.id])),
  )
  // The day the daily check last compared each repository with its guides.
  const seen = fs.existsSync(path.join(base, 'upstream.json'))
    ? read(path.join(base, 'upstream.json')).repos || {}
    : {}
  for (const id of list(path.join(base, 'techniques'))) {
    const home = path.join(base, 'techniques', id)
    if (!fs.existsSync(path.join(home, 'technique.json'))) continue
    const t = {
      ...read(path.join(home, 'technique.json')),
    }
    t.goal ||= goalOf.get(t.id) || ''
    const names = list(path.join(home, 'implementations')).filter((f) =>
      f.endsWith('.json'),
    )
    if (!names.length) continue
    const impls = names.map((f) => {
      const i = read(path.join(home, 'implementations', f))
      const stem = path.join(home, 'implementations', f.slice(0, -5))
      const thumb =
        ['jpg', 'png', 'webp'].find((x) => fs.existsSync(stem + '.' + x)) ||
        null
      if (thumb) pictures.set(i.id, stem + '.' + thumb)
      return {
        ...i,
        title: t.title,
        category: t.category,
        goal: t.goal,
        thumb,
        checked:
          [seen[String(i.repo).toLowerCase()]?.checked, i.verified_at]
            .filter(Boolean)
            .sort()
            .pop() || null,
        summary: i.summary || t.summary,
        status: i.status || labels[i.origin] || 'Engineering guide',
      }
    })
    techniques.push({ ...t, implementations: impls.map((i) => i.id) })
    guides.set(t.id, impls)
  }
  const featured = fs.existsSync(path.join(base, 'featured.json'))
    ? read(path.join(base, 'featured.json'))
    : []
  const rank = (id) => (featured.indexOf(id) + 1 || featured.length + 1) - 1
  techniques.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))
  const specs = techniques.flatMap((t) => guides.get(t.id))
  const packs = list(path.join(base, 'packs'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => read(path.join(base, 'packs', f)))
  const optout = fs.existsSync(path.join(base, 'optout.json'))
    ? read(path.join(base, 'optout.json'))
    : []
  return { goals, techniques, specs, packs, featured, optout }
}
// Open pipeline proposals as previews: the entry a proposal would publish,
// shaped like a published one and marked preview.
export function previews() {
  const home = path.join(dir, 'pipeline', 'prop')
  const out = []
  for (const f of list(home).filter((f) => f.endsWith('.json'))) {
    const p = read(path.join(home, f))
    if (p.state !== 'open') continue
    const file = (end) => p.files.find((x) => x.path.endsWith(end) && x.text)
    const impl = p.files.find(
      (x) => x.text && x.path.includes('/implementations/'),
    )
    out.push({
      id: p.id,
      kind: p.kind,
      title: p.title,
      repo: p.repo,
      score: p.score,
      body: p.body,
      created: p.created,
      pr: p.pr || null,
      changes: p.files.map((x) => (x.delete ? 'delete ' : '') + x.path),
      implementation: impl ? JSON.parse(impl.text) : null,
      technique: file('/technique.json')
        ? JSON.parse(file('/technique.json').text)
        : null,
    })
  }
  return out.sort((a, b) => String(b.created).localeCompare(String(a.created)))
}
// A search that finds nothing tells the pipeline what people want next.
export function miss(term) {
  const text = String(term || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  const key = slug(text)
  if (key.length < 3) return
  const file = path.join(dir, 'pipeline', 'demand', key + '.json')
  const row = fs.existsSync(file) ? read(file) : { term: text, count: 0 }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(
    file,
    JSON.stringify({
      ...row,
      count: row.count + 1,
      at: new Date().toISOString(),
    }),
  )
}
// Where this copy of Blueprint Bin lives, for the links the interface draws:
//   repo  owner/name of its repository, for issue forms and "edit this page"
//   site  the published site's address, for the docs' connect lines
// A fork names its own with BLUEPRINTBIN_REPO and BLUEPRINTBIN_SITE. Otherwise they
// come from pipeline.config.json, then from package.json.
export function siteConfig(hosted = false, api = '') {
  const file = path.join(root, 'pipeline.config.json')
  const cfg = fs.existsSync(file) ? read(file) : {}
  const pkg = read(path.join(root, 'package.json'))
  return {
    hosted,
    repo:
      process.env.BLUEPRINTBIN_REPO ||
      cfg.repo ||
      String(pkg.repository || '').replace(/^github:/, ''),
    site: (process.env.BLUEPRINTBIN_SITE || pkg.homepage || '').replace(
      /\/$/,
      '',
    ),
    api,
  }
}
// Everything the pipeline and the static site need, as one JSON document.
export function catalogFile() {
  const c = readContent()
  const style = path.join(content, 'thumbnail-style.txt')
  return {
    ...c,
    style: fs.existsSync(style) ? fs.readFileSync(style, 'utf8').trim() : '',
  }
}
let seed,
  loaded = 0
export function invalidate() {
  loaded = 0
}
// withPreviews: also carry open pipeline proposals, for the review screen.
export function library(withPreviews = false) {
  if (Date.now() - loaded > 2000) {
    seed = readContent()
    loaded = Date.now()
  }
  const user = fs.existsSync(file) ? read(file) : {}
  const likes = user.likes || []
  const mine = (user.specs || []).map((s) => ({ ...s, technique: s.id }))
  const order = (ids) =>
    [...ids].sort(
      (a, b) => Number(likes.includes(b)) - Number(likes.includes(a)),
    )
  // Proposed entries ride along, marked preview, so they can be read in
  // place before anyone accepts them.
  const proposals = withPreviews ? previews() : []
  const pending = [],
    drafts = []
  const known = new Map(seed.techniques.map((t) => [t.id, t]))
  for (const p of proposals) {
    const i = p.implementation
    if (!i || ['re-pin', 'flag'].includes(p.kind)) continue
    const t = p.technique || known.get(i.technique)
    if (!t) continue
    pending.push({
      ...i,
      // A redraft would replace the published guide: keep both readable.
      id: seed.specs.some((s) => s.id === i.id) ? i.id + '--proposed' : i.id,
      title: t.title,
      category: t.category,
      goal: t.goal || '',
      thumb: null,
      summary: i.summary || t.summary,
      status: 'Proposed',
      preview: p.id,
    })
    if (p.technique)
      drafts.push({
        ...p.technique,
        preview: p.id,
        implementations: [i.id],
      })
  }
  return {
    proposals: proposals.map(({ implementation, technique, ...p }) => p),
    techniques: [
      ...drafts,
      ...mine.map((s) => ({
        id: s.id,
        title: s.title,
        category: s.category,
        summary: s.summary,
        local: true,
        implementations: [s.id],
      })),
      ...seed.techniques.map((t) => ({
        ...t,
        implementations: [
          ...order(t.implementations),
          ...pending
            .filter(
              (s) => s.technique === t.id && !drafts.some((d) => d.id === t.id),
            )
            .map((s) => s.id),
        ],
      })),
    ],
    specs: [...pending, ...mine, ...seed.specs],
    // A saved pack can outlive a technique that was later removed.
    packs: [...(user.packs || []), ...seed.packs].map((p) => ({
      ...p,
      ids: p.ids.filter(
        (id) =>
          known.has(id) ||
          seed.specs.some((s) => s.id === id) ||
          mine.some((s) => s.id === id),
      ),
    })),
    goals: seed.goals,
    likes,
    counts: user.counts || {},
    watches: user.watches || [],
  }
}
export function save(db) {
  fs.mkdirSync(dir, { recursive: true })
  const temp = file + '.' + randomUUID()
  fs.writeFileSync(
    temp,
    JSON.stringify(
      {
        specs: db.specs.filter((s) => s.local).map(({ technique, ...s }) => s),
        packs: db.packs.filter((s) => s.local),
        likes: db.likes,
        counts: db.counts,
        watches: db.watches,
      },
      null,
      2,
    ),
  )
  fs.renameSync(temp, file)
}
