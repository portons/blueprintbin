// What a machine can check about the content folder, so the person reviewing
// a pull request only has to judge what a machine cannot: whether the guide is
// right, deep enough, and about something people noticed.
//
//   check({ base, only, live, fix, gh, fetch })
//     base   the content folder to read. In a pull request check this is the
//            contributor's folder, read as data and never run
//     only   repository-relative paths that changed. Empty means everything
//     live   also compare each selected guide with its repository on GitHub
//     fix    write what can be derived: id, files, blobs, license, verified_at
//
// Returns { items, problems, selected } and is rendered by text() or markdown().
import fs from 'node:fs'
import path from 'node:path'
import { schema, validateGuide, validateText } from './guide.mjs'
import { implName, slug } from './format.mjs'
import { overlap } from '../pipeline/verify.mjs'
import { weigh, hnProof } from '../pipeline/traction.mjs'
import { defaults } from '../pipeline/config.mjs'
export const MARK = '<!-- blueprintbin-review -->'
// A validator's message, without the advice meant for a model.
const plain = (e) =>
  e.message
    .replace(/^Guide incomplete\. /, '')
    .replace(/ Select more relevant.*$/, '')
    .replace(
      /^Missing detail in (\w+)\.$/,
      'The `$1` section is missing or too thin to build from.',
    )
    .replace(
      /^Repeated material in (\w+)\.$/,
      'The `$1` section repeats another section word for word.',
    )
    .replace(
      /^Insufficient implementation detail\.$/,
      'The guide as a whole is too short to build from.',
    )
