import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { slug, library, save, search, dir, permissive } from './catalog.mjs'
import { types, isSource, facts, MAX_SOURCE } from '../pipeline/scan.mjs'
export { facts }

const enc = encodeURIComponent
const clean = (s) =>
  String(s || '')
    .replace(/[\x00-\x1F]/g, ' ')
    .trim()
    .slice(0, 220)
export function parse(value) {
  let s = clean(value).replace(
    /^https?:\/\/([\w-]+)\.github\.io\/([\w.-]+)\/?$/i,
    '$1/$2',
  )
  const m = s.match(
    /^(?:https?:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9_-]+)\/([\w.-]+)(?:\/(tree|blob)\/([^/?#]+)\/?([^?#]*))?\/?(?:[?#].*)?$/i,
  )
  if (!m || m[2].startsWith('.') || m[4] === '..') return null
  return {
    repo: m[1] + '/' + m[2].replace(/\.git$/, ''),
    ref: m[4] || '',
    path: decodeURIComponent(m[5] || '').replace(/\/$/, ''),
  }
}
const cache = new Map()
async function github(route) {
  let hit = cache.get(route)
  if (hit && Date.now() - hit.time < 900000) return hit.data
  const r = await fetch('https://api.github.com/' + route, {
    signal: AbortSignal.timeout(24000),
    redirect: 'error',
    headers: {
      'User-Agent': 'BlueprintBin',
      Accept: 'application/vnd.github+json',
      ...(process.env.BLUEPRINTBIN_GITHUB_TOKEN
        ? { Authorization: 'Bearer ' + process.env.BLUEPRINTBIN_GITHUB_TOKEN }
        : {}),
    },
  })
  if (!r.ok)
    throw Error(
      r.status === 404
        ? 'Public repository, branch or file not found.'
        : r.status === 403 || r.status === 429
          ? 'GitHub rate limit reached. Use a saved source or retry later.'
          : 'GitHub returned ' + r.status,
    )
  const data = await r.json()
  if (cache.size >= 20) cache.delete(cache.keys().next().value)
  cache.set(route, { time: Date.now(), data })
  return data
}
const tokens = (q) =>
  clean(q)
    .toLowerCase()
    .split(/\W+/)
    .filter(
      (x) =>
        x.length > 2 &&
        ![
          'and',
          'for',
          'from',
          'how',
          'the',
          'only',
          'system',
          'rendering',
          'this',
          'with',
          'implement',
        ].includes(x),
    )
const stem = (p) =>
  p
    .split('/')
    .at(-1)
    .replace(/\.\w+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_.]+/g, ' ')
    .trim()
export function group(files, focus = '') {
  let buckets = new Map(),
    terms = tokens(focus)
  for (let path of files) {
    let name = stem(path),
      norm = path.toLowerCase()
    let type =
      types.find((t) => new RegExp(t[2], 'i').test(name)) ||
      types.find((t) => new RegExp(t[2], 'i').test(norm))
    let title =
      type?.[1] ||
      (path.split('/').at(-2) || name).replace(/[-_]/g, ' ') + ' module'
    if (/^(src|lib|include|app) module$/i.test(title)) title = name
    const score = terms.reduce(
      (n, x) =>
        n +
        (name.toLowerCase().includes(x)
          ? 20
          : norm.includes(x)
            ? 6
            : title.toLowerCase().includes(x)
              ? 3
              : 0),
      0,
    )
    if (!buckets.has(title))
      buckets.set(title, {
        title,
        category: type?.[0] || 'Engineering',
        rank: 0,
        files: [],
      })
    const o = buckets.get(title)
    o.rank = Math.max(o.rank, score)
    o.files.push({
      path,
      weight:
        score * 1000 -
        (/tests?\/|spec\./i.test(path) ? 200 : 0) -
        path.length +
        (/(main|index|mod)\./.test(path) ? 5 : 0),
    })
  }
  return [...buckets.values()]
    .sort((a, b) => b.rank - a.rank || b.files.length - a.files.length)
    .slice(0, 36)
    .map((b) => ({
      ...b,
      count: b.files.length,
      files: b.files
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 12)
        .map((x) => x.path),
    }))
}
const sessions = new Map()
export async function inspect(input, focus = '', live = false) {
  let loc = parse(input),
    db = library()
  if (!loc) {
    if (/https?:\/\//i.test(input))
      throw Error(
        'Use a public GitHub repository, tree, file, GitHub Pages demo or a subsystem description.',
      )
    if (!tokens(input).length)
      throw Error('Enter a repository or a more specific subsystem.')
    const matches = search(db.specs, input).slice(0, 12)
    let repos = [],
      warning = ''
    if (live || !matches.length) {
      try {
        const res = await github(
          'search/repositories?per_page=10&sort=stars&q=' +
            enc(clean(input) + ' fork:false'),
        )
        repos = res.items.map((x) => ({
          name: x.full_name,
          desc: clean(x.description),
          stars: x.stargazers_count,
        }))
      } catch (e) {
        warning = e.message
      }
    }
    return { matches, repos, warning }
  }
  const { repo, ref, path } = loc
  const existing = db.specs.filter(
    (s) =>
      s.repo.toLowerCase() === repo.toLowerCase() &&
      (!ref || s.sha === ref || ref === 'main' || ref === 'master') &&
      (!path || s.files.some((x) => x.startsWith(path))),
  )
  if (!live && existing.length)
    return {
      repo,
      matches: search(existing, focus).length
        ? search(existing, focus)
        : existing,
      saved: true,
    }
  const meta = await github('repos/' + repo)
  if (meta.private) throw Error('Only public sources are supported.')
  const tip = await github(
    'repos/' + repo + '/commits/' + enc(ref || meta.default_branch),
  )
  const rev = tip.sha
  const tree = await github(
    'repos/' + repo + '/git/trees/' + rev + '?recursive=1',
  )
  const source = tree.tree.filter(
    (x) =>
      x.type === 'blob' &&
      x.mode !== '120000' &&
      x.size > 0 &&
      (!path || x.path === path || x.path.startsWith(path + '/')) &&
      isSource(x.path) &&
      !/[#?\r\n]/.test(x.path),
  )
  // Files too large to read are left out, and the scan says how many.
  const entries = source.filter((x) => x.size < MAX_SOURCE)
  if (!entries.length)
    throw Error(
      'No supported source files in this selection. Try the repository root or a different branch.',
    )
  const groups = group(
    entries.map((x) => x.path),
    focus,
  )
  const session = {
    key: randomUUID(),
    repo: meta.full_name,
    license:
      meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
        ? meta.license.spdx_id
        : null,
    sha: rev,
    groups,
    focus: clean(focus),
    total: entries.length,
    oversized: source.length - entries.length,
    truncated: tree.truncated,
  }
  if (sessions.size >= 50) sessions.delete(sessions.keys().next().value)
  sessions.set(session.key, session)
  return { ...session, matches: existing }
}
async function source(repo, sha, path) {
  const res = await fetch(
    'https://raw.githubusercontent.com/' +
      repo +
      '/' +
      sha +
      '/' +
      path.split('/').map(enc).join('/'),
    { redirect: 'error', signal: AbortSignal.timeout(18000) },
  )
  if (!res.ok) throw Error('Unable to read ' + path)
  const text = await res.text()
  if (text.includes('\u0000') || text.includes('\ufffd'))
    throw Error(
      'Selected file is not UTF-8 source text. Select a different file.',
    )
  if (text.length > 410000) throw Error('File exceeds inspection limit.')
  return { path, text }
}
// Cited line ranges of one guide at its pinned revision, for display beside the
// prose. Only for permissively licensed sources; everything else stays a link.
export async function excerpts(s) {
  if (!permissive(s.license) || !s.evidence?.length)
    throw Error('Cited lines are only shown for permissively licensed sources.')
  const home = join(
    dir,
    'cache',
    'source',
    slug(s.repo) + '-' + s.sha.slice(0, 12),
  )
  const texts = new Map()
  for (const path of new Set(s.evidence.map((r) => r.path))) {
    const file = join(
      home,
      createHash('sha256').update(path).digest('hex').slice(0, 24) + '.txt',
    )
    if (!existsSync(file)) {
      mkdirSync(home, { recursive: true })
      writeFileSync(file, (await source(s.repo, s.sha, path)).text)
    }
    texts.set(path, readFileSync(file, 'utf8').split(/\r?\n/))
  }
  return s.evidence.map(({ path, start, end, symbol }) => ({
    path,
    start,
    end,
    symbol,
    lines: texts
      .get(path)
      .slice(start - 1, end)
      .map((line, i) => [start + i, line]),
  }))
}
import { schema, directions, excerpt, validateGuide } from './guide.mjs'
async function deepen(item, files) {
  const tmp = await mkdtemp(join(tmpdir(), 'blueprintbin-read-'))
  const args = [
    'exec',
    '--ephemeral',
    '--skip-git-repo-check',
    '--ignore-user-config',
    '--output-schema',
    join(tmp, 'schema.json'),
    '-s',
    'read-only',
    '-o',
    join(tmp, 'answer.json'),
    '-',
  ]
  const sources = files.map((f) => excerpt(f, item.title))
  const request = [
    directions,
    JSON.stringify({
      scope: item.title,
      repo: item.repo,
      revision: item.sha,
      files: sources,
    }),
  ].join('\n')
  try {
    await writeFile(join(tmp, 'schema.json'), JSON.stringify(schema))
    await new Promise((ok, fail) => {
      const p = execFile(
        'codex',
        args,
        {
          cwd: tmp,
          timeout: 240000,
          maxBuffer: 4e6,
          env: { HOME: process.env.HOME, PATH: process.env.PATH },
        },
        (e) =>
          e
            ? fail(
                Error(
                  'Codex analysis failed. Check codex login, or choose Source scan.',
                ),
              )
            : ok(),
      )
      p.stdin.on('error', () => {})
      p.stdin.end(request)
    })
    const result = JSON.parse(
      (await readFile(join(tmp, 'answer.json'), 'utf8'))
        .trim()
        .replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ''),
    )
    return {
      ...validateGuide(result, sources),
      excerpted: sources.filter((s) => s.partial).map((s) => s.path),
    }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}
export async function generate({
  key,
  index,
  selected,
  ai = false,
  focus = '',
}) {
  const session = sessions.get(key)
  if (!session) throw Error('Scan expired. Inspect the repository again.')
  const { repo, sha, groups, license } = session
  const g = groups[Number(index)]
  if (
    !Number.isInteger(index) ||
    !g ||
    typeof ai !== 'boolean' ||
    (selected !== undefined &&
      (!Array.isArray(selected) || selected.length > 5))
  )
    throw Error('Choose a subsystem first.')
  const paths = g.files
    .filter((f) => !selected || selected.includes(f))
    .slice(0, 5)
  if (!paths.length) throw Error('Select at least one source file.')
  const files = await Promise.all(paths.map((p) => source(repo, sha, p)))
  const analysis = files.map(facts)
  const title = clean(focus) || g.title
  const id =
    slug(repo.split('/')[1] + '-' + g.title) +
    '-' +
    createHash('sha256')
      .update(
        JSON.stringify([repo, sha, title, paths, ai ? 'guide-v2' : false]),
      )
      .digest('hex')
      .slice(0, 10)
  const item = {
    id,
    title,
    repo,
    sha,
    license,
    category: g.category,
    tech: [
      ...new Set(paths.map((p) => p.split('.').at(-1).toUpperCase())),
    ].join(' / '),
    files: analysis.map(
      (a) => a.path + (a.names.length ? '#L' + a.names[0].line : ''),
    ),
    local: true,
    created: new Date().toISOString(),
    status: ai ? 'AI draft' : 'Source scan',
    summary:
      'Source map for ' +
      repo +
      ' covering ' +
      files.length +
      ' files and ' +
      analysis.reduce((s, a) => s + a.names.length, 0) +
      ' declaration matches. Review the source before adopting any technique.',
    needs:
      'Dependency hints from the selected files — ' +
      ([...new Set(analysis.flatMap((f) => f.deps))].slice(0, 12).join(', ') ||
        'no explicit imports detected') +
      '. Resolve caller and data ownership in the target project.',
    steps: analysis.map(
      (a) =>
        a.path +
        ' (' +
        a.lines +
        ' lines). ' +
        (a.names.length
          ? 'Trace ' +
            a.names
              .slice(0, 12)
              .map((n) => n.name + ' at L' + n.line)
              .join(', ') +
            '.'
          : 'Start with its inputs and outputs. No named declarations matched.'),
    ),
    risks:
      'This automatic file map is heuristic. Names can match unrelated systems. Verify the caller, units, timing and actual output path. No code was executed.',
    test: 'Compare a fixed scene with the current project before and after one isolated change. Check visible output in motion, frame time and memory. Confirm the modified path is active on the target device.',
  }
  if (ai) {
    const existing = library().specs.find((s) => s.id === id && s.mechanism)
    if (existing) return existing
  }
  if (ai) Object.assign(item, await deepen(item, files))
  const db = library()
  if (!db.specs.some((s) => s.id === item.id)) {
    db.specs.unshift(item)
    save(db)
  }
  return item
}
