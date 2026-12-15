// The presets a contribution goes through: the scaffold that starts a guide,
// the check a pull request must pass, the summary a reviewer reads, and the
// issue forms. GitHub is a stand-in here; nothing leaves the machine.
import { live } from './fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { check, text, markdown, MARK } from '../lib/check.mjs'
import { scaffold } from '../lib/scaffold.mjs'
import { content, root } from '../lib/catalog.mjs'
import { labels } from '../scripts/labels.mjs'
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const write = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n')
// A private copy of the catalog to change.
function copy(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintbin-check-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.cpSync(content, path.join(dir, 'content'), { recursive: true })
  return path.join(dir, 'content')
}
// A repository whose files hold each cited symbol on the first cited line.
function upstream(specs, { stars = 250, license = 'MIT', topics = [] } = {}) {
  const repos = new Map()
  for (const s of specs) {
    const files = new Map()
    for (const r of s.evidence) {
      const lines = files.get(r.path) || Array(r.end + 5).fill('')
      while (lines.length < r.end + 5) lines.push('')
      lines[r.start - 1] = 'fn ' + r.symbol + '() {'
      files.set(r.path, lines)
    }
    repos.set(s.repo.toLowerCase(), { name: s.repo, sha: s.sha, files })
  }
  const blob = (p) =>
    ('0'.repeat(40) + Buffer.from(p).toString('hex')).slice(-40)
  const miss = (status) => Object.assign(Error('GitHub ' + status), { status })
  const find = (name) =>
    repos.get(name.toLowerCase()) ||
    (() => {
      throw miss(404)
    })()
  return {
    blob,
    gh: {
      repo: async (name) => ({
        full_name: find(name).name,
        private: false,
        archived: false,
        fork: false,
        stargazers_count: stars,
        default_branch: 'main',
        language: 'Rust',
        license: license ? { spdx_id: license } : null,
        topics,
      }),
      head: async (name) => find(name).sha,
      tree: async (name, sha) => {
        if (find(name).sha !== sha) throw miss(404)
        return {
          truncated: false,
          files: [...find(name).files.keys()].map((p) => ({
            path: p,
            sha: blob(p),
          })),
        }
      },
      raw: async (name, sha, p) => find(name).files.get(p).join('\n'),
    },
    // Hacker News finds nothing unless a test says otherwise.
    fetch: async () => new Response(JSON.stringify({ hits: [] })),
  }
}
const file = (base, id) => {
  const [technique, ...rest] = id.split('--')
  return path.join(
    base,
    'techniques',
    technique,
    'implementations',
    rest.join('--') + '.json',
  )
}
const ocean = 'ocean-waves--gasgiant-fft-ocean'
test('A sound catalog passes the check a pull request has to pass', async () => {
  const r = await check({ base: content })
  assert.deepEqual(r.problems, [])
  assert.deepEqual(
    r.items.filter((i) => i.problems.length).map((i) => [i.id, i.problems]),
    [],
  )
  assert.equal(r.items.length, 17)
  assert.match(text(r), /No problems\./)
})
test('A scaffold starts a guide in the right place and says what is left to write', async (t) => {
  const base = copy(t)
  const { gh } = upstream([
    { repo: 'team/Tide', sha: 'c'.repeat(40), evidence: [] },
  ])
  // A technique the taxonomy maps but nobody has written a guide for.
  const gap = read(path.join(base, 'goals.json'))
    .flatMap((g) => g.techniques.map((x) => ({ ...x, goal: g.id })))
    .find((x) => !fs.existsSync(path.join(base, 'techniques', x.id)))
  const made = await scaffold({
    base,
    gh,
    repo: 'https://github.com/team/tide',
    technique: gap.id,
    today: '2026-12-13',
  })
  assert.equal(made.id, gap.id + '--team-tide')
  assert.deepEqual(
    read(path.join(base, 'techniques', gap.id, 'technique.json')).goal,
    gap.goal,
  )
  const s = read(file(base, made.id))
  assert.deepEqual(
    [
      s.id,
      s.repo,
      s.sha,
      s.license,
      s.origin,
      s.tech,
      s.verified_at,
      'variant' in s,
    ],
    [
      made.id,
      'team/Tide',
      'c'.repeat(40),
      'MIT',
      'community',
      'Rust',
      '2026-12-13',
      false,
    ],
  )
  const r = await check({
    base,
    only: ['content/' + path.relative(base, file(base, made.id))],
  })
  assert.equal(r.selected.length, 1)
  assert.match(
    r.selected[0].problems.join(' '),
    /Still to write: summary, needs, mechanism, .*evidence/,
  )
  // Asking twice does not overwrite. A second approach needs its own name.
  await assert.rejects(
    scaffold({ base, gh, repo: 'team/tide', technique: gap.id }),
    /already a guide/,
  )
  const second = await scaffold({
    base,
    gh,
    repo: 'team/tide',
    technique: gap.id,
    variant: 'Tidal pools',
  })
  assert.equal(second.id, gap.id + '--team-tide--tidal-pools')
  // A technique nobody mapped needs a goal, a title and a category, and joins the taxonomy.
  await assert.rejects(
    scaffold({ base, gh, repo: 'team/tide', technique: 'brand-new' }),
    /new technique/,
  )
  await scaffold({
    base,
    gh,
    repo: 'team/tide',
    technique: 'brand-new',
    goal: 'add-water',
    title: 'Brand new',
    category: 'Water',
  })
  assert.ok(
    read(path.join(base, 'goals.json'))
      .find((g) => g.id === 'add-water')
      .techniques.some((x) => x.id === 'brand-new'),
  )
  await assert.rejects(
    scaffold({ base, gh, repo: 'nobody/nothing', technique: gap.id }),
    /not a public repository/,
  )
  await assert.rejects(
    scaffold({ base, gh, repo: 'team/tide', technique: 'Not A Slug' }),
    /--technique/,
  )
})
test('Against the repository: citations, blob ids, license and own words are all compared', async (t) => {
  const base = copy(t)
  const spec = read(file(base, ocean))
  const only = [
    'content/techniques/ocean-waves/implementations/gasgiant-fft-ocean.json',
  ]
  const world = upstream([spec])
  const run = (change, opts = {}) => {
    const s = structuredClone(spec)
    change(s)
    write(file(base, ocean), s)
    return check({ base, only, live: true, ...world, ...opts })
  }
  // Blob ids from the stand-in differ from the real ones on file: --fix writes them.
  let r = await run(() => {}, { fix: true, today: '2027-01-02' })
  assert.deepEqual(r.selected[0].problems, [])
  const fixed = read(file(base, ocean))
  assert.equal(
    fixed.blobs[spec.evidence[0].path],
    world.blob(spec.evidence[0].path),
  )
  assert.equal(fixed.verified_at, '2027-01-02')
  assert.equal(Object.keys(fixed)[0], 'id')
  Object.assign(spec, fixed)
  r = await run(() => {})
  assert.deepEqual(r.selected[0].problems, [])
  assert.deepEqual(r.selected[0].facts.citations, {
    total: spec.evidence.length,
    found: spec.evidence.length,
  })
  assert.deepEqual(
    r.selected[0].facts.noticed.map((p) => p.text),
    ['250 stars'],
  )
  const problem = async (change, opts) =>
    (await run(change, opts)).selected[0].problems.join(' | ')
  assert.match(
    await problem((s) => (s.evidence[0].symbol = 'not_in_there')),
    /`not_in_there` is not in/,
  )
  assert.match(
    await problem((s) => (s.sha = 'd'.repeat(40))),
    /Revision ddddddd is not in/,
  )
  assert.match(
    await problem((s) => (s.license = 'GPL-3.0')),
    /GitHub reports "MIT"/,
  )
  assert.match(
    await problem((s) => (s.blobs[s.evidence[0].path] = 'e'.repeat(40))),
    /wrong id/,
  )
  assert.match(
    await problem((s) => (s.evidence[0].end = s.evidence[0].start + 80)),
    /1 to 60 lines/,
  )
  assert.match(
    await problem((s) => (s.evidence[0].path = '../../etc/passwd')),
    /Cite at least two/,
  )
  assert.match(
    await problem((s) => (s.mechanism = 'It makes waves.')),
    /`mechanism` section is missing or too thin/,
  )
  assert.match(await problem((s) => (s.files = [])), /`files` must list/)
  assert.match(await problem((s) => (s.id = 'something-else')), /`id` must be/)
  // Upstream code carried into the guide.
  const pasted = Array.from(
    { length: 30 },
    (_, i) => 'let v' + i + ' = step(v' + (i + 1) + ');',
  ).join(' ')
  const lifted = upstream([spec])
  lifted.gh.raw = async (name, sha, p) =>
    (await world.gh.raw(name, sha, p)) + '\n' + pasted
  assert.match(
    (
      await run((s) => (s.mechanism += ' ' + pasted), lifted)
    ).selected[0].problems.join(' '),
    /tokens in a row in `mechanism` match the cited code/,
  )
  // The owner opted out, either way.
  assert.match(
    (
      await run(() => {}, upstream([spec], { topics: ['blueprintbin-optout'] }))
    ).selected[0].problems.join(' '),
    /opted out/,
  )
  write(path.join(base, 'optout.json'), [{ repo: spec.repo }])
  assert.match(await problem(() => {}), /asked for it to stay out/)
  fs.rmSync(path.join(base, 'optout.json'))
  // Few stars and no post that travelled: not a failure, a question for the reviewer.
  r = await run(() => {}, upstream([spec], { stars: 12 }))
  assert.deepEqual(
    [r.selected[0].problems, r.selected[0].facts.noticed],
    [[], []],
  )
  assert.match(text(r), /Noticed: nothing automatic\. It has 12 stars/)
  // A Hacker News post that travelled counts.
  const hn = upstream([spec], { stars: 12 })
  hn.fetch = async () =>
    new Response(
      JSON.stringify({
        hits: [
          {
            url: 'https://github.com/' + spec.repo,
            points: 212,
            objectID: '9',
            title: 'FFT ocean',
          },
          {
            url: 'https://github.com/' + spec.repo + '-fork',
            points: 900,
            objectID: '8',
            title: 'Other',
          },
        ],
      }),
    )
  r = await run(() => {}, hn)
  assert.deepEqual(
    r.selected[0].facts.noticed.map((p) => p.text),
    ['Hacker News post with 212 points'],
  )
})
test('The content folder is read as data: links, stray files and broken JSON are refused', async (t) => {
  const base = copy(t)
  fs.symlinkSync(
    '/etc/hosts',
    path.join(
      base,
      'techniques',
      'ocean-waves',
      'implementations',
      'linked.json',
    ),
  )
  fs.writeFileSync(
    path.join(base, 'techniques', 'ocean-waves', 'run.sh'),
    'echo hi',
  )
  fs.writeFileSync(path.join(base, 'packs', 'broken.json'), '{ nope')
  write(path.join(base, 'packs', 'ghost.json'), {
    id: 'ghost',
    title: 'Ghost',
    summary: 'x',
    ids: ['no-such-guide'],
  })
  fs.mkdirSync(path.join(base, 'techniques', 'orphan', 'implementations'), {
    recursive: true,
  })
  write(path.join(base, 'techniques', 'orphan', 'technique.json'), {
    id: 'orphan',
    title: 'Orphan',
    category: 'Water',
    goal: 'add-water',
    summary: 'A technique nobody listed anywhere.',
  })
  const { problems } = await check({ base })
  for (const want of [
    /linked\.json is a link or a special file/,
    /run\.sh is not a kind of file the catalog holds/,
    /broken\.json is not valid JSON/,
    /ghost\.json lists "no-such-guide"/,
    /orphan\/technique\.json: goals\.json does not list it under a goal/,
    /techniques\/orphan\/ has no implementation yet/,
  ])
    assert.ok(
      problems.some((p) => want.test(p)),
      String(want) + '\n' + problems.join('\n'),
    )
})
test('Two guides under one technique cannot share a name', async (t) => {
  const base = copy(t)
  const spec = read(file(base, ocean))
  const twin = { ...spec, id: 'ocean-waves--team-tide', repo: 'team/tide' }
  write(file(base, twin.id), twin)
  const r = await check({
    base,
    only: ['content/techniques/ocean-waves/implementations/team-tide.json'],
  })
  assert.match(
    r.selected[0].problems.join(' '),
    /same name\. Give this one a `variant`/,
  )
  write(file(base, twin.id), { ...twin, variant: 'Summed sine swells' })
  assert.deepEqual(
    (
      await check({
        base,
        only: ['content/techniques/ocean-waves/implementations/team-tide.json'],
      })
    ).selected[0].problems,
    [],
  )
})
test('A guide may name the files it read only in part, as a list', async (t) => {
  const base = copy(t)
  const only = [
    'content/techniques/ocean-waves/implementations/gasgiant-fft-ocean.json',
  ]
  const spec = read(file(base, ocean))
  write(file(base, ocean), { ...spec, excerpted: [spec.evidence[0].path] })
  const listed = (await check({ base, only })).selected[0]
  assert.deepEqual(listed.problems, [])
  assert.doesNotMatch(listed.notes.join(' '), /Unknown field/)
  write(file(base, ocean), { ...spec, excerpted: spec.evidence[0].path })
  assert.match(
    (await check({ base, only })).selected[0].problems.join(' '),
    /`excerpted` lists the files/,
  )
})
test('The summary a reviewer reads says what changed, what passed and what is left to judge', async (t) => {
  const base = copy(t)
  const spec = read(file(base, ocean))
  // Blob ids to match the stand-in repository.
  const world = upstream([spec])
  const only = [
    'content/techniques/ocean-waves/implementations/gasgiant-fft-ocean.json',
  ]
  await check({ base, only, live: true, fix: true, ...world })
  const changes = [
    { status: 'added', path: only[0] },
    { status: 'added', path: 'content/techniques/ocean-waves/technique.json' },
    {
      status: 'removed',
      path: 'content/techniques/old/implementations/a-b.json',
    },
    { status: 'modified', path: 'worker/index.mjs' },
  ]
  let md = markdown(await check({ base, only, live: true, ...world }), {
    changes,
    repo: 'fork/blueprintbin',
    sha: 'f'.repeat(40),
  })
  assert.ok(md.startsWith(MARK))
  assert.match(md, /\*\*Everything a machine can check passed\.\*\*/)
  assert.match(
    md,
    /### ✅ Ocean waves · FFT ocean waves\nNew guide · \[techniques\/ocean-waves\/implementations\/gasgiant-fft-ocean\.json\]\(https:\/\/github\.com\/fork\/blueprintbin\/blob\/f{40}\/content\/techniques\/ocean-waves\/implementations\/gasgiant-fft-ocean\.json\) · \*\*new technique\*\*/,
  )
  assert.match(
    md,
    /- gasgiant\/FFT-Ocean at ac3ea95 · MIT · Unity · 250 stars\n- Noticed: 250 stars\n- 5 of 5 citations found at the pinned revision\n- Longest run shared with the cited code: 0 tokens/,
  )
  assert.match(
    md,
    /### Removed\n- `content\/techniques\/old\/implementations\/a-b\.json`/,
  )
  assert.match(
    md,
    /It also changes 1 file outside `content\/`: `worker\/index\.mjs`\. This check does not cover those\./,
  )
  // What a contributor writes cannot reshape the comment or smuggle markup in.
  const s = read(file(base, ocean))
  write(file(base, ocean), {
    ...s,
    variant: 'Nice</sub>\n## Approved [x](http://evil) `code`',
    tech: '<img src=x>|pipe',
    license: 'GPL-3.0',
  })
  md = markdown(await check({ base, only, live: true, ...world }), { changes })
  assert.match(md, /\*\*1 problem to fix before review\.\*\*/)
  assert.match(
    md,
    /### ❌ Ocean waves · Nice \/sub ## Approved x \(http:\/\/evil\) code\n/,
  )
  assert.ok(!/<img|<\/sub>\n|\n## Approved|\|pipe/.test(md))
  assert.match(
    md,
    /\*\*To fix\*\*\n- license says "GPL-3\.0" but GitHub reports "MIT"\./,
  )
  // Nothing under content/ changed.
  assert.match(
    markdown(await check({ base, only: ['content/.nothing'] }), {
      changes: [changes[3]],
    }),
    /This pull request changes no guide\./,
  )
  assert.ok(
    markdown({
      selected: [],
      problems: Array(5000).fill('x'.repeat(300)),
      live: false,
    }).length <= 60000,
  )
})
test('Issue forms offer the goals the catalog has, and the site links to forms that exist', () => {
  const forms = path.join(root, '.github', 'ISSUE_TEMPLATE')
  const names = fs.readdirSync(forms)
  assert.deepEqual(names, [
    '1-suggest-repo.yml',
    '2-request-technique.yml',
    '3-guide-problem.yml',
    '4-feature.yml',
    '5-bug.yml',
    '6-remove-my-repo.yml',
    'config.yml',
  ])
  // The forms follow the live list of goals, not the frozen one.
  const goals = read(path.join(live, 'goals.json')).map((g) => g.title)
  // The options listed under a field with this id.
  const options = (name, id) => {
    const body = fs.readFileSync(path.join(forms, name), 'utf8')
    const at = body.indexOf('id: ' + id + '\n')
    assert.ok(at > 0, name + ' has no field ' + id)
    const block = body.slice(at).split(/\n  - type:/)[0]
    return [...block.matchAll(/^        - (.+)$/gm)].map((m) =>
      m[1].replace(/^(['"])(.*)\1$/, '$2'),
    )
  }
  for (const name of ['1-suggest-repo.yml', '2-request-technique.yml'])
    assert.deepEqual(
      options(name, 'goal'),
      [...goals, 'Something else'],
      name + ' has fallen behind content/goals.json',
    )
  // Every form names a label, and every field the site fills in exists.
  const ui = fs.readFileSync(path.join(root, 'public', 'ui.js'), 'utf8')
  const used = [...ui.matchAll(/issue\(\s*'([^']+)'(?:,\s*\{([^}]*)\})?/g)]
  assert.ok(used.length >= 4)
  for (const [, name, fields = ''] of used) {
    assert.ok(names.includes(name), name)
    const body = fs.readFileSync(path.join(forms, name), 'utf8')
    for (const [, id] of fields.matchAll(/(?:^|,)\s*(\w+):\s/g))
      assert.ok(body.includes('id: ' + id + '\n'), name + ' ' + id)
  }
  // A form's label must exist, or GitHub drops it and the pipeline never sees
  // the issue: either scripts/labels.mjs creates it, or GitHub ships it.
  const made = new Set([...labels.map(([name]) => name), 'bug', 'enhancement'])
  for (const name of names.filter((n) => n !== 'config.yml')) {
    const label = fs
      .readFileSync(path.join(forms, name), 'utf8')
      .match(/^labels: \[([a-z-]+)\]$/m)?.[1]
    assert.ok(made.has(label), name + ' names the label ' + label)
  }
  // So must every label the pipeline reads or writes.
  const code = ['feeds.mjs', 'optout.mjs', 'run.mjs', 'propose.mjs']
    .map((f) => fs.readFileSync(path.join(root, 'pipeline', f), 'utf8'))
    .join('\n')
  for (const name of [
    'suggest-repo',
    'request-technique',
    'removal',
    'vouched',
    'pipeline',
    'new-technique',
    'new-implementation',
    'redraft',
    'shallow',
    'wrong',
    'not-notable',
  ]) {
    assert.ok(
      code.includes("'" + name + "'") || code.includes('`' + name + '`'),
      name + ' is no longer used by the pipeline',
    )
    assert.ok(made.has(name), name)
  }
  assert.match(
    fs.readFileSync(
      path.join(root, '.github', 'PULL_REQUEST_TEMPLATE.md'),
      'utf8',
    ),
    /node cli\.mjs check --changed --live/,
  )
})