const limits = { json: 256 * 1024, picture: 2 * 1024 * 1024 }
const pictures = ['jpg', 'png', 'webp']
const origins = ['curated', 'community', 'pipeline']
const hex = /^[0-9a-f]{40}$/
const repoName = /^[A-Za-z0-9][A-Za-z0-9-]*\/[\w.-]+$/
// Fields an implementation file may hold, beyond the guide's own sections.
const own = [
  'id',
  'technique',
  'variant',
  'repo',
  'sha',
  'tech',
  'license',
  'origin',
  'verified_at',
  'files',
  'blobs',
  'brief',
  'differs',
  'excerpted',
  'upstream',
  'verify',
  'status',
  'created',
]
const allowed = new Set([...own, ...schema.required])
const words = (s) =>
  String(s || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
const links = (evidence) =>
  evidence.map((r) => r.path + '#L' + r.start + '-L' + r.end)
// Every entry under the folder, refusing anything that is not a plain file or
// a folder. A link could point the check at a file outside the folder.
function walk(base, problems) {
  const out = []
  const visit = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name)
      const rel = path.relative(base, full).split(path.sep).join('/')
      const stat = fs.lstatSync(full)
      if (stat.isDirectory()) visit(full)
      else if (!stat.isFile())
        problems.push(rel + ' is a link or a special file. Only plain files.')
      else out.push({ rel, full, size: stat.size })
    }
  }
  if (fs.existsSync(base)) visit(base)
  return out
}
export async function check({
  base,
  only = [],
  live = false,
  fix = false,
  gh = null,
  fetch = globalThis.fetch,
  today = new Date().toISOString().slice(0, 10),
  thresholds = defaults.thresholds,
  traction = defaults.traction,
} = {}) {
  const problems = []
  const files = walk(base, problems)
  const data = new Map()
  // Read every JSON file once. A file that does not parse is one problem, and
  // nothing that depends on it is checked.
  for (const f of files) {
    const ext = f.rel.split('.').pop().toLowerCase()
    if (ext === 'json') {
      if (f.size > limits.json) {
        problems.push(f.rel + ' is larger than 256 KB.')
        continue
      }
      try {
        data.set(f.rel, JSON.parse(fs.readFileSync(f.full, 'utf8')))
      } catch (e) {
        problems.push(f.rel + ' is not valid JSON: ' + e.message)
      }
    } else if (pictures.includes(ext)) {
      if (f.size > limits.picture)
        problems.push(f.rel + ' is larger than 2 MB. Resize the picture.')
    } else if (ext !== 'txt')
      problems.push(f.rel + ' is not a kind of file the catalog holds.')
  }
  const present = new Set(files.map((f) => f.rel))
  // Goals: the taxonomy every technique hangs from.
  const goals = Array.isArray(data.get('goals.json'))
    ? data.get('goals.json')
    : []
  if (!goals.length) problems.push('goals.json is missing or empty.')
  const goalOf = new Map()
  const goalIds = new Set()
  for (const g of goals) {
    if (!g?.id || slug(g.id) !== g.id || goalIds.has(g.id))
      problems.push('goals.json: goal id "' + g?.id + '" is not a unique slug.')
    goalIds.add(g?.id)
    if (!/^I want to \S/.test(g?.title || ''))
      problems.push('goals.json: "' + g?.id + '" must read "I want to…".')
    for (const t of Array.isArray(g?.techniques) ? g.techniques : []) {
      if (!t?.id || slug(t.id) !== t.id || !t.title || !t.category)
        problems.push(
          'goals.json: a technique under "' +
            g.id +
            '" needs an id, a title and a category.',
        )
      else if (goalOf.has(t.id))
        problems.push('goals.json lists "' + t.id + '" under two goals.')
      else goalOf.set(t.id, g)
    }
  }
  const optout = (
    Array.isArray(data.get('optout.json')) ? data.get('optout.json') : []
  ).map((o) => String(o?.repo || o).toLowerCase())
  // Techniques and their implementations.
  const items = []
  const ids = new Set()
  const techniques = new Set()
  const dirs = new Set(
    files
      .map((f) => f.rel.match(/^techniques\/([^/]+)\//)?.[1])
      .filter(Boolean),
  )
  for (const dir of [...dirs].sort()) {
    const home = 'techniques/' + dir + '/'
    const tfile = home + 'technique.json'
    const t = data.get(tfile)
    if (!present.has(tfile)) {
      problems.push(home + ' has no technique.json.')
      continue
    }
    if (!t) continue
    techniques.add(dir)
    const terr = []
    if (t.id !== dir) terr.push('its id must be the folder name "' + dir + '"')
    if (slug(dir) !== dir) terr.push('the folder name must be a slug')
    if (!t.title || !t.category) terr.push('it needs a title and a category')
    if (words(t.summary) < 4) terr.push('it needs a one-sentence summary')
    const g = goalOf.get(dir)
    if (!g) terr.push('goals.json does not list it under a goal')
    else if (t.goal !== g.id)
      terr.push(
        'its goal is "' +
          t.goal +
          '" but goals.json lists it under "' +
          g.id +
          '"',
      )
    for (const e of terr) problems.push(tfile + ': ' + e + '.')
    for (const f of files.filter(
      (f) =>
        f.rel.startsWith(home + 'implementations/') && f.rel.endsWith('.json'),
    )) {
      const s = data.get(f.rel)
      if (!s) continue
      const stem = f.rel.slice((home + 'implementations/').length, -5)
      const item = {
        path: f.rel,
        full: f.full,
        id: dir + '--' + stem,
        technique: dir,
        title: t.title || dir,
        variant: typeof s.variant === 'string' ? s.variant : '',
        goal: g?.title || '',
        repo: typeof s.repo === 'string' ? s.repo : '',
        sha: typeof s.sha === 'string' ? s.sha : '',
        license: s.license ?? null,
        tech: typeof s.tech === 'string' ? s.tech : '',
        origin: s.origin,
        siblings: 0,
        picture:
          pictures
            .map((x) => home + 'implementations/' + stem + '.' + x)
            .find((p) => present.has(p)) || '',
        problems: [],
        notes: [],
        facts: {},
        spec: s,
        // The guide as the site shows it: the technique supplies its title,
        // and its summary when the implementation has none of its own.
        guide: { ...s, title: t.title, summary: s.summary || t.summary },
      }
      items.push(item)
      const bad = (m) => item.problems.push(m)
      if (!repoName.test(item.repo)) bad('`repo` must be owner/name.')
      else {
        const names = [implName(item.repo), implName(item.repo, item.variant)]
        if (!names.includes(stem))
          bad(
            'The file must be named ' +
              names[0] +
              '.json' +
              (names[1] !== names[0]
                ? ', or ' +
                  names[1] +
                  '.json for a second approach from the same repository.'
                : '.'),
          )
        if (optout.includes(item.repo.toLowerCase()))
          bad('The owner of ' + item.repo + ' asked for it to stay out.')
      }
      if (s.technique !== dir) bad('`technique` must be "' + dir + '".')
      if (s.id !== item.id && !fix) bad('`id` must be "' + item.id + '".')
      if (ids.has(item.id)) bad('Another file has the same id.')
      ids.add(item.id)
      const n = words(item.variant)
      // A variant is optional: without one the guide goes by its technique's
      // title. Two guides under one technique must not share a name, though.
      if (n > 6 && !/\bTODO\b/.test(item.variant))
        bad('`variant` names this approach in two to five words.')
      if (!hex.test(item.sha))
        bad('`sha` must be the full 40-character revision.')
      if (!item.tech) bad('`tech` names the stack, such as "Rust / wgpu".')
      if (!(s.license === null || (typeof s.license === 'string' && s.license)))
        bad('`license` is the SPDX id GitHub reports, or null.')
      if (!origins.includes(s.origin))
        bad('`origin` is one of ' + origins.join(', ') + '.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.verified_at || '') && !fix)
        bad('`verified_at` is the day you checked it, as YYYY-MM-DD.')
      // The site joins this list into one line, so it has to be a list.
      if (
        s.excerpted !== undefined &&
        !(
          Array.isArray(s.excerpted) &&
          s.excerpted.every((p) => p && typeof p === 'string')
        )
      )
        bad('`excerpted` lists the files that were read only in part.')
      for (const k of Object.keys(s))
        if (!allowed.has(k)) item.notes.push('Unknown field `' + k + '`.')
      // Sections a scaffold left for the writer.
      const unwritten = [...schema.required, 'variant', 'tech'].filter((k) =>
        /\bTODO\b/.test(JSON.stringify(s[k] ?? '')),
      )
      if (unwritten.length) bad('Still to write: ' + unwritten.join(', ') + '.')
      // The prose.
      else
        try {
          validateText(item.guide)
        } catch (e) {
          bad(plain(e))
        }
      item.facts.words = [
        ...schema.required.filter((k) => typeof s[k] === 'string'),
      ].reduce((sum, k) => sum + words(s[k]), 0)
      item.facts.steps = Array.isArray(s.steps) ? s.steps.length : 0
      if (Array.isArray(s.steps)) item.facts.words += words(s.steps.join(' '))
      // The citations, as far as they can be judged without the repository.
      const ev = Array.isArray(s.evidence) ? s.evidence : []
      const shaped = ev.every(
        (r) =>
          r &&
          typeof r.path === 'string' &&
          r.path &&
          !r.path.startsWith('/') &&
          !r.path.split('/').includes('..') &&
          Number.isSafeInteger(r.start) &&
          Number.isSafeInteger(r.end) &&
          r.start >= 1 &&
          r.end >= r.start &&
          r.end - r.start < 60 &&
          typeof r.symbol === 'string' &&
          /[a-z_]\w+/i.test(r.symbol),
      )
      item.shaped =
        shaped && new Set(links(ev)).size === ev.length && ev.length >= 2
      if (unwritten.includes('evidence')) item.shaped = false
      else if (!item.shaped)
        bad(
          'Cite at least two different line ranges. Each is 1 to 60 lines in one file, with a `symbol` that appears in those lines.',
        )
      else {
        if (JSON.stringify(s.files) !== JSON.stringify(links(ev)) && !fix)
          bad(
            '`files` must list the cited ranges in order. `check --fix` writes it.',
          )
        const missing = [...new Set(ev.map((r) => r.path))].filter(
          (p) => !hex.test(s.blobs?.[p] || ''),
        )
        if (missing.length && !fix)
          bad(
            '`blobs` needs the blob id of ' +
              missing.join(', ') +
              ' at the pinned revision. `check --live --fix` writes it.',
          )
      }
      item.facts.citations = { total: ev.length, found: null }
    }
    if (!items.some((i) => i.technique === dir))
      problems.push(home + ' has no implementation yet.')
  }
  for (const i of items) {
    const kin = items.filter((x) => x.technique === i.technique)
    i.siblings = kin.length - 1
    const name = (x) => (x.variant || x.title).toLowerCase()
    if (kin.some((x) => x !== i && name(x) === name(i)))
      i.problems.push(
        'Another guide under this technique has the same name. Give this one a `variant`: two to five words that tell its approach apart.',
      )
  }
  // Packs and the front page only point at what exists.
  for (const [rel, p] of data)
    if (rel.startsWith('packs/')) {
      if (!p?.id || rel !== 'packs/' + p.id + '.json' || !p.title)
        problems.push(
          rel + ' needs an id that matches its file name, and a title.',
        )
      for (const id of Array.isArray(p?.ids) ? p.ids : [])
        if (!ids.has(id) && !techniques.has(id))
          problems.push(rel + ' lists "' + id + '", which does not exist.')
    }
  for (const id of Array.isArray(data.get('featured.json'))
    ? data.get('featured.json')
    : [])
    if (!techniques.has(id))
      problems.push('featured.json lists "' + id + '", which has no guide.')
  // Which guides this run is about: the ones whose own files changed, or
  // whose technique did.
  const changed = only.map((p) => p.replace(/^content\//, ''))
  const picked = (i) =>
    !changed.length ||
    changed.some(
      (p) =>
        p === i.path ||
        p === 'techniques/' + i.technique + '/technique.json' ||
        (p.startsWith(i.path.slice(0, -5) + '.') && p !== i.path),
    )
  const selected = items.filter(picked)
  if (live)
    for (const item of selected) {
      if (!repoName.test(item.repo) || !hex.test(item.sha) || !item.shaped)
        continue
      try {
        await upstream(item, { gh, fetch, fix, thresholds, traction })
      } catch (e) {
        item.problems.push(
          e.status === 429
            ? e.message
            : 'Could not read ' + item.repo + ' on GitHub: ' + e.message,
        )
      }
    }
  if (fix)
    for (const item of selected) {
      const s = item.spec
      const before = JSON.stringify(s)
      if (item.shaped) s.files = links(s.evidence)
      if (item.blobs) s.blobs = item.blobs
      if (item.reported !== undefined) s.license = item.reported
      if (live && !item.problems.length) s.verified_at = today
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(s.verified_at || ''))
        s.verified_at = today
      // The id leads the file, as it does in every other one.
      const { id: _, ...rest } = s
      const next = { id: item.id, ...rest }
      if (JSON.stringify(next) !== before) {
        fs.writeFileSync(item.full, JSON.stringify(next, null, 2) + '\n')
        item.notes.push('Wrote the derived fields to the file.')
      }
    }
  return { items, selected, problems, live, narrowed: changed.length > 0 }
}
// Compare one guide with its repository at the pinned revision.
async function upstream(item, { gh, fetch, fix, thresholds, traction }) {
  const s = item.spec
  const bad = (m) => item.problems.push(m)
  let meta
  try {
    meta = await gh.repo(item.repo)
  } catch (e) {
    if (e.status !== 404) throw e
    return bad(item.repo + ' is not a public repository on GitHub.')
  }
  if (meta.private) return bad(item.repo + ' is private.')
  if ((meta.topics || []).includes('blueprintbin-optout'))
    bad(
      'The owner of ' +
        item.repo +
        ' opted out with the blueprintbin-optout topic.',
    )
  if (meta.full_name !== item.repo)
    item.notes.push('GitHub now calls this repository ' + meta.full_name + '.')
  if (meta.archived) item.notes.push('The repository is archived.')
  if (meta.fork) item.notes.push('The repository is a fork.')
  const reported =
    meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
      ? meta.license.spdx_id
      : null
  item.reported = reported
  if (reported !== (s.license ?? null) && !fix)
    bad(
      '`license` says ' +
        JSON.stringify(s.license ?? null) +
        ' but GitHub reports ' +
        JSON.stringify(reported) +
        '.',
    )
  item.facts.stars = meta.stargazers_count
  // Proof that people noticed it: stars, or a Hacker News story. Anything else
  // is a link in the pull request for the reviewer to open.
  const proof = weigh({ traction }, { evidence: [] }, meta)
  if (!proof.ok) {
    // A search that failed is not a search that found nothing.
    const hn = await hnProof(fetch, meta.full_name).catch((e) => {
      item.facts.unsearched = plain(e)
      return null
    })
    if (hn) {
      const again = weigh({ traction }, { evidence: [hn] }, meta)
      if (again.ok) proof.proofs = again.proofs
    }
  }
  item.facts.noticed = proof.proofs
  // The cited files at the pinned revision.
  let tree
  try {
    tree = await gh.tree(item.repo, item.sha)
  } catch (e) {
    if (e.status !== 404 && e.status !== 422 && e.status !== 409) throw e
    return bad(
      'Revision ' + item.sha.slice(0, 7) + ' is not in ' + item.repo + '.',
    )
  }
  const blobs = {}
  const sources = []
  for (const p of [...new Set(s.evidence.map((r) => r.path))]) {
    const hit = tree.files.find((f) => f.path === p)
    if (!hit) {
      bad(p + ' does not exist at revision ' + item.sha.slice(0, 7) + '.')
      continue
    }
    blobs[p] = hit.sha
    if (hex.test(s.blobs?.[p] || '') && s.blobs[p] !== hit.sha && !fix)
      bad(
        '`blobs` has the wrong id for ' +
          p +
          '. `check --live --fix` writes it.',
      )
    const text = await gh.raw(item.repo, item.sha, p)
    sources.push({
      path: p,
      text,
      rows: text.split(/\r?\n/).map((line, i) => [i + 1, line]),
    })
  }
  item.blobs = blobs
  // Each range exists, and its symbol is in it.
  let found = 0
  for (const r of s.evidence) {
    const file = sources.find((f) => f.path === r.path)
    const rows = file?.rows.filter(([n]) => n >= r.start && n <= r.end) || []
    if (rows.length !== r.end - r.start + 1)
      bad(
        r.path +
          ' has no lines ' +
          r.start +
          '–' +
          r.end +
          ' at this revision.',
      )
    else if (!rows.some(([, line]) => line.includes(r.symbol)))
      bad(
        '`' +
          String(r.symbol).slice(0, 60).replace(/`/g, '') +
          '` is not in ' +
          r.path +
          ' lines ' +
          r.start +
          '–' +
          r.end +
          '.',
      )
    else found++
  }
  item.facts.citations = { total: s.evidence.length, found }
  if (found === s.evidence.length && !item.problems.length)
    try {
      validateGuide(item.guide, sources)
    } catch (e) {
      bad(plain(e))
    }
  // The guide is in the writer's own words.
  const shared = overlap(item.guide, sources)
  item.facts.shared = shared.run
  if (shared.run > thresholds.overlap)
    bad(
      shared.run +
        ' tokens in a row in `' +
        shared.field +
        '` match the cited code. Describe the mechanism in your own words.',
    )
}
// --- What the reviewer reads ------------------------------------------------
const clean = (s, max = 160) =>
  String(s ?? '')
    .replace(/[\r\n`|<>[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
// One guide as a list of plain facts. Shared by the terminal and the comment.
function facts(i, live) {
  const f = i.facts
  const out = []
  out.push(
    (i.siblings
      ? 'Another implementation of a technique that has ' +
        count(i.siblings, 'other')
      : 'The only implementation of this technique') +
      (i.goal ? ', under "' + clean(i.goal) + '"' : ''),
  )
  out.push(
    clean(i.repo) +
      ' at ' +
      clean(i.sha).slice(0, 7) +
      ' · ' +
      (i.license ? clean(i.license, 30) : 'license unclear') +
      ' · ' +
      clean(i.tech, 60) +
      (f.stars != null ? ' · ' + count(f.stars, 'star') : ''),
  )
  if (live && f.noticed)
    out.push(
      f.noticed.length
        ? 'Noticed: ' + f.noticed.map((p) => clean(p.text)).join(', ')
        : f.unsearched
          ? 'Noticed: not checked. It has ' +
            count(f.stars ?? 0, 'star') +
            ' and the Hacker News search failed (' +
            clean(f.unsearched, 80) +
            '), so open the link the contributor gave'
          : 'Noticed: nothing automatic. It has ' +
            count(f.stars ?? 0, 'star') +
            ' and no Hacker News post that travelled, so open the link the contributor gave',
    )
  if (f.citations)
    out.push(
      f.citations.found == null
        ? count(f.citations.total, 'citation') +
            ', not compared with the repository'
        : f.citations.found +
            ' of ' +
            count(f.citations.total, 'citation') +
            ' found at the pinned revision',
    )
  if (f.shared != null)
    out.push(
      'Longest run shared with the cited code: ' + count(f.shared, 'token'),
    )
  out.push(
    count(f.words || 0, 'word') +
      ', ' +
      count(f.steps || 0, 'build step') +
      ', ' +
      (i.picture ? 'with a picture' : 'no picture'),
  )
  return out
}
const heading = (i) =>
  clean(i.title) +
  (i.variant && i.variant !== i.title ? ' · ' + clean(i.variant) : '')
export function text({ items, selected, problems, live, narrowed }) {
  const out = []
  for (const i of selected) {
    out.push(
      (i.problems.length ? '✗ ' : '✓ ') + heading(i) + '  (' + i.id + ')',
    )
    for (const l of facts(i, live)) out.push('    ' + l)
    for (const n of i.notes) out.push('    note: ' + n)
    for (const p of i.problems) out.push('    ✗ ' + p)
  }
  for (const p of problems) out.push('✗ ' + p)
  const bad = selected.filter((i) => i.problems.length).length + problems.length
  out.push(
    '',
    (narrowed && !selected.length
      ? 'No guide changed. The rest of the content folder was checked'
      : count(selected.length, 'guide') +
        ' checked of ' +
        items.length +
        (live ? ', against GitHub' : ', offline')) +
      '. ' +
      (bad ? count(bad, 'problem') + '.' : 'No problems.') +
      (live || !selected.length
        ? ''
        : ' Add --live to compare the citations with the repositories.'),
  )
  return out.join('\n')
}
// changes: [{ status, path }] for every file the pull request touches.
export function markdown(result, { changes = [], repo = '', sha = '' } = {}) {
  const { selected, problems, live } = result
  const where = (p) =>
    repo && sha
      ? '[' +
        clean(p, 200) +
        '](https://github.com/' +
        repo +
        '/blob/' +
        sha +
        '/content/' +
        p.split('/').map(encodeURIComponent).join('/') +
        ')'
      : '`' + clean(p, 200) + '`'
  const status = new Map(
    changes.map((c) => [c.path.replace(/^content\//, ''), c.status]),
  )
  const bad = selected.filter((i) => i.problems.length).length + problems.length
  const out = [MARK, '## Blueprint Bin check', '']
  const outside = changes.filter((c) => !c.path.startsWith('content/'))
  const removed = changes.filter(
    (c) =>
      c.status === 'removed' &&
      /^content\/techniques\/.+\/implementations\/.+\.json$/.test(c.path),
  )
  if (!selected.length && !removed.length && !problems.length)
    out.push('This pull request changes no guide.')
  else
    out.push(
      bad
        ? '**' +
            count(bad, 'problem') +
            ' to fix before review.** Each one is listed under its guide.'
        : '**Everything a machine can check passed.** What is left is yours: is the mechanism right, is it deep enough to build from, and did people notice the repository.',
    )
  for (const i of selected) {
    const fresh = status.get(i.path) === 'added'
    out.push(
      '',
      '### ' + (i.problems.length ? '❌ ' : '✅ ') + heading(i),
      (fresh ? 'New guide' : 'Changed guide') +
        ' · ' +
        where(i.path) +
        (status.get('techniques/' + i.technique + '/technique.json') === 'added'
          ? ' · **new technique**'
          : ''),
      '',
      ...facts(i, live).map((l) => '- ' + l),
      ...i.notes.map((n) => '- Note: ' + clean(n, 300)),
    )
    if (i.problems.length)
      out.push('', '**To fix**', ...i.problems.map((p) => '- ' + clean(p, 400)))
  }
  if (removed.length)
    out.push(
      '',
      '### Removed',
      ...removed.map((c) => '- `' + clean(c.path, 200) + '`'),
    )
  if (problems.length)
    out.push(
      '',
      '### In the content folder',
      ...problems.map((p) => '- ' + clean(p, 400)),
    )
  if (outside.length)
    out.push(
      '',
      'It also changes ' +
        count(outside.length, 'file') +
        ' outside `content/`: ' +
        outside
          .slice(0, 8)
          .map((c) => '`' + clean(c.path, 120) + '`')
          .join(', ') +
        (outside.length > 8 ? ' and more' : '') +
        '. This check does not cover those.',
    )
  out.push(
    '',
    '<sub>Run it yourself with `node cli.mjs check --changed --live`.</sub>',
  )
  return out.join('\n').slice(0, 60000)
}
