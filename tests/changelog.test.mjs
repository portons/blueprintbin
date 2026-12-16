// The changelog: what the repository's history says entered and left the
// catalog, the lines written by hand, and the page that shows both.
import './fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { catalogChanges, changelog, plain, line } from '../lib/changelog.mjs'
import { view } from '../public/changelog.js'
// A small repository with a history: two guides and a pack arrive, one guide
// moves to another file, then a repository's guide and its technique leave.
function history() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintbin-log-'))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: home,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'T',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 'T',
        GIT_COMMITTER_EMAIL: 't@example.com',
        GIT_COMMITTER_DATE: git.at,
        GIT_AUTHOR_DATE: git.at,
      },
      stdio: 'pipe',
    })
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true })
    fs.writeFileSync(path.join(home, file), JSON.stringify(data))
  }
  const commit = (at, message) => {
    git.at = at
    git('add', '-A')
    git('commit', '-q', '-m', message)
  }
  git.at = '2026-01-01T10:00:00Z'
  git('init', '-q', '-b', 'main')
  const water = 'content/techniques/water/'
  const fog = 'content/techniques/fog/'
  write(water + 'technique.json', { id: 'water', title: 'Water' })
  write(water + 'implementations/a-b.json', {
    id: 'water--a-b',
    technique: 'water',
    variant: 'FFT cascades',
    repo: 'a/b',
  })
  write(fog + 'technique.json', { id: 'fog', title: 'Fog' })
  write(fog + 'implementations/c-d.json', {
    id: 'fog--c-d',
    technique: 'fog',
    variant: 'Fog',
    repo: 'c/d',
  })
  write('content/packs/wet.json', { id: 'wet', title: 'Wet world', ids: [] })
  write('content/goals.json', [])
  commit('2026-01-01T10:00:00Z', 'first')
  // A side branch that is merged: its guide lands on the day of the merge.
  git('checkout', '-q', '-b', 'side')
  write(water + 'implementations/e-f.json', {
    id: 'water--e-f',
    technique: 'water',
    variant: 'Gerstner sum',
    repo: 'e/f',
  })
  commit('2026-01-02T10:00:00Z', 'side work')
  git('checkout', '-q', 'main')
  fs.renameSync(
    path.join(home, water + 'implementations/a-b.json'),
    path.join(home, water + 'implementations/a-b-fft.json'),
  )
  commit('2026-01-03T10:00:00Z', 'move a file')
  git.at = '2026-01-04T23:30:00-05:00'
  git('merge', '-q', '--no-ff', '-m', 'merge side', 'side')
  fs.rmSync(path.join(home, fog), { recursive: true })
  commit('2026-01-06T10:00:00Z', 'remove c/d')
  return home
}
test('The catalog half is read from the main line of the history', () => {
  const home = history()
  const got = catalogChanges(home).map((x) =>
    [x.date, x.kind, x.what, x.id, x.title].join(' | '),
  )
  assert.deepEqual(got.sort(), [
    '2026-01-01 | added | guide | fog--c-d | Fog',
    '2026-01-01 | added | guide | water--a-b | Water · FFT cascades',
    '2026-01-01 | added | pack | wet | Wet world',
    '2026-01-01 | added | technique | fog | Fog',
    '2026-01-01 | added | technique | water | Water',
    // Merged late in the evening in New York: the next day in UTC.
    '2026-01-05 | added | guide | water--e-f | Water · Gerstner sum',
    '2026-01-06 | removed | guide | fog--c-d | Fog',
    '2026-01-06 | removed | technique | fog | Fog',
  ])
  const gone = catalogChanges(home).find(
    (x) => x.kind === 'removed' && x.what === 'guide',
  )
  assert.deepEqual(
    [gone.repo, gone.technique, gone.area],
    ['c/d', 'fog', 'Catalog'],
  )
})
test('A copy without its history says so instead of guessing', () => {
  const home = history()
  const cut = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintbin-cut-'))
  execFileSync('git', ['clone', '-q', '--depth', '1', 'file://' + home, cut], {
    stdio: 'pipe',
  })
  assert.equal(catalogChanges(cut), null)
  assert.equal(catalogChanges(os.tmpdir()), null)
})
// What a written line has to be, whoever wrote it: a person, or the daily
// guide check, which adds links to the guides and repositories it names.
function sound(x) {
  assert.match(x.date, /^\d{4}-\d{2}-\d{2}$/, x.text)
  assert.ok(['added', 'removed', 'changed', 'fixed'].includes(x.kind), x.text)
  assert.ok(
    ['Catalog', 'Site', 'MCP', 'CLI', 'Pipeline', 'Docs'].includes(x.area),
    x.text,
  )
  assert.ok(x.text.length > 10 && /[.!?]$/.test(x.text), x.text)
  assert.deepEqual(
    Object.keys(x),
    ['date', 'kind', 'area', 'text', ...('links' in x ? ['links'] : [])],
    x.text,
  )
  if (!('links' in x)) return
  assert.ok(Array.isArray(x.links) && x.links.length, x.text)
  for (const l of x.links) {
    assert.ok(typeof l.title === 'string' && l.title, x.text)
    // A guide on the site by its id, or an address on GitHub. Never both.
    assert.ok(
      Object.keys(l).join() === 'title,id'
        ? /^[\w.-]+$/.test(l.id)
        : Object.keys(l).join() === 'title,url' &&
            l.url.startsWith('https://github.com/'),
      x.text + ' ' + JSON.stringify(l),
    )
  }
}
test('Every written line has a day, a kind, a part and a sentence', () => {
  const written = JSON.parse(
    fs.readFileSync(
      new URL('../docs/site/changes.json', import.meta.url),
      'utf8',
    ),
  )
  assert.ok(written.length)
  for (const x of written) sound(x)
  // Newest first, as a person adds a line at the top.
  assert.deepEqual(
    written.map((x) => x.date),
    written.map((x) => x.date).sort((a, b) => b.localeCompare(a)),
  )
})
// The daily check writes its lines after an hour of work. What it writes is
// held to the same rule here, where it costs nothing to find out.
test('Every line the daily guide check can write is a sound written line', async () => {
  const { entries } = await import('../pipeline/upkeep.mjs')
  const g = { id: 'fog--a-b', name: 'Fog (a/b)', title: 'Fog', repo: 'a/b' }
  const cause = 'https://github.com/a/b/compare/111...222'
  const many = Array.from({ length: 7 }, (_, i) => ({
    ...g,
    id: 'fog--a-b' + i,
  }))
  const empty = {
    rewritten: [],
    repinned: [],
    flagged: [],
    cleared: [],
    licenses: [],
  }
  const out = [
    ...entries(
      {
        rewritten: [{ ...g, cause }],
        repinned: [{ ...g, cause }],
        flagged: [{ ...g, upstream: 'archived' }],
        cleared: [g],
        licenses: [{ repo: 'c/d', from: 'MIT', to: null }],
      },
      '2026-12-15',
    ),
    // Too many to name: the line has no links at all.
    ...entries({ ...empty, repinned: many }, '2026-12-15'),
  ]
  assert.equal(out.length, 6)
  for (const x of out) sound(x)
  assert.equal(out.filter((x) => x.links).length, 5)
  assert.ok(!('links' in out[5]))
})
test('The whole list is newest first and reads as Markdown', () => {
  const log = changelog()
  assert.match(plain(log), /^# Changelog\n/)
  const dates = log.entries.map((x) => x.date)
  assert.deepEqual(
    dates,
    [...dates].sort((a, b) => b.localeCompare(a)),
  )
  const file = plain({
    entries: [
      { date: '2026-01-06', kind: 'fixed', area: 'Site', text: 'A thing.' },
      {
        date: '2026-01-06',
        kind: 'removed',
        area: 'Catalog',
        what: 'guide',
        id: 'fog--c-d',
        title: 'Fog',
        repo: 'c/d',
      },
    ],
  })
  assert.match(file, /^# Changelog\n/)
  assert.match(
    file,
    /## 6 January 2026\n\n- Fixed · Site: A thing\.\n- Guide removed: Fog \(c\/d\)\n/,
  )
  assert.equal(
    line({ kind: 'added', area: 'Catalog', what: 'pack', title: 'Wet' }),
    'Pack added: Wet',
  )
})
test('The page divides by day and part, links what is still there, never folds a removal, and pages', () => {
  const e = (v) => String(v).replace(/</g, '&lt;')
  const h = {
    e,
    ic: (n) => '<i>' + n + '</i>',
    button: (a, text, icon, id, cls) =>
      `<button class="${cls}" data-a="${a}" data-id="${id}">${text}</button>`,
  }
  const guides = Array.from({ length: 24 }, (_, i) => ({
    date: '2026-01-05',
    kind: 'added',
    area: 'Catalog',
    what: 'guide',
    id: 'water--g' + i,
    title: 'Water · G' + i,
    repo: 'o/g' + i,
    technique: 'water',
  }))
  const log = {
    complete: true,
    entries: [
      {
        date: '2026-01-06',
        kind: 'removed',
        area: 'Catalog',
        what: 'guide',
        id: 'fog--c-d',
        title: 'Fog',
        repo: 'c/d',
        technique: 'fog',
      },
      {
        date: '2026-01-06',
        kind: 'removed',
        area: 'Catalog',
        what: 'technique',
        id: 'fog',
        title: 'Fog',
      },
      { date: '2026-01-05', kind: 'fixed', area: 'MCP', text: 'A fix.' },
      {
        date: '2026-01-05',
        kind: 'added',
        area: 'MCP',
        text: 'A tool named `list_<things>`.',
      },
      {
        date: '2026-01-05',
        kind: 'added',
        area: 'Catalog',
        what: 'technique',
        id: 'water',
        title: 'Water',
      },
      ...guides,
    ],
  }
  const ctx = { has: (id) => id !== 'water--g3', repo: 'o/r', hosted: true }
  const page = view(log, '', 0, h, ctx)
  assert.match(
    page,
    /Tuesday,? 6 January 2026<\/h2><span class="count">−1 guide · −1 technique</,
  )
  assert.match(
    page,
    /Monday,? 5 January 2026<\/h2><span class="count">\+24 guides · \+1 technique</,
  )
  // The removal is open and is not a link. Its technique went with it, so
  // the guide's line tells both.
  assert.match(
    page,
    /<details class="batch" data-size="20" open><summary><span class="kind removed">Removed<\/span><strong>1 guide<\/strong>/,
  )
  assert.match(
    page,
    /<li ><span title="Fog">Fog<\/span><small><a target="_blank" rel="noreferrer" href="https:\/\/github.com\/c\/d">c\/d<\/a><\/small><\/li>/,
  )
  assert.doesNotMatch(page, /1 technique<\/strong>/)
  // Twenty-four guides fold and come twenty at a time. One has been removed
  // since.
  assert.match(
    page,
    /<details class="batch" data-size="20" ><summary>.*?<strong>24 guides<\/strong>/,
  )
  assert.match(
    page,
    /<li ><a href="\/water--g0" title="Water · G0">Water · G0<\/a><small><a target="_blank" rel="noreferrer" href="https:\/\/github.com\/o\/g0">o\/g0</,
  )
  assert.match(page, /<li ><span title="Water · G3">Water · G3<\/span>/)
  assert.match(page, /<li hidden><a href="\/water--g20" /)
  assert.match(page, /data-a="lognames" data-id="-1" disabled>/)
  assert.match(page, /<span>1–20 of 24<\/span>/)
  // One block per part, and within it added comes before fixed.
  assert.equal(page.match(/<div class="part">/g).length, 3)
  assert.ok(page.indexOf('A tool named') < page.indexOf('A fix.'))
  assert.match(page, /A tool named <code>list_&lt;things><\/code>\./)
  assert.match(page, /href="\/changelog\.md"/)
  // Two days fit one page, so nothing turns.
  assert.doesNotMatch(page, /data-a="logdays"/)
  // One part at a time.
  const mcp = view(log, 'MCP', 0, h, ctx)
  assert.doesNotMatch(mcp, /6 January/)
  assert.doesNotMatch(mcp, /class="batch"/)
  assert.match(mcp, /class="on" data-a="logarea" data-id="MCP"/)
  assert.match(
    view({ complete: false, entries: log.entries.slice(2, 3) }, '', 0, h, ctx),
    /no repository history/,
  )
  // Days come seven to a page. A page past the end shows the last one.
  const long = {
    complete: true,
    entries: Array.from({ length: 9 }, (_, i) => ({
      date: '2026-02-0' + (9 - i),
      kind: 'added',
      area: 'Site',
      text: 'Day ' + (9 - i) + '.',
    })),
  }
  const first = view(long, '', 0, h, ctx)
  assert.equal(first.match(/class="day"/g).length, 7)
  assert.match(first, /<span>1–7 of 9 days<\/span>/)
  const last = view(long, '', 5, h, ctx)
  assert.equal(last.match(/class="day"/g).length, 2)
  assert.match(last, /<span>8–9 of 9 days<\/span>/)
  assert.match(last, /data-a="logdays" data-id="1" disabled>/)
})
test('A line links what it names and the commit that made the change', () => {
  const e = (v) => String(v).replace(/</g, '&lt;')
  const h = {
    e,
    ic: (n) => '<i>' + n + '</i>',
    button: () => '',
  }
  const sha = 'a'.repeat(40)
  const cause = 'https://github.com/o/r1/compare/111...222'
  const log = {
    complete: true,
    entries: [
      {
        date: '2026-01-05',
        kind: 'changed',
        area: 'Catalog',
        text: 'Guide rewritten: Water <b> (o/r1). Also Gone (o/r2).',
        sha,
        links: [
          { title: 'Water <b>', id: 'water--r1' },
          { title: 'o/r1', url: cause },
          { title: 'Gone', id: 'gone--r2' },
          { title: 'o/r2', url: 'https://elsewhere.example/o/r2' },
        ],
      },
      {
        date: '2026-01-05',
        kind: 'added',
        area: 'Catalog',
        what: 'guide',
        id: 'water--r1',
        title: 'Water',
        repo: 'o/r1',
        sha,
      },
    ],
  }
  const html = view(log, '', 0, h, {
    has: (id) => id === 'water--r1',
    repo: 'me/site',
    hosted: true,
  })
  // The guide in the catalog, and the upstream commits behind the change.
  assert.ok(
    html.includes(
      'Guide rewritten: <a href="/water--r1">Water &lt;b></a> (<a target="_blank" rel="noreferrer" href="' +
        cause +
        '">o/r1</a>). Also Gone (o/r2).',
    ),
  )
  // The commit that made each change.
  assert.equal(
    html.match(
      new RegExp(
        'href="https://github.com/me/site/commit/' +
          sha +
          '"[^>]*><i>git-commit-horizontal</i>aaaaaaa</a>',
        'g',
      ),
    ).length,
    2,
  )
  // A site that does not know its repository shows no commit link.
  assert.doesNotMatch(
    view(log, '', 0, h, { has: () => false, repo: '', hosted: true }),
    /class="sha"/,
  )
})
test('The written lines and the catalog both say which commit made them', () => {
  const log = changelog()
  if (!log.complete) return
  const catalog = log.entries.filter((x) => x.what)
  assert.ok(
    catalog.length && catalog.every((x) => /^[0-9a-f]{40}$/.test(x.sha)),
  )
  // Only a line that has been committed has a commit. The daily check runs
  // these tests on the lines it has just written, before it commits them,
  // and it may write a sentence that an earlier day already has. New lines
  // go on top, so the committed ones are counted from the bottom.
  const left = new Map()
  for (const x of JSON.parse(
    execFileSync('git', ['show', 'HEAD:docs/site/changes.json'], {
      cwd: new URL('..', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ))
    left.set(x.text, (left.get(x.text) || 0) + 1)
  assert.ok(left.size)
  const file = JSON.parse(
    fs.readFileSync(
      new URL('../docs/site/changes.json', import.meta.url),
      'utf8',
    ),
  )
  const lines = log.entries.filter((x) => !x.what)
  assert.equal(lines.length, file.length)
  // The changelog sorts by day and keeps the file's order within one, and
  // the file is newest first, so the two lists run side by side.
  assert.deepEqual(
    lines.map((x) => x.text),
    file.map((x) => x.text),
  )
  for (const x of [...lines].reverse()) {
    const n = left.get(x.text) || 0
    if (n) {
      left.set(x.text, n - 1)
      assert.match(x.sha || '', /^[0-9a-f]{40}$/, x.text)
    } else assert.equal(x.sha, undefined, x.text)
  }
})
