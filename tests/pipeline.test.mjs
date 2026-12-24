// The pipeline against a fake GitHub and a scripted model. No network.
import { fixture } from './fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
const home = fs.mkdtempSync(join(tmpdir(), 'blueprintbin-pipeline-'))
process.env.BLUEPRINTBIN_DATA = join(home, 'data')
process.env.BLUEPRINTBIN_CONTENT = join(home, 'content')
fs.cpSync(fixture, process.env.BLUEPRINTBIN_CONTENT, { recursive: true })
const { readContent, invalidate, library } = await import('../lib/catalog.mjs')
const { memoryStore, repoKey, subKey } = await import('../pipeline/store.mjs')
const { createContext, tick, runRepo } = await import('../pipeline/run.mjs')
const { BudgetError } = await import('../pipeline/models.mjs')
const { claude } = await import('../pipeline/node.mjs')
const { discover, sight, answer } = await import('../pipeline/feeds.mjs')
const { triage } = await import('../pipeline/triage.mjs')
const { settle, taxonomy, survey } = await import('../pipeline/map.mjs')
const { unwritten } = await import('../pipeline/scan.mjs')
const { excerpt } = await import('../lib/guide.mjs')
const { overlap, tally } = await import('../pipeline/verify.mjs')
const { mend } = await import('../pipeline/draft.mjs')
const { refresh, locate } = await import('../pipeline/refresh.mjs')
const { settleProposal } = await import('../pipeline/propose.mjs')
const { removal, optedOut, TOPIC } = await import('../pipeline/optout.mjs')
const { digest } = await import('../pipeline/digest.mjs')
const { repoLinks } = await import('../pipeline/github.mjs')
const { fsStore, apply, illustrate, keep } =
  await import('../pipeline/node.mjs')
const { markdown: upkeepReport } = await import('../pipeline/upkeep.mjs')
const seed = readContent()
const sha1 = (t) => createHash('sha1').update(t).digest('hex')
const now = Date.parse('2026-12-13T12:00:00Z')
const source = [
  '// Gerstner swell bank',
  'const WAVE_COUNT = 6',
  'fn swell_height(p: vec2f, t: f32) -> f32 {',
  '  var h = 0.0;',
  '  for (var i = 0; i < WAVE_COUNT; i++) { h += amp(i) * sin(dot(dir(i), p) * freq(i) + t * speed(i)); }',
  '  return h;',
  '}',
  'fn swell_normal(p: vec2f, t: f32) -> vec3f {',
  '  let e = 0.05;',
  '  return normalize(vec3f(swell_height(p - vec2f(e, 0.0), t) - swell_height(p + vec2f(e, 0.0), t), 2.0 * e, 0.0));',
  '}',
].join('\n')
// A GitHub small enough to hold in one object. repos[name] = { meta, head, files }
function world(repos, extra = {}) {
  const calls = []
  const meta = (name, r) => ({
    full_name: name,
    description: r.description ?? 'A WebGPU ocean renderer for games',
    topics: r.topics ?? ['webgpu', 'gamedev'],
    language: r.language ?? 'WGSL',
    stargazers_count: r.stars ?? 420,
    fork: !!r.fork,
    archived: !!r.archived,
    private: false,
    size: r.size ?? 900,
    license: r.license === undefined ? { spdx_id: 'MIT' } : r.license,
    default_branch: 'main',
    pushed_at: '2026-12-12T00:00:00Z',
    created_at: '2026-11-01T00:00:00Z',
    html_url: 'https://github.com/' + name,
  })
  const find = (name) =>
    Object.entries(repos).find(([k]) => k.toLowerCase() === name.toLowerCase())
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url))
    calls.push((init.method || 'GET') + ' ' + u.host + u.pathname)
    const json = (v, status = 200) => Response.json(v, { status })
    if (u.host === 'raw.githubusercontent.com') {
      if (extra.rawDown) return new Response('', { status: 503 })
      const [, owner, name, sha, ...rest] = u.pathname.split('/')
      const hit = find(owner + '/' + name)
      const text =
        hit?.[1].at?.[sha]?.[decodeURIComponent(rest.join('/'))] ??
        (hit?.[1].head === sha
          ? hit[1].files[decodeURIComponent(rest.join('/'))]
          : undefined)
      return text == null
        ? new Response('', { status: 404 })
        : new Response(text)
    }
    if (u.host === 'hn.algolia.com')
      return extra.hnDown ? json({}, 503) : json({ hits: extra.hn || [] })
    if (u.host === 'www.reddit.com') return new Response('', { status: 403 })
    if (u.host !== 'api.github.com') {
      if (extra.other) return extra.other(u, init)
      throw Error('unexpected host ' + u.host)
    }
    if (extra.github) {
      const r = await extra.github(u, init)
      if (r) return r
    }
    if (u.pathname === '/search/repositories')
      return json({
        items: Object.entries(repos)
          .filter(([, r]) => r.searchable)
          .map(([n, r]) => meta(n, r)),
      })
    let m = u.pathname.match(/^\/users\/([^/]+)\/repos$/)
    if (m)
      return json(
        Object.entries(repos)
          .filter(([n]) => n.toLowerCase().startsWith(m[1].toLowerCase() + '/'))
          .map(([n, r]) => meta(n, r)),
      )
    m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/)
    if (!m) return json({}, 404)
    const hit = find(m[1])
    if (!hit || hit[1].gone) return json({ message: 'Not Found' }, 404)
    const [name, r] = hit
    const rest = m[2] || ''
    if (!rest) return json(meta(name, r))
    if (rest.startsWith('/commits/')) return json({ sha: r.head })
    if (rest.startsWith('/git/trees/'))
      return json({
        tree: Object.entries(r.files).map(([path, text]) => ({
          type: 'blob',
          mode: '100644',
          path,
          size: text.length,
          sha: sha1(text),
        })),
      })
    if (rest === '/readme')
      return json({
        encoding: 'base64',
        content: Buffer.from(r.readme || '# ' + name).toString('base64'),
      })
    if (rest.startsWith('/contents/')) {
      const text = r.files[decodeURIComponent(rest.slice(10))]
      return text == null
        ? json({ message: 'Not Found' }, 404)
        : json({ sha: sha1(text) })
    }
    if (rest === '/issues') return json(r.issues || [])
    return json({}, 404)
  }
  return { fetch, calls }
}
// Prose long enough for the guide checks, taken from a reviewed guide.
const prose = seed.specs.find((s) => s.variant === 'Shallow river flow')
const guideFor = (path, more = {}) => ({
  title: 'Gerstner swell bank',
  summary:
    'Sum six directional sine swells into one height field and its normal.',
  needs: prose.needs,
  mechanism: prose.mechanism,
  contract: prose.contract,
  steps: prose.steps,
  integration: prose.integration,
  cost: prose.cost,
  risks: prose.risks,
  fixture: prose.fixture,
  test: prose.test,
  evidence: [
    { path, start: 2, end: 7, symbol: 'swell_height' },
    { path, start: 8, end: 11, symbol: 'swell_normal' },
  ],
  ...more,
})
const claims = (n, verdict = 'supported') =>
  Array.from({ length: n }, (_, i) => ({
    section: 'mechanism',
    claim: 'Claim ' + i,
    verdict,
    path: verdict === 'unsupported' ? '' : 'src/swell.wgsl',
    start: verdict === 'unsupported' ? 0 : 3,
    end: verdict === 'unsupported' ? 0 : 6,
    note: 'n',
  }))
function context({
  repos,
  script,
  store = memoryStore(),
  file = {},
  extra,
  env = {},
}) {
  const w = world(repos, extra)
  const asked = []
  const ctx = createContext({
    env: {
      BLUEPRINTBIN_PROVIDER: 'fake',
      BLUEPRINTBIN_GITHUB_TOKEN: 't',
      ...env,
    },
    file,
    store,
    catalog: async () => {
      invalidate()
      return { ...readContent(), style: 'Style.' }
    },
    providers: {
      fake: async (req) => {
        asked.push(req.name)
        return {
          text: JSON.stringify(await script(req)),
          usage: { in: 1000, out: 200 },
        }
      },
    },
    fetch: w.fetch,
    now: () => now,
  })
  return { ctx, asked, calls: w.calls, store }
}
const ocean = (more = {}) => ({
  head: 'c'.repeat(40),
  files: { 'src/swell.wgsl': source, 'README.md': 'docs' },
  searchable: true,
  ...more,
})

