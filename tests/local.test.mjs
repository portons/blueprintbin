import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
const dir = fs.mkdtempSync(join(tmpdir(), 'blueprintbin-test-'))
process.env.BLUEPRINTBIN_DATA = dir
const { library, markdown, prompt, search, resolveItem, implId, NO_COPY } =
  await import('../lib/catalog.mjs')
const { inspect, generate, parse, facts, excerpts } =
  await import('../lib/research.mjs')
const { server, checkWatched } = await import('../server.mjs')
const app = server()
await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
after(() => {
  app.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
const origin = 'http://127.0.0.1:' + app.address().port
const post = (route, data, headers = {}) =>
  fetch(origin + '/api/' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(data),
  })
const seed = library()

test('Every seed has pinned evidence, valid pack membership and a research handoff', () => {
  assert.ok(seed.specs.length >= 29)
  assert.ok(new Set(seed.specs.map((s) => s.repo)).size >= 27)
  const ids = new Set(seed.specs.map((s) => s.id))
  assert.equal(ids.size, seed.specs.length)
  for (const s of seed.specs) {
    assert.match(s.sha, /^[0-9a-f]{40}$/)
    assert.ok(s.evidence.length >= 2)
    const full = prompt(s, seed, 'Implement')
    assert.ok(full.includes(NO_COPY))
    for (const field of [
      'mechanism',
      'integration',
      'contract',
      'fixture',
      'cost',
      'risks',
      'test',
    ])
      assert.ok(s[field] && full.includes(s[field]), s.id + ' ' + field)
    for (const ref of s.evidence)
      // Links carry the path as a URL does: a folder name may hold a space.
      assert.ok(
        full.includes(
          ref.path.split('/').map(encodeURIComponent).join('/') +
            '#L' +
            ref.start +
            '-L' +
            ref.end,
        ),
        s.id + ' ' + ref.path,
      )
    assert.ok(markdown(s, seed).includes(s.repo + '/blob/' + s.sha + '/'))
  }
  for (const pack of seed.packs) {
    const output = prompt(pack, seed)
    assert.match(output, /Do not edit files/)
    for (const id of pack.ids) {
      assert.ok(resolveItem(seed, id), id)
      assert.ok(output.includes(resolveItem(seed, id).sha))
    }
  }
})
test('Techniques own their implementations, licenses and cited blobs', () => {
  assert.equal(
    seed.techniques.reduce((n, t) => n + t.implementations.length, 0),
    seed.specs.length,
  )
  for (const t of seed.techniques) {
    assert.ok(t.title && t.category && t.summary, t.id)
    for (const id of t.implementations) {
      const s = seed.specs.find((x) => x.id === id)
      assert.equal(s.technique, t.id)
      assert.ok(s.id.startsWith(implId(t.id, s.repo)), s.id)
      assert.equal(resolveItem(seed, id), s)
      assert.ok(s.license === null || typeof s.license === 'string')
      for (const ref of s.evidence)
        assert.match(s.blobs[ref.path], /^[0-9a-f]{40}$/, id)
    }
    assert.equal(resolveItem(seed, t.id).id, t.implementations[0])
  }
})
test('Every technique serves a goal, and every goal is in the taxonomy', () => {
  assert.equal(seed.goals.length, 21)
  const listed = new Map(
    seed.goals.flatMap((g) => g.techniques.map((t) => [t.id, g.id])),
  )
  for (const g of seed.goals) assert.match(g.title, /^I want to /)
  for (const t of seed.techniques) {
    assert.equal(listed.get(t.id), t.goal, t.id)
    for (const id of t.implementations)
      assert.equal(seed.specs.find((s) => s.id === id).goal, t.goal)
  }
  // Two approaches from one repository to one technique keep separate names.
  const clouds = seed.techniques.find((t) => t.id === 'volumetric-clouds')
  assert.deepEqual([...clouds.implementations].sort(), [
    'volumetric-clouds--corporateshark-lightweightvk-ai',
    'volumetric-clouds--lovisdotio-cloud-lab',
    'volumetric-clouds--samg-coder-solstice',
    'volumetric-clouds--samg-coder-solstice--moving-cloud-shadows',
  ])
  assert.match(
    markdown(resolveItem(seed, 'ocean-waves'), seed),
    /^# Ocean waves · FFT ocean waves\n/,
  )
})
test('The gallery serves each guide its own picture, and none for a guide that waits for one', async () => {
  const kinds = {
    jpg: ['image/jpeg', 'ffd8'],
    png: ['image/png', '8950'],
    webp: ['image/webp', '5249'],
  }
  const shown = seed.specs.filter((s) => s.thumb)
  const hashes = new Set()
  for (const s of shown) {
    const r = await fetch(origin + '/thumbs/' + s.id + '.' + s.thumb)
    assert.equal(r.status, 200, s.id)
    assert.equal(r.headers.get('content-type'), kinds[s.thumb][0])
    const bytes = Buffer.from(await r.arrayBuffer())
    assert.equal(bytes.subarray(0, 2).toString('hex'), kinds[s.thumb][1])
    hashes.add(createHash('sha256').update(bytes).digest('hex'))
  }
  assert.equal(hashes.size, shown.length)
  // A pipeline guide is proposed before it has a picture. Its card lists the
  // files it cites instead.
  for (const s of seed.specs.filter((s) => !s.thumb))
    assert.equal(
      (await fetch(origin + '/thumbs/' + s.id + '.jpg')).status,
      404,
      s.id,
    )
})
test('The page is served every icon it links to, and the manifest every icon it lists', async () => {
  const page = await (await fetch(origin + '/')).text()
  const links = [
    ...page.matchAll(
      /<link\s+rel="(icon|apple-touch-icon|manifest)"\s+href="([^"]+)"/g,
    ),
  ].map((m) => m[2])
  assert.deepEqual(links, [
    '/favicon.ico',
    '/icon.svg',
    '/apple-touch-icon.png',
    '/manifest.webmanifest',
  ])
  const manifest = await (await fetch(origin + '/manifest.webmanifest')).json()
  const starts = { png: '89504e47', ico: '00000100', svg: '3c737667' }
  for (const href of [...links, ...manifest.icons.map((i) => i.src)]) {
    if (href.endsWith('.webmanifest')) continue
    const r = await fetch(origin + href)
    assert.equal(r.status, 200, href)
    assert.equal(
      Buffer.from(await r.arrayBuffer())
        .subarray(0, 4)
        .toString('hex'),
      starts[href.split('.').pop()],
      href,
    )
  }
  // The share picture is the size the page's tags say it is.
  const social = fs.readFileSync(
    new URL('../public/social.png', import.meta.url),
  )
  assert.deepEqual(
    [social.readUInt32BE(16), social.readUInt32BE(20)],
    [1200, 630],
  )
})
test('Cited lines are served for permissive sources only', async (t) => {
  const river = seed.specs.find((s) => s.variant === 'Shallow river flow')
  // The same guide without a license. A real unlicensed guide would stop
  // fitting on the day its repository adds one.
  const clouds = { ...river, id: river.id + '--unlicensed', license: null }
  assert.equal(river.license, 'MIT')
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return new Response(
      Array.from({ length: 400 }, (_, i) => 'line ' + (i + 1)).join('\n'),
    )
  })
  const ranges = await excerpts(river)
  assert.equal(ranges.length, river.evidence.length)
  assert.deepEqual(ranges[0].lines[0], [
    river.evidence[0].start,
    'line ' + river.evidence[0].start,
  ])
  assert.equal(ranges[0].lines.length, ranges[0].end - ranges[0].start + 1)
  await excerpts(river)
  assert.equal(calls, 1)
  await assert.rejects(excerpts(clouds), /permissively licensed/)
})
test('Language selection changes the target, retaining the original reference', () => {
  const river = search(seed.specs, 'shallow river flow')[0]
  const p = prompt(river, seed, 'Implement', 'Zig + Vulkan')
  assert.match(p, /Target Zig \+ Vulkan/)
  assert.match(p, /smartcore-monsoon/)
  assert.throws(() => prompt(river, seed, 'unknown'))
})
test('Repository, folder, demo and single-file URLs resolve. Foreign URLs fail.', async () => {
  assert.equal(parse('team/world.git').repo, 'team/world')
  assert.equal(parse('https://team.github.io/world/').repo, 'team/world')
  assert.deepEqual(parse('https://github.com/team/world/tree/dev/src/ocean'), {
    repo: 'team/world',
    ref: 'dev',
    path: 'src/ocean',
  })
  assert.equal(
    parse('https://github.com/team/world/blob/main/A%20B.rs#L27').path,
    'A B.rs',
  )
  await assert.rejects(inspect('https://example.org/team/world'))
  assert.equal((await inspect('lovisdotio/cloud-lab')).saved, true)
  assert.equal(
    facts({ path: 'o.odin', text: '\nrender :: proc() {}' }).names[0].line,
    2,
  )
})
test('Server rejects cross-origin writes, bad packs and unknown scan keys', async () => {
  assert.equal(
    (
      await post(
        'like',
        { id: seed.specs[0].id },
        { origin: 'https://example.org' },
      )
    ).status,
    403,
  )
  assert.equal(
    (await post('pack', { title: 'Bad', ids: ['wrong'] })).status,
    400,
  )
  assert.equal((await post('generate', { key: 'wrong', index: 0 })).status, 400)
  assert.deepEqual(library().likes, [])
})
test('A fresh revision can be mapped, watched and sent to a local Codex test double', async (t) => {
  const sha = 'a'.repeat(40),
    repo = 'team/ocean'
  const paths = [
    'docs/water.rs',
    'demo/water.html',
    'water.png',
    'src/water.uncommon',
    'tests/water.rs',
    'src/sky.rs',
  ]
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('raw.githubusercontent.com/'))
      return new Response('use std::math;\npub fn water() {}')
    if (url.includes('/git/trees/'))
      return Response.json({
        tree: paths.map((path) => ({ type: 'blob', path, size: 102 })),
      })
    if (url.includes('/commits/')) return Response.json({ sha })
    return Response.json({ full_name: repo, default_branch: 'main' })
  })
  const scan = await inspect(repo, 'water', true)
  assert.deepEqual(scan.groups[0].files, [
    'src/water.uncommon',
    'tests/water.rs',
  ])
  const input = {
    key: scan.key,
    index: 0,
    selected: ['src/water.uncommon'],
    focus: 'Refraction',
  }
  await assert.rejects(generate({ ...input, selected: ['../escape'] }))
  const note = await generate(input)
  assert.equal(note.files[0], 'src/water.uncommon#L2')
  await generate(input)
  assert.equal(library().specs.length, seed.specs.length + 1)
  const previous = process.env.PATH
  fs.writeFileSync(
    join(dir, 'codex'),
    `#!/usr/bin/env node
 const fs=require('node:fs'),args=process.argv
 const dest=args[args.indexOf('-o')+1]
 const schema=JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema')+1]))
 if (!schema.required.includes('steps')||!args.includes('read-only')||!fs.readFileSync(0,'utf8').includes('pub fn water'))process.exit(1)
 const guide=${JSON.stringify(seed.specs[1])}
 guide.title='Water draft'
 guide.evidence=[{path:'src/water.uncommon',symbol:'std',start:1,end:1},{path:'src/water.uncommon',symbol:'water',start:2,end:2}]
 fs.writeFileSync(dest,JSON.stringify(guide))
 `,
    { mode: 0o700 },
  )
  process.env.PATH = dir + ':' + previous
  try {
    const ai = await generate({ ...input, ai: true })
    assert.equal(ai.status, 'AI draft')
    assert.equal(ai.title, 'Water draft')
    assert.notEqual(ai.id, note.id)
  } finally {
    process.env.PATH = previous
  }
  t.mock.restoreAll()
  assert.ok((await post('watch', { id: note.id, hours: 1 })).ok)
  await checkWatched()
  assert.equal(library().watches[0].latest, sha)
  const pack = await (
    await post('pack', { title: 'Test', ids: [note.id] })
  ).json()
  assert.equal((await post('remove', { id: note.id })).status, 400)
  assert.ok((await post('remove', { id: pack.id })).ok)
  assert.ok((await post('remove', { id: note.id })).ok)
  assert.ok((await post('remove', { id: library().specs[0].id })).ok)
  assert.deepEqual(library().watches, [])
})

test('Reject cursory, ungrounded or repeated text and preserve distant line numbers', async () => {
  const { validateGuide, excerpt } = await import('../lib/guide.mjs')
  const file = excerpt(
    {
      path: 'water.rs',
      text: 'padding line\n'.repeat(8000) + 'fn refraction() {}\nfn water() {}',
    },
    'refraction',
  )
  assert.equal(file.partial, true)
  const guide = {
    ...seed.specs[1],
    evidence: [
      { path: file.path, symbol: 'refraction', start: 8001, end: 8001 },
      { path: file.path, symbol: 'water', start: 8002, end: 8002 },
    ],
  }
  assert.equal(validateGuide(guide, [file]).files[0], 'water.rs#L8001-L8001')
  for (const bad of [
    { fixture: 'See repo' },
    { integration: guide.cost },
    { evidence: [] },
    {
      evidence: [
        { ...guide.evidence[0], symbol: 'Missing' },
        guide.evidence[1],
      ],
    },
  ]) {
    assert.throws(
      () => validateGuide({ ...guide, ...bad }, [file]),
      /Guide incomplete/,
    )
  }
})
