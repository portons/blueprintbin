// The crew: the record the agents keep, the signed reports from GitHub
// Actions, and the page and widget drawn from them.
import './fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createSign } from 'node:crypto'
const { handle } = await import('../worker/index.mjs')
const { memoryStore } = await import('../pipeline/store.mjs')
const { crew, shown, recorder, roster, next } =
  await import('../worker/crew.mjs')
const { reporter } = await import('../pipeline/crew.mjs')
const { parts, widget, rich, span, clock } = await import('../public/crew.js')
const origin = 'https://blueprintbin.example'
const h = {
  e: (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
  ic: (n) => '<svg data-icon="' + n + '"></svg>',
}
// GitHub's side: a key pair, its public half as a key set, and tokens.
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
})
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] }
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url')
function token(claims = {}, key = privateKey) {
  const body =
    b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) +
    '.' +
    b64({
      iss: 'https://token.actions.githubusercontent.com',
      aud: origin,
      exp: Math.floor(Date.now() / 1000) + 300,
      repository: 'portons/blueprintbin',
      workflow_ref:
        'portons/blueprintbin/.github/workflows/upkeep.yml@refs/heads/main',
      ...claims,
    })
  return (
    body + '.' + createSign('RSA-SHA256').update(body).sign(key, 'base64url')
  )
}
function site(extra = {}) {
  const store = memoryStore()
  const env = { BLUEPRINTBIN_REPO: 'portons/blueprintbin', ...extra.env }
  const fetch = async (url) =>
    String(url).endsWith('/.well-known/jwks')
      ? Response.json(jwks)
      : Response.json({}, { status: 404 })
  const call = (path, { method = 'GET', body, bearer } = {}) =>
    handle(
      new Request(origin + path, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
      { store, fetch },
    )
  return { store, call }
}
test('a job is recorded from its first line to its summary', async () => {
  const store = memoryStore()
  let t = Date.parse('2026-12-15T10:00:00Z')
  const rec = recorder(store, { now: () => t })
  await rec.start('librarian', { text: 'Making the rounds of the feeds' })
  t += 5000
  await rec.say('librarian', 'Reading the hn feed')
  let board = await roster(store, { now: t })
  const scout = () => board.agents.find((a) => a.id === 'librarian')
  assert.equal(board.working, 1)
  assert.equal(scout().state, 'running')
  assert.deepEqual(
    scout().run.steps.map((s) => s.text),
    ['Making the rounds of the feeds', 'Reading the hn feed'],
  )
  t += 5000
  await rec.finish('librarian', {
    summary: 'Read 9 feeds, spotted 2 new repositories.',
    touched: [
      { title: 'A guide', id: 'ocean-waves--x' },
      { title: 'A pull request', url: 'https://github.com/a/b/pull/3' },
      { title: 'Elsewhere', url: 'https://evil.example/x' },
      { id: 'no-title' },
    ],
  })
  board = await roster(store, { now: t })
  assert.equal(board.working, 0)
  assert.equal(scout().state, 'idle')
  assert.equal(
    scout().last.summary,
    'Read 9 feeds, spotted 2 new repositories.',
  )
  assert.equal(scout().last.steps.length, 2)
  // Only a guide's id or a GitHub address is kept as a link.
  assert.deepEqual(scout().last.touched, [
    { title: 'A guide', id: 'ocean-waves--x' },
    { title: 'A pull request', url: 'https://github.com/a/b/pull/3' },
    { title: 'Elsewhere' },
  ])
  assert.equal(scout().days.at(-1).jobs, 1)
  assert.equal(scout().days.length, 14)
  assert.equal(board.feed.length, 1)
  assert.equal(board.feed[0].agent, 'librarian')
})
test('a round with nothing to do is a check-in, not a job', async () => {
  const store = memoryStore()
  let t = Date.parse('2026-12-15T10:00:00Z')
  const rec = recorder(store, { now: () => t })
  await rec.start('librarian')
  await rec.finish('librarian', { summary: 'Wrote Water.' })
  t += 6e5
  await rec.start('librarian')
  await rec.finish('librarian', { quiet: true, summary: 'The queue is empty.' })
  const board = await roster(store, { now: t })
  const a = board.agents.find((x) => x.id === 'librarian')
  assert.equal(a.last.summary, 'Wrote Water.')
  assert.equal(a.checked.note, 'The queue is empty.')
  assert.deepEqual([a.days.at(-1).jobs, a.days.at(-1).checks], [1, 1])
  assert.equal(board.feed.length, 1)
})
test('a failure shows until the next good job, and a lost run ends', async () => {
  const store = memoryStore()
  let t = Date.parse('2026-12-15T10:00:00Z')
  const rec = recorder(store, { now: () => t })
  await rec.say('auditor', 'Checking every claim')
  await rec.say('illustrator', 'Drawing')
  // The job died: whoever was working is closed with its reason.
  await rec.close({ ok: false, error: 'The model did not answer.' })
  let board = await roster(store, { now: t })
  const of = (id) => board.agents.find((a) => a.id === id)
  assert.equal(of('auditor').state, 'failed')
  assert.equal(of('auditor').last.error, 'The model did not answer.')
  assert.equal(of('illustrator').state, 'failed')
  assert.equal(of('watch').state, 'new')
  // A run that never reports back stops counting as running.
  await recorder(store, { now: () => t }).start('scout')
  board = await roster(store, { now: t + 10 * 6e4 })
  assert.equal(of('scout').state, 'running')
  board = await roster(store, { now: t + 31 * 6e4 })
  assert.equal(of('scout').state, 'new')
  // An unknown agent is ignored.
  await rec.start('stranger')
  assert.equal(await store.get('agent/stranger'), null)
})
test('the next round follows the schedule', () => {
  const at = (id) => crew.find((a) => a.id === id)
  const now = Date.parse('2026-12-15T05:50:30Z')
  assert.equal(next(at('scout'), now), '2026-12-15T06:07:00.000Z')
  assert.equal(next(at('librarian'), now), '2026-12-15T06:00:00.000Z')
  assert.equal(next(at('watch'), now), '2026-12-16T05:41:00.000Z')
  assert.equal(next(at('bookkeeper'), now), '2026-12-16T04:23:00.000Z')
  assert.equal(next(at('courier'), now), null)
})
test('a workflow reports with a token GitHub signed, and only for its agent', async () => {
  const { call, store } = site()
  const post = (body, bearer = token()) =>
    call('/api/agents/report', { method: 'POST', body, bearer })
  assert.equal((await post({ agent: 'watch', event: 'start' }, '')).status, 401)
  assert.equal(
    (await post({ agent: 'watch', event: 'start' }, 'not.a.token')).status,
    401,
  )
  const refused = {
    'another repository': { repository: 'someone/fork' },
    'another site': { aud: 'https://elsewhere.example' },
    'an old token': { exp: Math.floor(Date.now() / 1000) - 5 },
    'a branch': {
      workflow_ref:
        'portons/blueprintbin/.github/workflows/upkeep.yml@refs/heads/try',
    },
    'an unknown workflow': {
      workflow_ref:
        'portons/blueprintbin/.github/workflows/other.yml@refs/heads/main',
    },
  }
  for (const [why, claims] of Object.entries(refused))
    assert.equal(
      (await post({ agent: 'watch', event: 'start' }, token(claims))).status,
      401,
      why,
    )
  // Signed by someone else.
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  assert.equal(
    (await post({ agent: 'watch', event: 'start' }, token({}, other))).status,
    401,
  )
  // The daily check speaks for the Night Watch and nobody else.
  assert.equal((await post({ agent: 'courier', event: 'start' })).status, 403)
  assert.equal((await post({ agent: 'watch', event: 'dance' })).status, 400)
  assert.equal(await store.get('agent/watch'), null)
  const run = 'https://github.com/portons/blueprintbin/actions/runs/7'
  assert.equal(
    (await post({ agent: 'watch', event: 'start', text: 'Starting', url: run }))
      .status,
    200,
  )
  await post({
    agent: 'watch',
    event: 'step',
    steps: ['Comparing a/b with its guide', 'Comparing c/d with its 2 guides'],
  })
  let board = await (await call('/api/agents')).json()
  let watch = board.agents.find((a) => a.id === 'watch')
  assert.equal(board.working, 1)
  assert.equal(watch.run.url, run)
  assert.equal(watch.run.steps.at(-1).text, 'Comparing c/d with its 2 guides')
  await post({
    agent: 'watch',
    event: 'finish',
    summary: 'Checked 3 guides in 2 repositories: all up to date.',
  })
  board = await (await call('/api/agents')).json()
  watch = board.agents.find((a) => a.id === 'watch')
  assert.equal(watch.state, 'idle')
  assert.equal(watch.last.url, run)
  assert.equal(watch.last.steps.length, 3)
  assert.equal(board.feed[0].text, watch.last.summary)
  // The short answer for the widget leaves the history out.
  const brief = await (await call('/api/agents?brief')).json()
  assert.equal(brief.feed, undefined)
  assert.equal(brief.agents[0].days, undefined)
  assert.equal(brief.agents.length, crew.length)
  // With no key in this deployment, no model is claimed.
  const of = (id) => board.agents.find((a) => a.id === id).model
  assert.deepEqual(
    [of('librarian'), of('illustrator'), of('scout')],
    ['not set', 'not set', ''],
  )
})
test('/agents leads home while the crew is hidden', async () => {
  const { call } = site()
  const r = await call('/agents')
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('Location'), origin + (shown ? '/crew' : '/'))
})
test('a page address is answered with the site, and a missing file is not', async () => {
  const { call } = site({
    env: {
      ASSETS: {
        fetch: async (r) => new Response('page ' + new URL(r.url).pathname),
      },
    },
  })
  for (const page of ['/crew', '/docs/mcp', '/ocean-waves'])
    assert.equal(await (await call(page)).text(), 'page /', page)
  assert.equal((await call('/guides/none.json')).status, 404)
  assert.equal((await call('/api/none')).status, 404)
})
test('the reporter signs with the run token, batches lines and never throws', async () => {
  const sent = []
  let t = 0
  const env = {
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://gh.example/token?x=1',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runtime',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'portons/blueprintbin',
    GITHUB_RUN_ID: '7',
  }
  const fetch = async (url, init) => {
    if (String(url).startsWith('https://gh.example/')) {
      assert.match(String(url), /audience=https%3A%2F%2Fsite\.example$/)
      assert.equal(init.headers.Authorization, 'Bearer runtime')
      return Response.json({ value: 'signed' })
    }
    sent.push({
      to: String(url),
      auth: init.headers.Authorization,
      ...JSON.parse(init.body),
    })
    return Response.json({ ok: true })
  }
  const r = reporter({ env, fetch, site: 'https://site.example', now: () => t })
  await r.start('watch', 'Starting')
  t = 3000
  await r.say('watch', 'one')
  await r.say('watch', 'two')
  await r.say('watch', 'three', { repo: 'a/b' })
  await r.finish('watch', { summary: 'Done.' })
  assert.deepEqual(
    sent.map((s) => [s.event, s.steps || s.text || s.summary]),
    [
      ['start', 'Starting'],
      ['step', ['one']],
      ['step', ['two', { text: 'three', repo: 'a/b' }]],
      ['finish', 'Done.'],
    ],
  )
  assert.equal(sent[0].to, 'https://site.example/api/agents/report')
  assert.equal(sent[0].auth, 'Bearer signed')
  assert.equal(sent[3].agent, 'watch')
  assert.equal(
    sent[0].url,
    'https://github.com/portons/blueprintbin/actions/runs/7',
  )
  // Away from GitHub Actions it says nothing, and a dead site costs nothing.
  const off = reporter({ env: {}, fetch })
  assert.equal(await off.start('watch'), false)
  const down = reporter({
    env,
    fetch: async () => {
      throw Error('down')
    },
  })
  assert.equal(await down.finish('watch', {}), false)
})
test('the page and the widget are drawn from the roster, escaped', async () => {
  const store = memoryStore()
  let t = Date.parse('2026-12-15T10:00:00Z')
  const rec = recorder(store, { now: () => t })
  await rec.start('watch')
  await rec.finish('watch', {
    summary: 'Checked <b>186</b> guides.',
    touched: [
      { title: 'Here', id: 'in-catalog' },
      { title: 'Gone', id: 'not-in-catalog' },
    ],
  })
  await rec.start('courier')
  await rec.finish('courier', { summary: 'Shipped abc1234.' })
  t += 3 * 36e5
  await rec.start('librarian', { text: 'Reading <a/b> to map what is in it' })
  await rec.start('scout', { text: 'Reading the hn feed' })
  const board = await roster(store, {
    now: t,
    model: (stage) => (stage === 'draft' ? 'gpt-6.2-sol@high' : ''),
  })
  // Only what thinks with a model is an agent. A plain job at work does not
  // count as an agent working.
  assert.deepEqual(
    board.agents.filter((a) => a.kind === 'agent').map((a) => a.id),
    ['librarian', 'auditor', 'illustrator', 'watch'],
  )
  assert.equal(board.working, 1)
  const ctx = { has: (id) => id === 'in-catalog' }
  const page = parts(board, h, ctx)
  assert.match(page.head, /4 agents, 1 working now/)
  assert.equal(page['agent-scout'], undefined)
  assert.equal(page['agent-courier'], undefined)
  assert.match(page['agent-librarian'], /class="ticker"/)
  assert.match(page['agent-librarian'], /Reading &#60;a\/b&#62; to map/)
  assert.match(page['agent-watch'], /Last job · 3 h ago/)
  assert.match(page['agent-watch'], /Checked &#60;b&#62;186/)
  assert.match(page['agent-watch'], /Next round in 17 h/)
  assert.match(page['agent-watch'], /<a href="\/in-catalog">Here<\/a>/)
  assert.match(page['agent-watch'], /<span>Gone<\/span>/)
  assert.match(page['agent-auditor'], /None yet\./)
  assert.match(page['agent-auditor'], /Nothing to replay yet/)
  // The model behind each agent, and its effort.
  assert.match(page['agent-watch'], /gpt-6\.2-sol<small>high<\/small>/)
  assert.match(page['agent-auditor'], /<\/svg>not set<\/span>/)
  // The plain jobs are lines of the clockwork.
  assert.equal(page.jobs.match(/<li /g).length, 4)
  assert.match(
    page.jobs,
    /Feed reader<\/strong><span class="said">Reading the hn feed/,
  )
  assert.match(
    page.jobs,
    /Deploy<\/strong><span class="said">Shipped abc1234\./,
  )
  assert.match(page.feed, /The Night Watch/)
  assert.match(page.feed, /Deploy/)
  assert.doesNotMatch(Object.values(page).join(''), /<b>|<a\/b>/)
  const shut = widget(board, false, 0, h)
  assert.match(shut, /class="pill live"/)
  assert.match(shut, /The Librarian/)
  // Every agent has a seat in the pill, and nothing else does.
  assert.equal(shut.match(/class="seat"/g).length, 4)
  assert.doesNotMatch(shut, /Feed reader|class="cpanel"/)
  const open = widget(board, true, 0, h)
  assert.match(open, /Meet the crew/)
  assert.equal(open.match(/<li /g).length, 4)
  assert.match(open, /The Night Watch<small>gpt-6\.2-sol<\/small>/)
  assert.equal(span(30e3), 'moments')
  assert.equal(span(4 * 6e4), '4 min')
  assert.equal(span(26 * 36e5), '1 day')
  assert.equal(clock(187e3), '3m 07s')
})
test('a line links the guide and the repository it names, and nothing else', async () => {
  const store = memoryStore()
  const t = Date.parse('2026-12-15T10:00:00Z')
  const rec = recorder(store, { now: () => t })
  await rec.say('watch', 'Rewriting Fog <b> (a/b) against the new code', {
    repo: 'a/b',
    id: 'fog--a-b',
    title: 'Fog <b>',
  })
  // What is not a repository or a guide id is dropped, not linked.
  await rec.say('auditor', 'Checking x', {
    repo: 'javascript:alert(1)',
    id: 'Bad Id',
    title: 'x',
  })
  await rec.finish('illustrator', {
    summary: 'Drew the picture for Fog <b> (a/b).',
    touched: [
      { title: 'Fog <b>', id: 'fog--a-b' },
      { title: 'a/b', url: 'https://github.com/a/b' },
    ],
  })
  const board = await roster(store, { now: t })
  const of = (id) => board.agents.find((a) => a.id === id)
  assert.deepEqual(
    [of('watch').run.steps[0].repo, of('watch').run.steps[0].id],
    ['a/b', 'fog--a-b'],
  )
  assert.deepEqual(Object.keys(of('auditor').run.steps[0]), ['at', 'text'])
  const ctx = { has: (id) => id === 'fog--a-b' }
  const page = parts(board, h, ctx)
  const guide = '<a href="/fog--a-b">Fog &#60;b&#62;</a>'
  const repo =
    '<a target="_blank" rel="noreferrer" href="https://github.com/a/b">a/b</a>'
  assert.ok(
    page['agent-watch'].includes(
      'Rewriting ' + guide + ' (' + repo + ') against the new code',
    ),
  )
  assert.ok(
    page['agent-illustrator'].includes(
      'Drew the picture for ' + guide + ' (' + repo + ').',
    ),
  )
  // The widget's panel carries the same links. The pill, a button, has none.
  const open = widget(board, true, 0, h, ctx)
  assert.ok(open.includes('Rewriting ' + guide + ' (' + repo + ')'))
  assert.doesNotMatch(widget(board, false, 0, h, ctx), /<a /)
  // A guide that is not in the catalog is plain text, and a name is linked
  // once, never inside another link.
  assert.equal(
    rich('Wrote New from a/b', [{ title: 'New', id: 'new--a-b' }], h, ctx),
    'Wrote New from a/b',
  )
  assert.equal(
    rich(
      'a/b and a/b',
      [
        { title: 'a/b', url: 'https://github.com/a/b' },
        { title: 'a', url: 'https://github.com/a' },
      ],
      h,
      ctx,
    ).match(/<a /g).length,
    2,
  )
})
test('the daily check links each change to its guide and the upstream commits behind it', async () => {
  const { entries } = await import('../pipeline/upkeep.mjs')
  const cause = 'https://github.com/a/b/compare/111...222'
  const g = { id: 'fog--a-b', name: 'Fog (a/b)', title: 'Fog', repo: 'a/b' }
  const out = entries(
    {
      rewritten: [{ ...g, cause }],
      repinned: [],
      flagged: [{ ...g, upstream: 'archived' }],
      cleared: [],
      licenses: [{ repo: 'c/d', from: 'MIT', to: null }],
    },
    '2026-12-15',
  )
  assert.deepEqual(out[0].links, [
    { title: 'Fog', id: 'fog--a-b' },
    { title: 'a/b', url: cause },
  ])
  // With no upstream commits to point at, the repository itself.
  assert.equal(out[1].links[1].url, 'https://github.com/a/b')
  assert.deepEqual(out[2].links, [
    { title: 'c/d', url: 'https://github.com/c/d' },
  ])
  // The crew's record keeps the cause beside what a run touched.
  const store = memoryStore()
  const rec = recorder(store)
  await rec.say('watch', 'Rewriting Fog (a/b) against the new code', {
    ...g,
    cause,
  })
  await rec.finish('watch', {
    summary: 'Checked 1 guide.',
    touched: [{ id: g.id, title: g.name, cause }],
  })
  const watch = (await roster(store)).agents.find((a) => a.id === 'watch')
  assert.equal(watch.last.steps[0].cause, cause)
  assert.equal(watch.last.touched[0].cause, cause)
  const page = parts(
    { now: new Date().toISOString(), working: 0, agents: [watch], feed: [] },
    h,
    { has: () => true },
  )
  assert.ok(page['agent-watch'].includes('class="why"'))
  assert.ok(page['agent-watch'].includes('href="' + cause + '"'))
})