test('GitHub links are read out of free text', () => {
  assert.deepEqual(
    repoLinks(
      'see https://github.com/Team/Ocean.git and github.com/team/ocean/tree/main, also https://github.com/topics/webgpu',
    ),
    ['Team/Ocean'],
  )
})
test('Feeds record sightings once, baseline curated lists, and survive a failing feed', async () => {
  const { ctx, store } = context({
    repos: {
      'team/ocean': ocean(),
      'lists/awesome': {
        head: 'a'.repeat(40),
        files: {},
        readme: '[one](https://github.com/team/ocean)',
      },
    },
    file: {
      awesome: ['lists/awesome'],
      searches: ['topic:webgpu'],
      follow: [],
    },
    extra: {
      hn: [
        {
          objectID: '7',
          title: 'Show HN: tide',
          url: 'https://github.com/solo/tide',
        },
      ],
    },
    script: () => ({}),
  })
  let r = await discover(ctx)
  assert.equal(r.search.added, 1)
  assert.equal(r.hn.added, 1)
  assert.equal(r.awesome.found, 0)
  assert.match(r.reddit.error, /403/)
  assert.equal((await store.get(repoKey('team/ocean'))).state, 'discovered')
  r = await discover(ctx, ['search'])
  assert.equal(r.search.added, 0)
  assert.equal((await store.get(repoKey('team/ocean'))).feeds.length, 1)
  // A link added to a curated list after the baseline is a sighting.
  await store.put('feed/awesome/lists/awesome', { repos: [] })
  r = await discover(ctx, ['awesome'])
  assert.equal(r.awesome.found, 1)
})
test('Triage scores live repositories and turns the rest away with a reason', async () => {
  const repos = {
    'team/ocean': ocean(),
    'team/forked': ocean({ fork: true }),
    'team/quiet': ocean({ topics: [TOPIC, 'gamedev'] }),
    'team/ledger': ocean({
      description: 'Accounting exports',
      topics: ['finance'],
      language: 'Python',
    }),
    'team/closed': ocean({ license: null }),
    'SamG-Coder/smartcore-monsoon': ocean(),
  }
  const { ctx, store } = context({
    repos,
    script: () => ({}),
    file: { licenses: ['MIT'] },
  })
  for (const repo of [...Object.keys(repos), 'team/vanished'])
    await sight(ctx, { repo, feed: 'search', url: 'u' })
  await store.put('demand/ocean-renderer', { term: 'ocean renderer', count: 3 })
  const r = await triage(ctx)
  assert.deepEqual(r, { triaged: 1, rejected: 6 })
  const state = async (n) => {
    const x = await store.get(repoKey(n))
    return x.reason || x.state
  }
  assert.equal(await state('team/forked'), 'fork')
  assert.equal(await state('team/quiet'), 'opted out')
  assert.equal(await state('team/ledger'), 'off topic')
  assert.equal(await state('team/closed'), 'license not allowed by policy')
  assert.equal(await state('team/vanished'), 'gone')
  assert.equal(await state('SamG-Coder/smartcore-monsoon'), 'in catalog')
  const row = await store.get(repoKey('team/ocean'))
  assert.equal(row.state, 'triaged')
  assert.equal(row.parts.demand, 2)
  assert.ok(row.score > 0)
})
test('A repository nobody noticed waits, and proof of traction lets it in', async () => {
  const few = () => ocean({ stars: 4 })
  const { ctx, store } = context({
    repos: {
      'solo/quiet': few(),
      'solo/frontpage': few(),
      'solo/faint': few(),
      'solo/listed': few(),
      'solo/starred': ocean({ stars: 20 }),
    },
    script: () => ({}),
  })
  await sight(ctx, { repo: 'solo/quiet', feed: 'authors', url: 'u' })
  await sight(ctx, { repo: 'solo/starred', feed: 'search', url: 'u' })
  await sight(ctx, {
    repo: 'solo/frontpage',
    feed: 'hn',
    url: 'h',
    evidence: { type: 'hn', value: 85, url: 'h' },
  })
  await sight(ctx, {
    repo: 'solo/faint',
    feed: 'hn',
    url: 'f',
    evidence: { type: 'hn', value: 3, url: 'f' },
  })
  await sight(ctx, {
    repo: 'solo/listed',
    feed: 'awesome',
    url: 'l',
    evidence: { type: 'curated', url: 'l', note: 'lists/awesome' },
  })
  assert.deepEqual(await triage(ctx), { triaged: 3, rejected: 2 })
  const row = (n) => store.get(repoKey(n))
  assert.equal((await row('solo/quiet')).reason, 'no traction yet')
  assert.equal((await row('solo/faint')).reason, 'no traction yet')
  assert.deepEqual(
    (await row('solo/frontpage')).traction.map((t) => t.text),
    ['Hacker News post with 85 points'],
  )
  assert.deepEqual(
    (await row('solo/listed')).traction.map((t) => t.text),
    ['listed by lists/awesome'],
  )
  assert.deepEqual(
    (await row('solo/starred')).traction.map((t) => t.text),
    ['20 stars'],
  )
  // The same quiet repository, after a post about it travels.
  await sight(ctx, {
    repo: 'solo/quiet',
    feed: 'x',
    url: 'x1',
    evidence: { type: 'x', value: 240, url: 'x1', note: '@dev' },
  })
  assert.equal((await row('solo/quiet')).state, 'discovered')
  await triage(ctx)
  assert.equal((await row('solo/quiet')).state, 'triaged')
  assert.deepEqual(
    (await row('solo/quiet')).traction.map((t) => t.text),
    ['X post with 240 likes'],
  )
  // Seen again with nothing new, it stays turned away until two weeks pass.
  await sight(ctx, { repo: 'solo/faint', feed: 'search', url: 's' })
  assert.equal((await row('solo/faint')).state, 'rejected')
  // A lower star bar lets it back in the next time it is seen.
  ctx.cfg.traction = { ...ctx.cfg.traction, stars: 4 }
  await sight(ctx, { repo: 'solo/faint', feed: 'search', url: 's' })
  assert.equal((await row('solo/faint')).state, 'discovered')
  await triage(ctx)
  assert.deepEqual(
    (await row('solo/faint')).traction.map((t) => t.text),
    ['4 stars'],
  )
})
test('An author a maintainer vouches for gets in whatever the stars', async () => {
  const { ctx, store } = context({
    repos: {
      'Maker/tiny': ocean({ stars: 0 }),
      'other/tiny': ocean({ stars: 0 }),
    },
    script: () => ({}),
  })
  ctx.cfg.vouch = ['maker']
  await sight(ctx, { repo: 'Maker/tiny', feed: 'search', url: 'u' })
  await sight(ctx, { repo: 'other/tiny', feed: 'search', url: 'u' })
  await triage(ctx)
  assert.deepEqual(
    (await store.get(repoKey('Maker/tiny'))).traction.map((t) => t.type),
    ['vouched'],
  )
  assert.equal(
    (await store.get(repoKey('other/tiny'))).reason,
    'no traction yet',
  )
})
test('Triage looks for a Hacker News post about a repository nobody else vouched for', async () => {
  const { ctx, store } = context({
    repos: {
      'solo/posted': ocean({ stars: 9 }),
      'solo/unposted': ocean({ stars: 9 }),
    },
    extra: {
      hn: [
        {
          objectID: '41',
          title: 'Ocean in WebGPU',
          points: 212,
          url: 'https://github.com/solo/posted',
        },
        {
          objectID: '42',
          title: 'Someone else',
          points: 900,
          url: 'https://github.com/solo/posted-too',
        },
        {
          objectID: '43',
          title: 'Barely seen',
          points: 4,
          url: 'https://github.com/solo/unposted',
        },
      ],
    },
    script: () => ({}),
  })
  await sight(ctx, { repo: 'solo/posted', feed: 'search', url: 'u' })
  await sight(ctx, { repo: 'solo/unposted', feed: 'search', url: 'u' })
  assert.deepEqual(await triage(ctx), { triaged: 1, rejected: 1 })
  assert.deepEqual(
    (await store.get(repoKey('solo/posted'))).traction.map((t) => [
      t.text,
      t.url,
    ]),
    [
      [
        'Hacker News post with 212 points',
        'https://news.ycombinator.com/item?id=41',
      ],
    ],
  )
  assert.equal(
    (await store.get(repoKey('solo/unposted'))).reason,
    'no traction yet',
  )
})
test('A traction search that fails leaves the repository waiting, never turned away', async () => {
  const extra = { hnDown: true }
  const { ctx, store, calls } = context({
    repos: {
      'solo/first': ocean({ stars: 9 }),
      'solo/second': ocean({ stars: 9 }),
      'solo/starred': ocean({ stars: 900 }),
    },
    extra,
    script: () => ({}),
  })
  for (const repo of ['solo/first', 'solo/second', 'solo/starred'])
    await sight(ctx, { repo, feed: 'search', url: 'u' })
  assert.deepEqual(await triage(ctx), { triaged: 1, rejected: 0, waiting: 2 })
  // The search that was down was asked once, not once per repository.
  assert.equal(calls.filter((c) => c.includes('hn.algolia.com')).length, 1)
  const first = await store.get(repoKey('solo/first'))
  assert.equal(first.state, 'discovered')
  assert.match(first.waiting, /traction not checked: Hacker News search 503/)
  // The search is back and finds nothing: now it is fair to say so.
  extra.hnDown = false
  assert.deepEqual(await triage(ctx), { triaged: 0, rejected: 2 })
  assert.equal(
    (await store.get(repoKey('solo/first'))).reason,
    'no traction yet',
  )
})
test('Issue forms feed the pipeline: a suggestion carries its lead, a request becomes demand', async () => {
  const form = (o) =>
    Object.entries(o)
      .map(([k, v]) => '### ' + k + '\n\n' + (v || '_No response_'))
      .join('\n\n')
  assert.equal(answer(form({ A: 'one\ntwo', B: '' }), 'A'), 'one two')
  assert.equal(answer(form({ A: 'one', B: '' }), 'B'), '')
  assert.equal(answer('free text, no form', 'A'), '')
  const goal = seed.goals.find((g) => g.id === 'add-water')
  const issues = (u) => {
    const label = u.searchParams.get('labels')
    if (!u.pathname.endsWith('/issues')) return null
    return Response.json(
      label === 'suggest-repo'
        ? [
            {
              number: 3,
              title: 'Suggest: tide',
              html_url: 'https://github.com/acme/blueprintbin/issues/3',
              labels: [{ name: 'suggest-repo' }],
              // A link in another answer is not the repository being suggested.
              body: form({
                Repository: 'https://github.com/team/ocean',
                'Which part is worth a guide?':
                  'The swell bank in src/swell.wgsl',
                'What does it help someone build?': goal.title,
                'Where did people notice it?':
                  'https://github.com/other/thread',
                'How do you know it?': 'I wrote it',
              }),
            },
            {
              number: 4,
              title: 'Suggest: https://github.com/solo/tide',
              html_url: 'https://github.com/acme/blueprintbin/issues/4',
              labels: [{ name: 'suggest-repo' }, { name: 'vouched' }],
              body: 'Written before the form existed.',
            },
          ]
        : label === 'request-technique'
          ? [
              {
                number: 5,
                title: 'Technique: foot IK',
                html_url: 'https://github.com/acme/blueprintbin/issues/5',
                labels: [{ name: 'request-technique' }],
                body: form({
                  'What should the guide explain?':
                    'Foot placement IK on slopes',
                  'What does it help someone build?':
                    'I want to animate characters and creatures',
                  'What are you building, and where does it get hard?':
                    'A hiking game.',
                  'Where have you seen it done well?':
                    'https://github.com/team/walker does it',
                }),
              },
            ]
          : [],
    )
  }
  const { ctx, store } = context({
    repos: { 'acme/blueprintbin': { head: 'a'.repeat(40), files: {} } },
    file: { repo: 'acme/blueprintbin', searches: [], awesome: [], follow: [] },
    extra: { github: issues },
    script: () => ({}),
  })
  let r = await discover(ctx, ['suggestions', 'requests'])
  assert.deepEqual([r.suggestions.found, r.requests.found], [2, 1])
  const lead = await store.get(repoKey('team/ocean'))
  assert.equal(lead.feeds[0].note, 'The swell bank in src/swell.wgsl')
  assert.deepEqual(
    [lead.hints[0].title, lead.hints[0].goal, lead.hints[0].why],
    [
      'The swell bank in src/swell.wgsl',
      'add-water',
      'Suggested by a person in an issue.',
    ],
  )
  assert.equal(await store.get(repoKey('other/thread')), null)
  assert.equal(
    (await store.get(repoKey('solo/tide'))).evidence[0].type,
    'vouched',
  )
  assert.equal(
    (await store.get(repoKey('team/walker'))).feeds[0].note,
    'foot placement ik on slopes',
  )
  // A request counts once however often the feed runs.
  await discover(ctx, ['requests'])
  assert.deepEqual(
    await store
      .get('demand/foot-placement-ik-on-slopes')
      .then((d) => [d.term, d.count, d.issues]),
    ['foot placement ik on slopes', 5, [5]],
  )
})
test('The X feed keeps the posts people liked and the repositories they link', async () => {
  const asked = []
  const { ctx, store } = context({
    repos: {},
    script: () => ({}),
    env: { X_BEARER_TOKEN: 'x-test' },
    file: { xQueries: ['webgpu url:github.com'] },
    extra: {
      other: (u, init) => {
        asked.push([
          u.host + u.pathname,
          u.searchParams.get('query'),
          init.headers.Authorization,
        ])
        return Response.json({
          data: [
            {
              id: '11',
              author_id: '9',
              public_metrics: { like_count: 300 },
              entities: {
                urls: [{ expanded_url: 'https://github.com/solo/loud' }],
              },
            },
            {
              id: '12',
              author_id: '9',
              public_metrics: { like_count: 5 },
              entities: {
                urls: [{ expanded_url: 'https://github.com/solo/hush' }],
              },
            },
          ],
          includes: { users: [{ id: '9', username: 'dev' }] },
        })
      },
    },
  })
  const r = await discover(ctx, ['x'])
  assert.deepEqual([r.x.found, r.x.added], [1, 1])
  assert.deepEqual(asked, [
    [
      'api.x.com/2/tweets/search/recent',
      'webgpu url:github.com',
      'Bearer x-test',
    ],
  ])
  assert.deepEqual(
    (await store.get(repoKey('solo/loud'))).evidence.map(({ at, ...e }) => e),
    [
      {
        type: 'x',
        value: 300,
        url: 'https://x.com/dev/status/11',
        note: '@dev',
      },
    ],
  )
  assert.equal(await store.get(repoKey('solo/hush')), null)
  // Without a token the feed stays silent instead of failing.
  const off = context({ repos: {}, script: () => ({}) })
  assert.deepEqual((await discover(off.ctx, ['x'])).x, {
    at: new Date(now).toISOString(),
    found: 0,
    added: 0,
  })
})
test('A map answer is placed in the taxonomy and cut down to what the tree backs up', () => {
  const sub = (o) => ({
    category: 'Water',
    summary: 's',
    files: ['src/swell.wgsl'],
    technique: '',
    variant: '',
    goal: '',
    verdict: 'new_technique',
    notability: 8,
    reason: 'r',
    ...o,
  })
  const out = settle(
    {
      subsystems: [
        sub({
          title: 'Gerstner swell bank',
          variant: 'Six-sine swell sum',
          goal: 'add-water',
          files: ['src/swell.wgsl', 'src/invented.wgsl'],
          symbols: ['swell_height@L3', 'swell_normal', 'amp()', 'not a name'],
        }),
        sub({
          title: 'Whatever',
          technique: 'ocean-waves',
          variant: 'Spectral ocean',
          goal: 'camera',
          notability: 7,
        }),
        sub({
          title: 'Quest system',
          technique: 'quest-system',
          variant: 'Voxel buoyancy',
        }),
        sub({ title: 'Made up', files: ['nope.rs'], notability: 9 }),
        sub({
          title: 'Build script',
          category: 'Nonsense',
          technique: 'not-an-id',
          goal: 'not-a-goal',
          notability: 3,
        }),
      ],
    },
    [{ path: 'src/swell.wgsl' }],
    taxonomy(seed.goals),
    seed.goals.map((g) => g.id),
    seed.techniques.map((t) => t.id),
  )
  // Identifiers are kept as bare names, however the model wrote them.
  assert.deepEqual(out[0].symbols, ['swell_height', 'swell_normal', 'amp'])
  assert.deepEqual(
    out.map((s) => [s.slug, s.technique, s.goal, s.verdict, s.files.length]),
    [
      // Not in the taxonomy: a new technique under the goal the model named.
      [
        'six-sine-swell-sum',
        'gerstner-swell-bank',
        'add-water',
        'new_technique',
        1,
      ],
      // In the taxonomy with guides: another implementation, goal from the taxonomy.
      ['spectral-ocean', 'ocean-waves', 'add-water', 'new_implementation', 1],
      // In the taxonomy without a guide yet: the technique's first.
      [
        'voxel-buoyancy',
        'quest-system',
        'gameplay-systems',
        'new_technique',
        1,
      ],
      ['build-script', 'build-script', '', 'not_notable', 1],
    ],
  )
  assert.equal(out[1].title, 'Ocean waves')
  assert.equal(out[1].variant, 'Spectral ocean')
  assert.equal(out[3].category, 'Engineering')
})
test('Copied source is measured, prose that only names identifiers is not', () => {
  const files = [{ path: 'a', text: source }]
  assert.ok(
    overlap(
      {
        mechanism:
          'It loops: for (var i = 0; i < WAVE_COUNT; i++) { h += amp(i) * sin(dot(dir(i), p) * freq(i) + t * speed(i)); } and returns.',
      },
      files,
    ).run >= 18,
  )
  assert.ok(
    overlap(
      {
        mechanism:
          'swell_height sums WAVE_COUNT sines of dot(dir, p) scaled by freq, and swell_normal differences it at e = 0.05.',
      },
      files,
    ).run < 18,
  )
})
test('An audit only counts support it can point at', () => {
  const excerpts = [
    {
      path: 'src/swell.wgsl',
      rows: source.split('\n').map((l, i) => [i + 1, l]),
    },
  ]
  const t = tally(
    [
      ...claims(6),
      { ...claims(1)[0], path: 'elsewhere.rs' },
      { ...claims(1)[0], start: 90, end: 95 },
      ...claims(1, 'contradicted'),
    ],
    excerpts,
  )
  assert.deepEqual([t.supported, t.unsupported, t.contradicted], [6, 2, 1])
  assert.equal(t.score, 0.6)
  assert.equal(t.flagged.length, 3)
})
test('One repository goes from a link to a reviewed-ready proposal, and acceptance publishes it', async () => {
  let audits = 0
  const { ctx, asked, store } = context({
    repos: { 'team/ocean': ocean() },
    script: ({ name, input }) => {
      if (name === 'subsystem_map') {
        assert.match(input, /src\/swell\.wgsl \(\d+\)/)
        assert.match(input, /swell_height@L3/)
        assert.match(
          input,
          /"id":"ocean-waves","title":"Ocean waves","goal":"add-water","guides":\d+/,
        )
        assert.match(
          input,
          /"id":"quest-system","title":"[^"]+","goal":"gameplay-systems","guides":0/,
        )
        return {
          subsystems: [
            {
              title: 'Gerstner swell bank',
              category: 'Water',
              summary: 'Sums six directional sines.',
              files: ['src/swell.wgsl'],
              technique: '',
              variant: 'Six-sine swell sum',
              goal: 'add-water',
              verdict: 'new_technique',
              notability: 8,
              reason: 'Real parameters.',
            },
            {
              title: 'Glue',
              category: 'Engineering',
              summary: 'x',
              files: ['src/swell.wgsl'],
              technique: '',
              variant: '',
              goal: '',
              verdict: 'not_notable',
              notability: 2,
              reason: 'Boilerplate.',
            },
          ],
        }
      }
      if (name === 'engineering_guide') return guideFor('src/swell.wgsl')
      // The first audit finds a wrong number; the redraft passes.
      if (name === 'claim_audit')
        return {
          claims:
            ++audits === 1
              ? [...claims(7), ...claims(1, 'contradicted')]
              : [...claims(9), ...claims(1, 'unsupported')],
        }
      throw Error('unexpected ' + name)
    },
  })
  const r = await runRepo(ctx, 'team/ocean')
  assert.deepEqual(asked, [
    'subsystem_map',
    'engineering_guide',
    'claim_audit',
    'engineering_guide',
    'claim_audit',
  ])
  assert.equal(r.proposals.length, 1)
  const p = r.proposals[0]
  assert.equal(p.kind, 'new-technique')
  assert.equal(
    p.title,
    'Add Gerstner swell bank · Six-sine swell sum (team/ocean)',
  )
  assert.deepEqual(
    p.files.map((f) => f.path),
    [
      'content/techniques/gerstner-swell-bank/technique.json',
      'content/techniques/gerstner-swell-bank/implementations/team-ocean.json',
      'content/goals.json',
    ],
  )
  assert.equal(JSON.parse(p.files[0].text).goal, 'add-water')
  const impl = JSON.parse(p.files[1].text)
  assert.equal(impl.id, 'gerstner-swell-bank--team-ocean')
  assert.equal(impl.variant, 'Six-sine swell sum')
  assert.equal(impl.origin, 'pipeline')
  assert.equal(impl.license, 'MIT')
  assert.equal(impl.sha, 'c'.repeat(40))
  assert.equal(impl.blobs['src/swell.wgsl'], sha1(source))
  assert.equal(impl.verify.score, 0.9)
  assert.deepEqual(impl.files, [
    'src/swell.wgsl#L2-L7',
    'src/swell.wgsl#L8-L11',
  ])
  assert.ok(
    JSON.parse(p.files[2].text)
      .find((g) => g.id === 'add-water')
      .techniques.some((t) => t.id === 'gerstner-swell-bank'),
  )
  assert.match(p.body, /90% supported/)
  assert.match(p.body, /Draft attempts \| 2/)
  assert.match(p.body, /Traction \| .*420 stars/)
  const sub = await store.get(subKey('team/ocean', 'six-sine-swell-sum'))
  assert.equal(sub.state, 'proposed')
  assert.equal(sub.cost.calls, 5)
  assert.equal((await store.get('budget/2026-12-13')).calls, 5)
  // Nothing is published until a person accepts.
  assert.ok(!library().techniques.some((t) => t.id === 'gerstner-swell-bank'))
  apply(p)
  await settleProposal(ctx, p.id, 'merged')
  const t = library().techniques.find((t) => t.id === 'gerstner-swell-bank')
  assert.deepEqual(t.implementations, ['gerstner-swell-bank--team-ocean'])
  assert.equal(t.goal, 'add-water')
  assert.equal(
    library().specs.find((s) => s.id === t.implementations[0]).status,
    'Verified draft',
  )
  assert.equal((await store.get(repoKey('team/ocean'))).state, 'done')
  assert.deepEqual(await store.get('stats/feeds'), {
    suggestion: { merged: 1, rejected: 0 },
  })
})
test('A draft that keeps failing its audit goes to the backlog, not to review', async () => {
  const { ctx, store } = context({
    repos: { 'team/tide': ocean() },
    script: ({ name }) =>
      name === 'subsystem_map'
        ? {
            subsystems: [
              {
                title: 'Swell bank two',
                category: 'Water',
                summary: 's',
                files: ['src/swell.wgsl'],
                technique: '',
                verdict: 'new_technique',
                notability: 8,
                reason: 'r',
              },
            ],
          }
        : name === 'engineering_guide'
          ? guideFor('src/swell.wgsl')
          : { claims: [...claims(4), ...claims(4, 'unsupported')] },
  })
  const r = await runRepo(ctx, 'team/tide')
  assert.equal(r.proposals.length, 0)
  assert.match(r.backlog[0].reason, /50% supported/)
  assert.equal((await store.list('prop/')).length, 0)
})
test('A second implementation of a known technique carries how it differs, and a second approach from one repository keeps its own name', async () => {
  const before = library().techniques.find((t) => t.id === 'ocean-waves')
    .implementations.length
  const { ctx } = context({
    repos: { 'team/spectral': ocean() },
    script: ({ name, input }) => {
      if (name === 'subsystem_map')
        return {
          subsystems: [
            {
              title: 'x',
              category: 'Water',
              summary: 's',
              files: ['src/swell.wgsl'],
              technique: 'ocean-waves',
              variant: 'Six-sine swell sum',
              goal: '',
              verdict: 'new_implementation',
              notability: 7,
              reason: 'r',
            },
            {
              title: 'x',
              category: 'Water',
              summary: 's',
              files: ['src/swell.wgsl'],
              technique: 'ocean-waves',
              variant: 'Shoreline swell',
              goal: '',
              verdict: 'new_implementation',
              notability: 6,
              reason: 'r',
            },
          ],
        }
      if (name === 'engineering_guide') {
        assert.match(input, /"existing":\[\{"repo":"gasgiant\/FFT-Ocean"/)
        return guideFor('src/swell.wgsl', {
          differs:
            'Unlike the spectral reference this one sums a fixed bank of six analytic sine swells directly in the shader, so it needs no transform passes or spectrum textures, costs a loop per pixel, and cannot produce the wide band of small waves an inverse transform gives.',
        })
      }
      return { claims: claims(8) }
    },
  })
  const { proposals } = await runRepo(ctx, 'team/spectral')
  assert.deepEqual(
    proposals.map((p) => p.kind),
    ['new-implementation', 'new-implementation'],
  )
  assert.deepEqual(
    proposals[0].files.map((f) => f.path),
    ['content/techniques/ocean-waves/implementations/team-spectral.json'],
  )
  // The first proposal still waits, so the second cannot take the same file.
  assert.deepEqual(
    proposals[1].files.map((f) => f.path),
    [
      'content/techniques/ocean-waves/implementations/team-spectral--shoreline-swell.json',
    ],
  )
  assert.match(
    JSON.parse(proposals[0].files[0].text).differs,
    /fixed bank of six/,
  )
  apply(proposals[0])
  await settleProposal(ctx, proposals[0].id, 'merged')
  assert.equal(
    library().techniques.find((t) => t.id === 'ocean-waves').implementations
      .length,
    before + 1,
  )
  // Proposed again once the first is published, it keeps that name.
  const again = await (
    await import('../pipeline/propose.mjs')
  ).propose(
    ctx,
    await ctx.store.get(subKey('team/spectral', 'shoreline-swell')),
  )
  assert.deepEqual(
    again.files.map((f) => f.path),
    [
      'content/techniques/ocean-waves/implementations/team-spectral--shoreline-swell.json',
    ],
  )
  assert.equal(
    JSON.parse(again.files[0].text).id,
    'ocean-waves--team-spectral--shoreline-swell',
  )
})
test('Two waiting proposals for one new technique write different guides and the same technique file', async () => {
  const approach = (variant, notability) => ({
    title: 'x',
    category: 'Water',
    summary: 's',
    files: ['src/swell.wgsl'],
    technique: 'quest-system',
    variant,
    goal: '',
    verdict: 'new_technique',
    notability,
    reason: 'r',
  })
  let drafts = 0
  const { ctx } = context({
    repos: { 'team/pair': ocean() },
    script: ({ name }) =>
      name === 'subsystem_map'
        ? {
            subsystems: [
              approach('Voxel buoyancy', 8),
              approach('Spring buoyancy', 7),
            ],
          }
        : name === 'engineering_guide'
          ? guideFor('src/swell.wgsl', {
              summary: 'Summary of draft ' + ++drafts + ' for the swell bank.',
            })
          : { claims: claims(8) },
  })
  const { proposals } = await runRepo(ctx, 'team/pair')
  assert.deepEqual(
    proposals.map((p) => p.kind),
    ['new-technique', 'new-technique'],
  )
  const [a, b] = proposals.map((p) => p.files)
  const dir = 'content/techniques/quest-system/'
  assert.deepEqual(
    a.map((f) => f.path),
    [dir + 'technique.json', dir + 'implementations/team-pair.json'],
  )
  assert.deepEqual(
    b.map((f) => f.path),
    [
      dir + 'technique.json',
      dir + 'implementations/team-pair--spring-buoyancy.json',
    ],
  )
  // Each draft had its own summary, and the technique keeps the first one.
  assert.match(a[0].text, /Summary of draft 1/)
  assert.equal(b[0].text, a[0].text)
  assert.doesNotMatch(proposals[0].body, /introduces the same technique/)
  assert.match(
    proposals[1].body,
    /"Add .+ · Voxel buoyancy \(team\/pair\)" introduces the same technique/,
  )
  // Merged in either order, both guides are published under one technique.
  apply(proposals[1])
  apply(proposals[0])
  assert.deepEqual(
    library()
      .techniques.find((t) => t.id === 'quest-system')
      .implementations.toSorted(),
    ['quest-system--team-pair', 'quest-system--team-pair--spring-buoyancy'],
  )
})
// An OpenAI images endpoint that records what it was asked.
function painter() {
  const asked = []
  return {
    asked,
    other: async (u, init) => {
      assert.equal(u.host, 'api.openai.com')
      asked.push({ path: u.pathname, body: JSON.parse(init.body) })
      return Response.json({
        data: [{ b64_json: Buffer.from('a picture').toString('base64') }],
        usage: { input_tokens: 1400, output_tokens: 900 },
      })
    },
  }
}
// The pictures that lead the catalog, no two from one technique.
const leading = () => {
  const seen = new Set()
  return readContent()
    .specs.filter(
      (s) => s.thumb && !seen.has(s.technique) && seen.add(s.technique),
    )
    .slice(0, 3)
    .map((s) => s.id)
}
test('A new guide gets a picture drawn in the look of the pictures that lead the catalog', async () => {
  const paint = painter()
  const { ctx, asked } = context({
    repos: { 'team/buoys': ocean() },
    env: { OPENAI_API_KEY: 'k' },
    extra: { other: paint.other },
    script: ({ name }) =>
      name === 'subsystem_map'
        ? {
            subsystems: [
              {
                title: 'Buoy bobbing',
                category: 'Water',
                summary: 's',
                files: ['src/swell.wgsl'],
                technique: 'buoy-bobbing',
                variant: '',
                goal: '',
                verdict: 'new_technique',
                notability: 8,
                reason: 'r',
              },
            ],
          }
        : name === 'engineering_guide'
          ? guideFor('src/swell.wgsl')
          : name === 'image_brief'
            ? { brief: 'A red buoy riding a swell, with its sample points.' }
            : { claims: claims(8) },
  })
  const wanted = []
  ctx.pictures = async (ids) => {
    wanted.push(ids)
    return ids.map((id) => ({ mime: 'image/webp', base64: btoa(id) }))
  }
  const expected = leading()
  assert.equal(expected.length, 3)
  const { proposals } = await runRepo(ctx, 'team/buoys')
  const dir = 'content/techniques/buoy-bobbing/'
  assert.deepEqual(
    proposals[0].files.map((f) => f.path),
    [
      dir + 'technique.json',
      dir + 'implementations/team-buoys.json',
      dir + 'implementations/team-buoys.jpg',
    ],
  )
  assert.equal(
    Buffer.from(proposals[0].files[2].base64, 'base64').toString(),
    'a picture',
  )
  assert.match(JSON.parse(proposals[0].files[1].text).brief, /red buoy/)
  assert.ok(asked.includes('image_brief'))
  assert.deepEqual(wanted, [expected])
  // One request: the house style, the brief, the three pictures, and the
  // instruction to take their look and nothing else.
  assert.equal(paint.asked.length, 1)
  const { path, body } = paint.asked[0]
  assert.equal(path, '/v1/images/edits')
  assert.equal(body.model, 'gpt-image-2.6-flare')
  assert.equal(body.size, '1536x864')
  assert.deepEqual(
    body.images.map((i) => i.image_url),
    expected.map((id) => 'data:image/webp;base64,' + btoa(id)),
  )
  assert.match(body.prompt, /^Style\. A red buoy riding a swell/)
  assert.match(body.prompt, /Take only their look/)
  assert.doesNotMatch(proposals[0].body, /No illustration/)
  // The picture is booked against the day like any other model call.
  const spent = await ctx.store.get('budget/2026-12-13')
  assert.deepEqual(spent.by['illustrate · openai:gpt-image-2.6-flare'], {
    in: 1400,
    out: 900,
    calls: 1,
  })
})
test('A pull request carries the picture, and the ledger keeps only where it went', async () => {
  const paint = painter()
  const { ctx } = context({
    repos: { 'team/buoys': ocean() },
    env: { OPENAI_API_KEY: 'k' },
    extra: { other: paint.other },
    script: ({ name }) =>
      name === 'subsystem_map'
        ? {
            subsystems: [
              {
                title: 'Buoy bobbing',
                category: 'Water',
                summary: 's',
                files: ['src/swell.wgsl'],
                technique: 'buoy-bobbing',
                variant: '',
                goal: '',
                verdict: 'new_technique',
                notability: 8,
                reason: 'r',
              },
            ],
          }
        : name === 'engineering_guide'
          ? guideFor('src/swell.wgsl')
          : name === 'image_brief'
            ? { brief: 'A red buoy riding a swell.' }
            : { claims: claims(8) },
  })
  const opened = []
  ctx.proposer = {
    open: async (p) => {
      opened.push(structuredClone(p))
      return { number: 7, url: 'https://github.com/o/r/pull/7' }
    },
  }
  const { proposals } = await runRepo(ctx, 'team/buoys')
  const file = 'content/techniques/buoy-bobbing/implementations/team-buoys.jpg'
  assert.equal(
    Buffer.from(
      opened[0].files.find((f) => f.path === file).base64,
      'base64',
    ).toString(),
    'a picture',
  )
  const kept = await ctx.store.get('prop/' + proposals[0].id)
  assert.equal(kept.pr.number, 7)
  assert.deepEqual(
    kept.files.find((f) => f.path === file),
    { path: file },
  )
  // The text files stay: a later proposal reads them to share a technique.
  assert.ok(kept.files.every((f) => f.path === file || f.text))
})
test('With no pictures to go by, a picture is drawn from the words alone', async () => {
  const paint = painter()
  const { ctx } = context({
    repos: {},
    env: { OPENAI_API_KEY: 'k' },
    extra: { other: paint.other },
    script: () => ({}),
  })
  const picture = await ctx.models.image('Style. A buoy.')
  assert.deepEqual(picture, {
    base64: Buffer.from('a picture').toString('base64'),
    mime: 'image/jpeg',
  })
  const { path, body } = paint.asked[0]
  assert.equal(path, '/v1/images/generations')
  assert.equal(body.prompt, 'Style. A buoy.')
  assert.equal(body.images, undefined)
})
test('A picture model without its key draws nothing and says which key it needs', async () => {
  const { ctx } = context({ repos: {}, script: () => ({}) })
  assert.equal(ctx.models.canIllustrate(), false)
  await assert.rejects(
    ctx.models.image('x'),
    /Illustrations need OPENAI_API_KEY\./,
  )
})
test('Illustrate draws the picture of a published guide that has none, and leaves the rest alone', async () => {
  const paint = painter()
  const { ctx } = context({
    repos: {},
    env: { OPENAI_API_KEY: 'k' },
    extra: { other: paint.other },
    script: ({ name }) =>
      name === 'image_brief' ? { brief: 'Rings of terrain detail.' } : {},
  })
  const id = 'terrain-lod--reanschwarzer1-somniumengine'
  const stem = join(
    process.env.BLUEPRINTBIN_CONTENT,
    'techniques/terrain-lod/implementations/reanschwarzer1-somniumengine',
  )
  assert.ok(!leading().includes(id))
  fs.rmSync(stem + '.jpg')
  const before = JSON.parse(fs.readFileSync(stem + '.json', 'utf8'))
  assert.deepEqual(await illustrate(ctx, [id]), [id])
  assert.equal(fs.readFileSync(stem + '.jpg', 'utf8'), 'a picture')
  assert.deepEqual(JSON.parse(fs.readFileSync(stem + '.json', 'utf8')), {
    ...before,
    brief: 'Rings of terrain detail.',
  })
  assert.equal(paint.asked.length, 1)
  // Asked again, there is nothing left to draw for it.
  assert.deepEqual(await illustrate(ctx, [id]), [])
  assert.equal(paint.asked.length, 1)
})
test('The daily token cap stops model work and leaves the queue for tomorrow', async () => {
  const { ctx, store, asked } = context({
    repos: { 'team/capped': ocean() },
    script: () => ({ subsystems: [] }),
    file: { caps: { tokens: 500 } },
  })
  await sight(ctx, { repo: 'team/capped', feed: 'search', url: 'u' })
  await store.put('budget/2026-12-13', { tokens: 600, calls: 1, by: {} })
  const r = await tick(ctx, { stages: ['triage', 'map', 'draft'] })
  assert.match(r.stopped, /Daily token cap/)
  assert.deepEqual(asked, [])
  assert.equal((await store.get(repoKey('team/capped'))).state, 'triaged')
})
test('An account out of credit stops the run and puts nothing in the backlog', async () => {
  const { ctx, store } = context({
    repos: { 'team/dry': ocean() },
    script: () => ({ subsystems: [] }),
  })
  const reason = 'OpenAI 429: You have no credits remaining.'
  ctx.models.call = async () => {
    throw new BudgetError(reason)
  }
  const sub = { repo: 'team/dry', slug: 'swell', title: 'Swell', score: 1 }
  const ocean_ = ocean()
  await store.put(subKey(sub.repo, sub.slug), {
    ...sub,
    state: 'backlog',
    reason,
    sha: ocean_.head,
    files: Object.keys(ocean_.files),
  })
  const r = await tick(ctx, { stages: ['draft'], drafts: 1 })
  assert.equal(r.stopped, reason)
  const row = await store.get(subKey(sub.repo, sub.slug))
  assert.equal(row.state, 'mapped')
  assert.equal(row.reason, undefined)
})
test('Refresh leaves unchanged guides alone, re-pins moved lines and queues changed logic', async () => {
  const pick = (id) => readContent().specs.find((s) => s.technique === id)
  const a = pick('gerstner-swell-bank')
  const repos = { 'team/ocean': ocean() }
  const { ctx, store, calls } = context({ repos, script: () => ({}) })
  // Only look at the guide under test.
  for (const s of readContent().specs)
    if (s.id !== a.id)
      await store.put('watch/' + s.id, {
        checked: new Date(now).toISOString(),
        status: 'current',
      })
  assert.deepEqual(await refresh(ctx), { current: 1 })
  assert.ok(!calls.some((c) => c.includes('raw.githubusercontent')))
  // Upstream adds a header: the cited blocks move down three lines, unchanged.
  const moved = '// header\n// more\n\n' + source
  repos['team/ocean'] = ocean({
    head: 'd'.repeat(40),
    files: { 'src/swell.wgsl': moved },
    at: { ['c'.repeat(40)]: { 'src/swell.wgsl': source } },
  })
  await store.del('watch/' + a.id)
  assert.deepEqual(await refresh(ctx), { moved: 1 })
  const repin = (await store.list('prop/'))
    .map((x) => x.value)
    .find((p) => p.kind === 're-pin')
  const next = JSON.parse(repin.files[0].text)
  assert.equal(next.sha, 'd'.repeat(40))
  assert.deepEqual(next.files, [
    'src/swell.wgsl#L5-L10',
    'src/swell.wgsl#L11-L14',
  ])
  assert.equal(next.blobs['src/swell.wgsl'], sha1(moved))
  assert.equal(next.mechanism, a.mechanism)
  assert.equal(next.title, undefined)
  // Upstream rewrites the cited function: the guide must be redrafted.
  repos['team/ocean'] = ocean({
    head: 'e'.repeat(40),
    files: {
      'src/swell.wgsl': source.replace('WAVE_COUNT = 6', 'WAVE_COUNT = 9'),
    },
    at: { ['c'.repeat(40)]: { 'src/swell.wgsl': source } },
  })
  await store.del('watch/' + a.id)
  assert.deepEqual(await refresh(ctx), { changed: 1 })
  const queued = await store.get(subKey('team/ocean', 'team-ocean'))
  assert.equal(queued.state, 'mapped')
  assert.equal(queued.replaces, a.id)
  assert.equal(queued.sha, 'e'.repeat(40))
  // The cited file disappears, then the whole repository.
  repos['team/ocean'] = ocean({
    head: 'f'.repeat(40),
    files: { 'src/other.wgsl': 'x' },
  })
  await store.del('watch/' + a.id)
  assert.deepEqual(await refresh(ctx), { 'moved on': 1 })
  repos['team/ocean'] = { gone: true }
  await store.del('watch/' + a.id)
  assert.deepEqual(await refresh(ctx), { unavailable: 1 })
  const flags = (await store.list('prop/'))
    .map((x) => x.value)
    .filter((p) => p.kind === 'flag')
  assert.deepEqual(
    flags.map((p) => JSON.parse(p.files[0].text).upstream).sort(),
    ['moved on', 'unavailable'],
  )
})
test('The daily check brings guides up to date in place, tries a failed rewrite again, and asks a person only when a repository is gone', async () => {
  const base = process.env.BLUEPRINTBIN_CONTENT
  const file = join(
    base,
    'techniques/gerstner-swell-bank/implementations/team-ocean.json',
  )
  const guide = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  const state = () =>
    JSON.parse(fs.readFileSync(join(base, 'upstream.json'), 'utf8'))
  const log = join(home, 'changes.json')
  fs.writeFileSync(log, '[]\n')
  const logged = () => JSON.parse(fs.readFileSync(log, 'utf8'))
  fs.writeFileSync(
    file,
    JSON.stringify({ ...guide(), brief: 'A swell.' }, null, 2) + '\n',
  )
  const first = guide()
  const repos = { 'team/ocean': ocean() }
  let audit = claims(9)
  const extra = {}
  const { ctx, calls, asked } = context({
    repos,
    extra,
    script: ({ name }) =>
      name === 'engineering_guide'
        ? guideFor('src/swell.wgsl')
        : { claims: audit },
  })
  // The list for a person covers the whole catalog. Keep this guide's part.
  const run = async (more = {}) => {
    const { report } = await keep(ctx, {
      write: true,
      only: ['team/ocean'],
      log,
      ...more,
    })
    return {
      ...report,
      attention: report.attention.filter((x) => x.id === first.id),
    }
  }
  // The head is the pinned revision: one look, nothing read, nothing changed.
  let r = await run()
  assert.equal(r.current, 1)
  assert.deepEqual(guide(), first)
  assert.ok(!calls.some((c) => c.includes('/git/trees/')))
  assert.deepEqual(state().repos['team/ocean'], {
    checked: '2026-12-13',
    head: 'c'.repeat(40),
    license: 'MIT',
  })
  invalidate()
  assert.equal(
    readContent().specs.find((s) => s.id === first.id).checked,
    '2026-12-13',
  )
  assert.deepEqual(logged(), [])
  // Upstream adds a header: the guide moves to the new revision, free.
  const moved = '// header\n// more\n\n' + source
  repos['team/ocean'] = ocean({
    head: 'd'.repeat(40),
    files: { 'src/swell.wgsl': moved, 'README.md': 'new docs' },
    at: { ['c'.repeat(40)]: { 'src/swell.wgsl': source } },
  })
  // GitHub fails to serve the files: that says nothing about the code, so
  // no rewrite is paid for and the repository is read again next time.
  extra.rawDown = true
  r = await run()
  assert.match(r.errors[0], /Unable to read src\/swell\.wgsl/)
  assert.deepEqual(asked, [])
  assert.deepEqual(guide(), first)
  assert.equal(state().repos['team/ocean'].head, 'c'.repeat(40))
  extra.rawDown = false
  r = await run()
  assert.deepEqual(
    r.repinned.map((x) => x.id),
    [first.id],
  )
  assert.equal(guide().sha, 'd'.repeat(40))
  assert.deepEqual(guide().files, [
    'src/swell.wgsl#L5-L10',
    'src/swell.wgsl#L11-L14',
  ])
  assert.equal(guide().blobs['src/swell.wgsl'], sha1(moved))
  assert.equal(guide().mechanism, first.mechanism)
  assert.equal(guide().title, undefined)
  assert.equal(guide().checked, undefined)
  assert.deepEqual(asked, [])
  assert.match(logged()[0].text, /One guide now points at the newest version/)
  // A commit that leaves the cited file alone changes nothing in the guide.
  repos['team/ocean'] = ocean({
    head: '1'.repeat(40),
    files: { 'src/swell.wgsl': moved, 'README.md': 'newer docs' },
  })
  const pinned = guide()
  r = await run()
  assert.equal(r.current, 1)
  assert.deepEqual(guide(), pinned)
  assert.equal(state().repos['team/ocean'].head, '1'.repeat(40))
  // Upstream rewrites the cited function: the guide is written and audited
  // again, and keeps its name, its picture brief and its place.
  const changed = source.replace('WAVE_COUNT = 6', 'WAVE_COUNT = 9')
  repos['team/ocean'] = ocean({
    head: 'e'.repeat(40),
    files: { 'src/swell.wgsl': changed },
    at: { ['d'.repeat(40)]: { 'src/swell.wgsl': moved } },
  })
  // With no rewrites allowed the guide waits, and is read again next time.
  r = await run({ drafts: 0 })
  assert.equal(r.waiting.length, 1)
  assert.deepEqual(guide(), pinned)
  assert.equal(state().repos['team/ocean'].head, '1'.repeat(40))
  r = await run()
  assert.deepEqual(
    r.rewritten.map((x) => x.id),
    [first.id],
  )
  assert.deepEqual(asked, ['engineering_guide', 'claim_audit'])
  let now_ = guide()
  assert.equal(now_.id, first.id)
  assert.equal(now_.sha, 'e'.repeat(40))
  assert.equal(now_.repo, 'team/ocean')
  assert.equal(now_.brief, 'A swell.')
  assert.equal(now_.variant, first.variant)
  assert.equal(now_.blobs['src/swell.wgsl'], sha1(changed))
  assert.deepEqual(now_.files, [
    'src/swell.wgsl#L2-L7',
    'src/swell.wgsl#L8-L11',
  ])
  assert.equal(now_.verify.supported, 9)
  assert.match(logged()[0].text, /^Guide rewritten/)
  // The next change fails its audit twice: the guide stays as it was, is
  // marked, and the same code is not paid for again.
  const worse = source.replace('WAVE_COUNT = 6', 'WAVE_COUNT = 12')
  repos['team/ocean'] = ocean({
    head: 'f'.repeat(40),
    files: { 'src/swell.wgsl': worse },
    at: { ['e'.repeat(40)]: { 'src/swell.wgsl': changed } },
  })
  audit = [...claims(3), ...claims(6, 'contradicted')]
  asked.length = 0
  r = await run()
  assert.equal(asked.length, 4)
  assert.deepEqual(
    r.flagged.map((x) => x.upstream),
    ['changed'],
  )
  assert.equal(guide().upstream, 'changed')
  assert.equal(guide().sha, 'e'.repeat(40))
  assert.match(state().held[first.id].reason, /Audit below the bar/)
  assert.equal(state().held[first.id].tries, 1)
  // Nobody is asked to do anything: the guide stays on the revision it
  // describes, and the report says when it is tried again.
  assert.doesNotMatch(upkeepReport(r), /Needs a person/)
  assert.match(
    upkeepReport(r),
    /Staying on the revision[^]*could not be brought up[^]*Try 1 of 3, tried again on the next run\)\.\n/,
  )
  // A new commit elsewhere moves the head but not the cited code. The same
  // day, the same code is not paid for again.
  repos['team/ocean'] = ocean({
    head: '2'.repeat(40),
    files: { 'src/swell.wgsl': worse, 'README.md': 'x' },
    at: { ['e'.repeat(40)]: { 'src/swell.wgsl': changed } },
  })
  r = await run()
  assert.equal(asked.length, 4)
  assert.equal(r.held.length, 1)
  assert.equal(r.flagged.length, 0)
  assert.equal(r.attention.length, 1)
  assert.equal(r.attention[0].person, false)
  // The next two days it is tried again, three times in all. Then it rests
  // until the code changes, and still nobody is asked.
  const clock = ctx.now
  const later = (days) => (ctx.now = () => clock() + days * 864e5)
  later(1)
  r = await run()
  assert.equal(asked.length, 8)
  assert.equal(state().held[first.id].tries, 2)
  r = await run()
  assert.equal(asked.length, 8)
  later(2)
  r = await run()
  assert.equal(asked.length, 12)
  assert.equal(state().held[first.id].tries, 3)
  assert.match(
    upkeepReport(r),
    /Tried 3 times, and rests until the code changes/,
  )
  later(3)
  r = await run()
  assert.equal(asked.length, 12)
  assert.equal(r.held.length, 1)
  assert.equal(guide().upstream, 'changed')
  assert.equal(guide().sha, 'e'.repeat(40))
  assert.doesNotMatch(upkeepReport(r), /Needs a person/)
  // A rewrite held before tries were counted, in a repository whose head
  // was already recorded, is still tried again.
  const legacy = state()
  legacy.held[first.id] = { ...legacy.held[first.id], at: '2026-01-01' }
  delete legacy.held[first.id].tries
  fs.writeFileSync(join(base, 'upstream.json'), JSON.stringify(legacy))
  assert.equal(legacy.repos['team/ocean'].head, '2'.repeat(40))
  r = await run()
  assert.equal(asked.length, 16)
  assert.equal(state().held[first.id].tries, 2)
  ctx.now = clock
  // Upstream goes back to code the guide describes: the mark comes off.
  repos['team/ocean'] = ocean({
    head: '3'.repeat(40),
    files: { 'src/swell.wgsl': changed },
  })
  r = await run()
  assert.equal(guide().upstream, undefined)
  assert.equal(state().held[first.id], undefined)
  assert.equal(r.attention.length, 0)
  // A license change is written into the guide and listed.
  repos['team/ocean'] = ocean({
    head: '3'.repeat(40),
    files: { 'src/swell.wgsl': changed },
    license: { spdx_id: 'GPL-3.0' },
  })
  r = await run()
  assert.deepEqual(r.licenses, [
    { repo: 'team/ocean', from: 'MIT', to: 'GPL-3.0' },
  ])
  assert.equal(guide().license, 'GPL-3.0')
  // The cited file disappears.
  repos['team/ocean'] = ocean({
    head: '4'.repeat(40),
    files: { 'src/other.wgsl': 'x' },
    license: { spdx_id: 'GPL-3.0' },
  })
  r = await run()
  assert.equal(guide().upstream, 'moved on')
  // The repository disappears: a note the first day, a mark the second.
  repos['team/ocean'] = { gone: true }
  r = await run()
  assert.equal(guide().upstream, 'moved on')
  const s = state()
  s.repos['team/ocean'].gone = '2026-12-12'
  fs.writeFileSync(join(base, 'upstream.json'), JSON.stringify(s))
  r = await run()
  assert.equal(guide().upstream, 'unavailable')
  assert.equal(r.attention[0].upstream, 'unavailable')
  // A repository that is gone is the one thing left for a person.
  assert.equal(r.attention[0].person, true)
  assert.match(upkeepReport(r), /Needs a person[^]*no longer on GitHub/)
  // The owner sets the opt-out topic: the repository and its guide go.
  repos['team/ocean'] = ocean({ topics: [TOPIC] })
  const out = await keep(ctx, { only: ['team/ocean'], log })
  assert.equal(out.report.removed, 'team/ocean')
  assert.ok(
    out.files.some(
      (f) => f.delete && f.path.endsWith('implementations/team-ocean.json'),
    ),
  )
  assert.ok(out.files.some((f) => f.path === 'content/optout.json'))
  assert.equal(out.state.repos['team/ocean'], undefined)
  // Put the guide back as the tests after this one expect it.
  fs.writeFileSync(file, JSON.stringify(first, null, 2) + '\n')
  fs.rmSync(join(base, 'upstream.json'))
  invalidate()
})
test('The daily check rewrites a guide to a very long file from the part that matters, and holds one whose file stopped being source', async () => {
  const base = process.env.BLUEPRINTBIN_CONTENT
  const file = join(
    base,
    'techniques/gerstner-swell-bank/implementations/team-ocean.json',
  )
  const guide = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  const first = guide()
  const log = join(home, 'changes-large.json')
  fs.writeFileSync(log, '[]\n')
  // Half a megabyte of other code, and the cited functions at the far end.
  const other = Array.from({ length: 45000 }, (_, i) =>
    i % 50 ? '  // body' : 'fn other_' + i + '() {',
  ).join('\n')
  const big = '// header\n' + other + '\n' + source
  assert.ok(big.length > 450000)
  const at = 45001
  const repos = {
    'team/ocean': ocean({
      head: 'd'.repeat(40),
      files: { 'src/swell.wgsl': big },
      at: { ['c'.repeat(40)]: { 'src/swell.wgsl': source } },
    }),
  }
  const inputs = []
  const { ctx, asked } = context({
    repos,
    script: ({ name, input }) => {
      inputs.push(input)
      return name === 'engineering_guide'
        ? guideFor('src/swell.wgsl', {
            evidence: [
              {
                path: 'src/swell.wgsl',
                start: at + 2,
                end: at + 7,
                symbol: 'swell_height',
              },
              {
                path: 'src/swell.wgsl',
                start: at + 8,
                end: at + 11,
                symbol: 'swell_normal',
              },
            ],
          })
        : {
            claims: claims(9).map((c) => ({
              ...c,
              start: at + 3,
              end: at + 6,
            })),
          }
    },
  })
  const run = async () =>
    (await keep(ctx, { write: true, only: ['team/ocean'], log, drafts: 1 }))
      .report
  let r = await run()
  assert.equal(r.repinned.length, 1)
  assert.deepEqual(guide().files, [
    'src/swell.wgsl#L' + (at + 2) + '-L' + (at + 7),
    'src/swell.wgsl#L' + (at + 8) + '-L' + (at + 11),
  ])
  // The cited logic changes. The file is far longer than a model is handed,
  // so the writer and the auditor get the part the guide is about.
  const changed = big.replace('WAVE_COUNT = 6', 'WAVE_COUNT = 9')
  repos['team/ocean'] = ocean({
    head: 'e'.repeat(40),
    files: { 'src/swell.wgsl': changed },
    at: { ['d'.repeat(40)]: { 'src/swell.wgsl': big } },
  })
  r = await run()
  assert.deepEqual(asked, ['engineering_guide', 'claim_audit'])
  assert.equal(r.rewritten.length, 1)
  assert.equal(r.held.length, 0)
  assert.equal(guide().sha, 'e'.repeat(40))
  assert.equal(guide().upstream, undefined)
  assert.deepEqual(guide().excerpted, ['src/swell.wgsl'])
  for (const input of inputs) {
    assert.match(input, /WAVE_COUNT = 9/)
    assert.ok(input.length < changed.length)
    assert.doesNotMatch(input, /other_30000\b/)
  }
  // The file is replaced by a packed build of itself: that is not source,
  // and the guide says upstream changed.
  repos['team/ocean'] = ocean({
    head: 'f'.repeat(40),
    files: { 'src/swell.wgsl': changed.replace(/\n/g, ' ') },
    at: { ['e'.repeat(40)]: { 'src/swell.wgsl': changed } },
  })
  r = await run()
  assert.equal(asked.length, 2)
  assert.equal(guide().upstream, 'changed')
  assert.equal(guide().sha, 'e'.repeat(40))
  assert.match(r.held[0].reason, /is minified.*not readable source text$/)
  assert.equal(r.waiting.length, 0)
  fs.writeFileSync(file, JSON.stringify(first, null, 2) + '\n')
  fs.rmSync(join(base, 'upstream.json'))
  invalidate()
})
test('A file is left out for what it is, never for its size, and a long one is mapped and read in parts', async () => {
  assert.equal(unwritten(source), '')
  assert.equal(
    unwritten('// Code generated by protoc. DO NOT EDIT.\n' + source),
    'generated',
  )
  assert.equal(unwritten('# This file is generated by a tool\n' + source), 'generated')
  assert.equal(unwritten('/* Generated by make */\n' + source), 'generated')
  // A comment about what the code does with something generated elsewhere.
  assert.equal(
    unwritten(
      '/// Manages all Impulse Events generated by the Impulse module.\n' +
        source,
    ),
    '',
  )
  assert.equal(unwritten('var a=1;'.repeat(2000)), 'minified')
  assert.equal(unwritten('a\u0000b'), 'binary')
  // Half a megabyte that a person wrote, with the swell at its far end.
  const long =
    Array.from({ length: 45000 }, (_, i) =>
      i % 50 ? '  // body' : 'fn other_' + i + '() {',
    ).join('\n') +
    '\n' +
    source
  assert.ok(long.length > 450000)
  const { ctx } = context({
    repos: {
      'team/long': ocean({
        files: {
          'src/world.wgsl': long,
          'src/bundle.js': 'var a=1;'.repeat(2000),
        },
      }),
    },
    script: () => ({}),
  })
  const view = await survey(ctx, 'team/long', 'main')
  assert.deepEqual(
    view.files.map((f) => f.path),
    ['src/world.wgsl'],
  )
  assert.deepEqual(view.unread, ['src/bundle.js: minified'])
  assert.deepEqual(view.listing, ['src/world.wgsl (' + long.length + ')'])
  // The index covers the whole file, its last declarations included.
  const { declares } = view.index[0]
  assert.ok(declares.length > 500)
  assert.equal(declares.at(-1), 'swell_normal@L45008')
  // Named identifiers bring their part of the file, wherever it is.
  const part = excerpt({ path: 'src/world.wgsl', text: long }, 'Anything', {
    symbols: ['swell_normal'],
  })
  assert.equal(part.partial, true)
  assert.ok(part.rows.length < 200)
  assert.deepEqual(part.rows.at(-1), [45011, '}'])
  assert.ok(part.rows.some(([, line]) => line.includes('fn swell_height')))
})
test('Moved blocks are found by content, nearest first', () => {
  const lines = ['a', 'b', 'x', 'a', 'b', 'y']
  assert.equal(locate(['a', 'b'], lines, 5), 4)
  assert.equal(locate(['a', 'b'], lines, 1), 1)
  assert.equal(locate(['  a', 'b  '], lines, 1), 1)
  assert.equal(locate(['a', 'c'], lines, 1), 0)
})
test('An owner can take a repository out: guides, empty techniques and pack entries go, and it stays out', async () => {
  const { ctx, store } = context({ repos: {}, script: () => ({}) })
  const p = await removal(
    ctx,
    'sebLague/hydraulic-erosion',
    'Requested by the owner.',
  )
  const paths = p.files.map((f) => (f.delete ? 'delete ' : 'write ') + f.path)
  assert.deepEqual(paths, [
    'delete content/techniques/terrain-generation-erosion/implementations/seblague-hydraulic-erosion.json',
    'delete content/techniques/terrain-generation-erosion/implementations/seblague-hydraulic-erosion.jpg',
    'delete content/techniques/terrain-generation-erosion/technique.json',
    'write content/packs/open-world.json',
    'write content/packs/rivers-coasts.json',
    'write content/featured.json',
    'write content/optout.json',
  ])
  apply(p)
  await settleProposal(ctx, p.id, 'merged')
  const after = readContent()
  assert.ok(
    !after.techniques.some((t) => t.id === 'terrain-generation-erosion'),
  )
  assert.ok(
    !fs.existsSync(
      join(
        process.env.BLUEPRINTBIN_CONTENT,
        'techniques',
        'terrain-generation-erosion',
      ),
    ),
  )
  assert.ok(
    after.packs.every(
      (x) => !x.ids.some((id) => id.startsWith('terrain-generation-erosion')),
    ),
  )
  assert.ok(optedOut(after.optout, 'SebLague/Hydraulic-Erosion'))
  assert.ok(optedOut([{ repo: 'team/*' }], 'Team/anything'))
  // No feed brings it back.
  const again = context({
    repos: { 'SebLague/Hydraulic-Erosion': ocean() },
    script: () => ({}),
    store,
  })
  await sight(again.ctx, {
    repo: 'SebLague/Hydraulic-Erosion',
    feed: 'search',
    url: 'u',
  })
  await store.put(repoKey('SebLague/Hydraulic-Erosion'), {
    ...(await store.get(repoKey('SebLague/Hydraulic-Erosion'))),
    state: 'discovered',
  })
  await triage(again.ctx)
  assert.equal(
    (await store.get(repoKey('SebLague/Hydraulic-Erosion'))).reason,
    'opted out',
  )
  assert.throws(
    () => apply({ files: [{ path: '../outside.json', text: '{}' }] }),
    /outside content/,
  )
})
test('The opt-out topic on a cataloged repository proposes its removal at the next check', async () => {
  const a = readContent().specs.find(
    (s) => s.technique === 'procedural-tree-growth',
  )
  const { ctx, store } = context({
    repos: { [a.repo]: ocean({ topics: [TOPIC] }) },
    script: () => ({}),
  })
  for (const s of readContent().specs)
    if (s.id !== a.id)
      await store.put('watch/' + s.id, {
        checked: new Date(now).toISOString(),
        status: 'current',
      })
  assert.deepEqual(await refresh(ctx), { 'opted out': 1 })
  const p = (await store.list('prop/')).map((x) => x.value)
  assert.equal(p.length, 1)
  assert.equal(p[0].kind, 'removal')
  assert.match(p[0].body, /Only maintainers can set repository topics/)
})
test('The digest reports the queue, what waits, what was turned away and the spend', async () => {
  const { ctx } = context({
    repos: { 'team/harbor': ocean(), 'team/forked': ocean({ fork: true }) },
    script: () => ({}),
  })
  for (const repo of ['team/harbor', 'team/forked'])
    await sight(ctx, { repo, feed: 'search', url: 'u' })
  await triage(ctx)
  const { markdown, data } = await digest(ctx)
  assert.deepEqual(data.repos, { rejected: 1, triaged: 1 })
  assert.match(markdown, /team\/harbor · score/)
  assert.match(markdown, /team\/forked: fork/)
  assert.match(markdown, /0 of 3000000 tokens/)
})
test('The file ledger round-trips keys with slashes and lists by prefix', async () => {
  const s = fsStore(join(home, 'ledger'))
  await s.put('repo/team/ocean', { a: 1 })
  await s.put('repo/team/tide', { a: 2 })
  await s.put('sub/team/ocean/swell', { b: 1 })
  assert.deepEqual(await s.get('repo/team/ocean'), { a: 1 })
  assert.deepEqual(
    (await s.list('repo/')).map((x) => x.key),
    ['repo/team/ocean', 'repo/team/tide'],
  )
  assert.deepEqual(
    (await s.list('sub/team/ocean/')).map((x) => x.value),
    [{ b: 1 }],
  )
  await s.del('repo/team/tide')
  assert.equal(await s.get('repo/team/tide'), null)
  assert.deepEqual(await s.list('watch/'), [])
})
test('The context calls fetch as a plain function, as Cloudflare requires', async () => {
  const owners = []
  const ctx = createContext({
    store: memoryStore(),
    catalog: async () => readContent(),
    fetch(url) {
      owners.push(this)
      return Response.json({ hits: [] })
    },
  })
  await ctx.fetch('https://example.com/')
  assert.deepEqual(owners, [undefined])
})
test('OpenAI and Gemini requests have the documented shape and their usage is booked', async () => {
  const seen = []
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    seen.push({ url: String(url), headers: init.headers, body })
    return String(url).includes('openai')
      ? Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: '{"ok":true}' }],
            },
          ],
          usage: { input_tokens: 11, output_tokens: 5 },
        })
      : Response.json({
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
          usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 },
        })
  }
  const store = memoryStore()
  const ctx = createContext({
    env: { OPENAI_API_KEY: 'sk-test', GEMINI_API_KEY: 'g-test' },
    store,
    catalog: async () => readContent(),
    fetch,
    now: () => now,
  })
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['ok'],
    properties: { ok: { type: 'boolean' } },
  }
  const a = await ctx.models.call('draft', {
    name: 'n',
    schema,
    system: 'S',
    input: 'I',
  })
  const b = await ctx.models.call('verify', {
    name: 'n',
    schema,
    system: 'S',
    input: 'I',
  })
  assert.deepEqual(
    [a.json, a.provider, a.model],
    [{ ok: true }, 'openai', 'gpt-6.2-sol@high'],
  )
  // The effort after @ goes in the request's own field, not in the model id.
  assert.equal(seen[0].body.model, 'gpt-6.2-sol')
  assert.deepEqual(seen[0].body.reasoning, { effort: 'high' })
  // No cache is written: no prompt is sent twice.
  assert.deepEqual(seen[0].body.prompt_cache_options, { mode: 'explicit' })
  assert.deepEqual(
    [b.json, b.provider, b.model],
    [{ ok: true }, 'gemini', 'gemini-4-neon'],
  )
  assert.equal(seen[0].url, 'https://api.openai.com/v1/responses')
  assert.equal(seen[0].headers.Authorization, 'Bearer sk-test')
  assert.deepEqual(seen[0].body.text.format, {
    type: 'json_schema',
    name: 'n',
    strict: true,
    schema,
  })
  assert.deepEqual(
    seen[0].body.input.map((m) => m.role),
    ['system', 'user'],
  )
  assert.equal(
    seen[1].url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent',
  )
  assert.equal(seen[1].headers['x-goog-api-key'], 'g-test')
  assert.deepEqual(seen[1].body.generationConfig.responseFormat.text, {
    mimeType: 'APPLICATION_JSON',
    schema: {
      type: 'object',
      required: ['ok'],
      properties: { ok: { type: 'boolean' } },
    },
  })
  const day = await store.get('budget/2026-12-13')
  assert.equal(day.tokens, 26)
  assert.deepEqual(Object.keys(day.by), [
    'draft · openai:gpt-6.2-sol@high',
    'verify · gemini:gemini-4-neon',
  ])
  // A stage set to a model with no effort leaves the effort to the model, and
  // with no Gemini key the audit falls back to the OpenAI default.
  const plain = createContext({
    env: {
      OPENAI_API_KEY: 'sk-test',
      BLUEPRINTBIN_MODEL_DRAFT: 'openai:gpt-5.5',
    },
    store: memoryStore(),
    catalog: async () => readContent(),
    fetch,
    now: () => now,
  })
  const request = { name: 'n', schema, system: 'S', input: 'I' }
  await plain.models.call('draft', request)
  assert.equal(seen[2].body.model, 'gpt-5.5')
  assert.ok(!('reasoning' in seen[2].body))
  const audit = await plain.models.call('verify', request)
  assert.equal(audit.model, 'gpt-6.2-sol@high')
  assert.deepEqual(seen[3].body.reasoning, { effort: 'high' })
})
test('A citation with the wrong symbol is put right, one that cannot be checked is dropped', () => {
  const rows = source.split('\n').map((l, i) => [i + 1, l])
  const excerpts = [
    { path: 'src/swell.wgsl', rows },
    { path: 'src/part.wgsl', rows: rows.filter(([n]) => n < 4 || n > 6) },
  ]
  const out = mend(
    {
      mechanism:
        'The height sums WAVE_COUNT sines and swell_normal differences it.',
      steps: [],
      evidence: [
        { path: 'src/swell.wgsl', start: 3, end: 7, symbol: 'swell_height' },
        {
          path: 'src/swell.wgsl',
          start: 8,
          end: 11,
          symbol: 'SomethingElsewhere',
        },
        { path: 'src/swell.wgsl', start: 3, end: 7, symbol: 'swell_height' },
        { path: 'src/part.wgsl', start: 2, end: 7, symbol: 'WAVE_COUNT' },
        { path: 'src/missing.wgsl', start: 1, end: 2, symbol: 'x' },
        { path: 'src/swell.wgsl', start: 1, end: 90, symbol: 'swell_height' },
      ],
    },
    excerpts,
  )
  assert.deepEqual(out.evidence, [
    { path: 'src/swell.wgsl', start: 3, end: 7, symbol: 'swell_height' },
    { path: 'src/swell.wgsl', start: 8, end: 11, symbol: 'swell_normal' },
  ])
  assert.equal(out.dropped.length, 4)
  assert.match(
    out.dropped.join(' | '),
    /cited twice.*omitted.*not supplied.*longer than 60/,
  )
})
test('The daily check issue is open only while a person is needed', async () => {
  const { report } = await import('../pipeline/node.mjs')
  const sent = []
  let open = []
  const ctx = {
    cfg: { repo: 'o/r', keys: { github: 't' } },
    gh: {
      issues: async () => open,
      api: async (url, req) => {
        sent.push([url, req.method, req.body])
        return {}
      },
    },
  }
  // Nothing needed and no issue: nothing is opened.
  await report(ctx, 'all fine', false)
  assert.deepEqual(sent, [])
  // Something needed: an issue opens.
  await report(ctx, 'a repository is gone', true)
  assert.equal(sent[0][1], 'POST')
  // Nothing needed any more: the open one is closed.
  open = [{ number: 7 }]
  await report(ctx, 'all fine', false)
  assert.deepEqual(sent[1], [
    'repos/o/r/issues/7',
    'PATCH',
    { body: 'all fine', state: 'closed' },
  ])
})

test('The Claude CLI answers from its structured output and stops the run at a usage limit', async () => {
  const bin = fs.mkdtempSync(join(home, 'bin-'))
  fs.writeFileSync(
    join(bin, 'claude'),
    `#!/usr/bin/env node
 const args = process.argv
 const input = require('node:fs').readFileSync(0, 'utf8')
 if (args[args.indexOf('--tools') + 1] !== '') process.exit(1)
 console.log(JSON.stringify(input === 'full'
   ? { is_error: true, api_error_status: 429, result: 'limit reached' }
   : { structured_output: { ok: true }, usage: { input_tokens: 3, cache_creation_input_tokens: 4, output_tokens: 2 } }))
 `,
    { mode: 0o700 },
  )
  const previous = process.env.PATH
  process.env.PATH = bin + ':' + previous
  try {
    const run = claude()
    const ask = (input) =>
      run({ system: 'S', input, schema: {}, model: 'claude-sonnet-5-6' })
    assert.deepEqual(await ask('I'), {
      text: '{"ok":true}',
      usage: { in: 7, out: 2 },
    })
    await assert.rejects(ask('full'), BudgetError)
  } finally {
    process.env.PATH = previous
  }
})
