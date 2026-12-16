// The changelog: everything added to or removed from Blueprint Bin, newest first.
//
// It has two sources, and neither needs a step of its own when the catalog
// changes:
//
//   the catalog   read from this repository's history. A guide, a technique
//                 or a pack is added on the day its file reached the main
//                 line and removed on the day its file left it, so a merged
//                 pipeline pull request or an owner's removal shows up with
//                 the next build.
//   everything    docs/site/changes.json, one line per change to the site,
//   else          the MCP server, the command line or the pipeline, written
//                 with the change itself.
//
// One entry:
//   { date, kind: 'added' | 'removed' | 'changed' | 'fixed', area, text }
//   sha: the commit that made the change, when the history says.
//   links: [{ title, id | url }], what the text names and where it leads:
//   a guide on the site, or a repository or its commits on GitHub.
//   and for the catalog also { what: 'guide' | 'technique' | 'pack', id,
//   title, repo, technique }
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { root, catalogFile } from './catalog.mjs'
import { naming, implPath } from './format.mjs'
const git = (cwd, args, input) => {
  const r = spawnSync('git', args, {
    cwd,
    input,
    maxBuffer: 1 << 28,
    ...(input == null ? { encoding: 'utf8' } : {}),
  })
  return r.status === 0 ? r.stdout : null
}
// What a path under content/ holds, if it is one of the three things the
// catalog is made of.
const kinds = [
  [/^content\/techniques\/([^/]+)\/implementations\/[^/]+\.json$/, 'guide'],
  [/^content\/techniques\/([^/]+)\/technique\.json$/, 'technique'],
  [/^content\/packs\/[^/]+\.json$/, 'pack'],
]
// Many files as they were at many revisions, in one git process.
function blobs(cwd, specs) {
  const out = git(cwd, ['cat-file', '--batch'], specs.join('\n') + '\n')
  const found = new Map()
  if (!out) return found
  let at = 0
  for (const spec of specs) {
    const end = out.indexOf(10, at)
    const head = out.subarray(at, end).toString().split(' ')
    at = end + 1
    if (head[1] !== 'blob') continue
    const size = Number(head[2])
    try {
      found.set(spec, JSON.parse(out.subarray(at, at + size).toString()))
    } catch {
      // A file that was not valid JSON at that revision names nothing.
    }
    at += size + 1
  }
  return found
}
// What entered and left the catalog, from the main line of the history.
// Returns null when the history is not there to read: outside a clone, or in
// a clone cut short.
export function catalogChanges(cwd = root) {
  if (git(cwd, ['rev-parse', '--is-shallow-repository'])?.trim() !== 'false')
    return null
  const log = git(cwd, [
    'log',
    '--first-parent',
    '--no-renames',
    '--name-status',
    '--diff-filter=AD',
    '--format=@%H %ct',
  ])
  if (log == null) return null
  const events = []
  let sha, date
  for (const line of log.split('\n')) {
    if (line.startsWith('@')) {
      const [hash, time] = line.slice(1).split(' ')
      sha = hash
      // The day in UTC, so every machine builds the same list.
      date = new Date(time * 1000).toISOString().slice(0, 10)
    } else if (line) {
      const [status, file] = line.split('\t')
      const kind = kinds.find(([re]) => re.test(file))
      if (!kind) continue
      // A removed file is read from the revision before it went.
      const rev = status === 'A' ? sha : sha + '^'
      events.push({
        sha,
        date,
        kind: status === 'A' ? 'added' : 'removed',
        what: kind[1],
        file: rev + ':' + file,
        // A guide is named after its technique, as it was called then.
        parent:
          kind[1] === 'guide'
            ? rev +
              ':content/techniques/' +
              file.match(kind[0])[1] +
              '/technique.json'
            : null,
      })
    }
  }
  const read = blobs(cwd, [
    ...new Set(events.flatMap((x) => [x.file, x.parent]).filter(Boolean)),
  ])
  const out = []
  for (const x of events) {
    const data = read.get(x.file)
    if (!data?.id) continue
    const t = x.parent ? read.get(x.parent) : null
    out.push({
      sha: x.sha,
      date: x.date,
      kind: x.kind,
      area: 'Catalog',
      what: x.what,
      id: data.id,
      title:
        x.what === 'guide'
          ? [t?.title, data.variant !== t?.title && data.variant]
              .filter(Boolean)
              .join(' · ') || data.id
          : data.title || data.id,
      ...(x.what === 'guide'
        ? { repo: data.repo, technique: data.technique }
        : {}),
    })
  }
  // A file that only moved is neither a removal nor an addition.
  const moved = (a) =>
    out.some(
      (b) =>
        b.sha === a.sha &&
        b.what === a.what &&
        b.id === a.id &&
        b.kind !== a.kind,
    )
  // sha: the commit that made the change, for a link to it.
  return out.filter((a) => !moved(a))
}
// The written lines, each with the commit that wrote it, when the history
// is there to say.
function written() {
  const file = 'docs/site/changes.json'
  const list = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
  const blame = git(root, ['blame', '--line-porcelain', '--', file])
  if (!blame) return list
  // Each line of the file in order, with the commit that last wrote it.
  const rows = []
  let sha = ''
  for (const row of blame.split('\n')) {
    const head = row.match(/^([0-9a-f]{40}) \d+ \d+/)
    if (head) sha = head[1]
    else if (row.startsWith('\t')) rows.push({ sha, row: row.slice(1).trim() })
  }
  // The entries are read in the order of the file, so each one takes the
  // next line that holds its text. The same sentence written on two days,
  // as when a guide is rewritten twice, keeps a commit for each day.
  let at = 0
  return list.map((x) => {
    const text = '"text": ' + JSON.stringify(x.text)
    const i = rows.findIndex(
      (r, n) => n >= at && (r.row === text || r.row === text + ','),
    )
    if (i < 0) return x
    at = i + 1
    // A line not committed yet has no commit to point at.
    return /^0+$/.test(rows[i].sha) ? x : { ...x, sha: rows[i].sha }
  })
}
// Newest day first. Within a day: the site's own changes as written, then the
// catalog, removals before additions.
// A line that names a guide as "Name (owner/repo)" is linked from the
// catalog: the name to the guide, the repository to GitHub. When the commit
// that wrote the line also moved the guide to a newer revision of its
// repository, the repository leads to the upstream commits in between,
// which is what caused the change.
function named(entries) {
  let specs
  try {
    specs = catalogFile().specs
  } catch {
    return entries
  }
  const found = entries.map((x) =>
    x.links || x.what || !/\([\w.-]+\/[\w.-]+\)/.test(x.text)
      ? []
      : specs
          .filter((s) => x.text.includes(naming(s) + ' (' + s.repo + ')'))
          // The longest name first, so one guide's name inside another's
          // is not taken for it.
          .sort((a, b) => naming(b).length - naming(a).length),
  )
  // Each guide as it was before and after the commit, in one git process.
  const wanted = entries.flatMap((x, i) =>
    x.sha
      ? found[i].flatMap((s) => [
          x.sha + '^:' + implPath(s),
          x.sha + ':' + implPath(s),
        ])
      : [],
  )
  const read = wanted.length ? blobs(root, [...new Set(wanted)]) : new Map()
  return entries.map((x, i) => {
    if (!found[i].length) return x
    return {
      ...x,
      links: found[i].flatMap((s) => {
        const was = read.get(x.sha + '^:' + implPath(s))?.sha
        const now = read.get(x.sha + ':' + implPath(s))?.sha
        return [
          { title: naming(s), id: s.id },
          {
            title: s.repo,
            url:
              'https://github.com/' +
              s.repo +
              (was && now && was !== now
                ? '/compare/' + was + '...' + now
                : ''),
          },
        ]
      }),
    }
  })
}
export function changelog() {
  const catalog = catalogChanges()
  const rank = (x) => (!x.what ? 0 : x.kind === 'removed' ? 1 : 2)
  const entries = [...named(written()), ...(catalog || [])]
    .map((x, i) => ({ x, i }))
    .sort(
      (a, b) =>
        b.x.date.localeCompare(a.x.date) || rank(a.x) - rank(b.x) || a.i - b.i,
    )
    .map(({ x }) => x)
  return { complete: !!catalog, entries }
}
const day = (date) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
export const line = (x) =>
  x.what
    ? x.what[0].toUpperCase() +
      x.what.slice(1) +
      ' ' +
      x.kind +
      ': ' +
      x.title +
      (x.repo ? ' (' + x.repo + ')' : '')
    : x.kind[0].toUpperCase() + x.kind.slice(1) + ' · ' + x.area + ': ' + x.text
// The same list as a Markdown file that stands on its own.
export function plain({ entries }) {
  const days = [...new Set(entries.map((x) => x.date))]
  return (
    [
      '# Changelog',
      'Everything added to or removed from Blueprint Bin: guides, techniques and packs in the catalog, and changes to the site, the MCP server, the command line and the pipeline.',
      ...days.flatMap((d) => [
        '## ' + day(d),
        entries
          .filter((x) => x.date === d)
          .map((x) => '- ' + line(x))
          .join('\n'),
      ]),
    ].join('\n\n') + '\n'
  )
}
