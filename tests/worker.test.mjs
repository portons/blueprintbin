// The hosted Worker's API with a memory ledger and scripted providers.
import './fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { safe } from '../worker/auth.mjs'
const { handle } = await import('../worker/index.mjs')
const { memoryStore } = await import('../pipeline/store.mjs')
const { catalogFile } = await import('../lib/catalog.mjs')
const { changelog } = await import('../lib/changelog.mjs')
const origin = 'https://blueprintbin.example'
const catalog = catalogFile()
const ocean = 'ocean-waves--gasgiant-fft-ocean'
function site(extra = {}) {
  const store = memoryStore()
  const seen = []
  const env = {
    SESSION_SECRET: 'a-long-test-secret-for-signing-cookies',
    GITHUB_CLIENT_ID: 'gh-id',
    GITHUB_CLIENT_SECRET: 'gh-secret',
    GOOGLE_CLIENT_ID: 'go-id',
    GOOGLE_CLIENT_SECRET: 'go-secret',
    X_CLIENT_ID: 'x-id',
    X_CLIENT_SECRET: 'x-secret',
    ADMIN_TOKEN: 'admin',
    BLUEPRINTBIN_ADMINS: 'github:maintainer',
    ASSETS: {
      fetch: async (url) =>
        String(url).endsWith('/mcp-app.html')
          ? new Response(
              readFileSync(new URL('../lib/mcp-app.html', import.meta.url)),
            )
          : String(url).endsWith('/changelog.json')
            ? Response.json(changelog())
            : Response.json(catalog),
    },
    ...extra.env,
  }
  // The providers: one token for any code, one profile per provider.
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url))
    seen.push({ url: u.origin + u.pathname, init })
    if (/access_token$|\/token$/.test(u.pathname))
      return Response.json({ access_token: 'tok-' + u.host })
    if (u.href === 'https://api.github.com/user')
      return Response.json({
        id: 42,
        login: extra.login || 'octo',
        name: 'Octo Cat',
        avatar_url: 'https://avatars.example/42',
      })
    if (u.host === 'openidconnect.googleapis.com')
      return Response.json({
        sub: '777',
        name: 'Goo Gle',
        picture: 'https://lh3.example/p',
      })
    if (u.pathname === '/2/users/me')
      return Response.json({
        data: {
          id: '99',
          name: 'Ex User',
          username: 'exuser',
          profile_image_url: 'https://pbs.example/x',
        },
      })
    if (u.pathname.startsWith('/orgs/'))
      return new Response(null, { status: extra.member ? 204 : 404 })
    return Response.json({}, { status: 404 })
  }
  const call = (
    path,
    { method = 'GET', body, rawBody, cookie = '', headers = {} } = {},
  ) =>
    handle(
      new Request(origin + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body
            ? { 'Content-Type': 'application/json', Origin: origin }
            : {}),
          ...headers,
        },
        body: rawBody ?? (body ? JSON.stringify(body) : undefined),
      }),
      env,
      { store, fetch },
    )
  const cookies = (r) =>
    r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .filter((c) => !c.endsWith('='))
  // The whole redirect dance for one provider, ending with a session cookie.
  async function signIn(provider, next = '') {
    const a = await call(
      '/api/auth/' +
        provider +
        '/start' +
        (next ? '?next=' + encodeURIComponent(next) : ''),
    )
    const to = new URL(a.headers.get('Location'))
    const b = await call(
      '/api/auth/' +
        provider +
        '/callback?code=c0de&state=' +
        to.searchParams.get('state'),
      { cookie: cookies(a).join('; ') },
    )
    return {
      authorize: to,
      flow: cookies(a),
      landed: b.headers.get('Location'),
      cookie: cookies(b).find((c) => c.startsWith('pb_session=')) || '',
    }
  }
  return { store, env, seen, call, signIn }
}
test('Nobody has to sign in, and the page learns which providers are on', async () => {
  const { call } = site()
  const me = await (await call('/api/me')).json()
  assert.equal(me.user, null)
  assert.deepEqual(me.providers, [
    { id: 'github', name: 'GitHub' },
    { id: 'google', name: 'Google' },
    { id: 'x', name: 'X' },
  ])
  const none = site({ env: { GITHUB_CLIENT_ID: '', X_CLIENT_SECRET: '' } })
  assert.deepEqual(
    (await (await none.call('/api/me')).json()).providers.map((p) => p.id),
    ['google'],
  )
  assert.deepEqual(await (await call('/api/votes')).json(), {
    counts: {},
    mine: [],
  })
})
test('GitHub sign-in asks for a public profile only and lands back on the page', async () => {
  const { call, signIn, seen, store } = site()
  const s = await signIn('github', '/ocean-waves')
  assert.equal(
    s.authorize.origin + s.authorize.pathname,
    'https://github.com/login/oauth/authorize',
  )
  assert.equal(s.authorize.searchParams.get('client_id'), 'gh-id')
  assert.equal(s.authorize.searchParams.get('scope'), 'read:user')
  assert.equal(
    s.authorize.searchParams.get('redirect_uri'),
    origin + '/api/auth/github/callback',
  )
  assert.equal(s.authorize.searchParams.get('code_challenge'), null)
  const exchange = seen.find((x) => x.url.endsWith('/login/oauth/access_token'))
  assert.match(exchange.init.body, /code=c0de/)
  assert.match(exchange.init.body, /client_secret=gh-secret/)
  assert.equal(s.landed, '/ocean-waves')
  // Only ever back to a page of this site, old addresses included.
  assert.equal(safe('/docs/mcp'), '/docs/mcp')
  assert.equal(safe('/#ocean-waves'), '/#ocean-waves')
  for (const bad of [
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
    '/a?b',
  ])
    assert.equal(safe(bad), '/', bad)
  const me = await (await call('/api/me', { cookie: s.cookie })).json()
  assert.deepEqual(me.user, {
    uid: 'github:42',
    provider: 'github',
    name: 'Octo Cat',
    handle: 'octo',
    avatar: 'https://avatars.example/42',
  })
  // What is kept is the public profile. No token, no email.
  assert.deepEqual(Object.keys(await store.get('user/github:42')).sort(), [
    'avatar',
    'handle',
    'joined',
    'name',
    'provider',
    'uid',
  ])
  const out = await call('/api/auth/signout', {
    method: 'POST',
    body: {},
    cookie: s.cookie,
  })
  assert.match(out.headers.get('Set-Cookie'), /pb_session=; .*Max-Age=0/)
})
test('X and Google sign-in use PKCE, and X sends its client secret as Basic credentials', async () => {
  const { signIn, seen, call } = site()
  const x = await signIn('x')
  assert.equal(
    x.authorize.origin + x.authorize.pathname,
    'https://x.com/i/oauth2/authorize',
  )
  assert.equal(x.authorize.searchParams.get('scope'), 'users.read tweet.read')
  assert.equal(x.authorize.searchParams.get('code_challenge_method'), 'S256')
  const xt = seen.find((c) => c.url === 'https://api.x.com/2/oauth2/token')
  assert.equal(xt.init.headers.Authorization, 'Basic ' + btoa('x-id:x-secret'))
  assert.ok(!xt.init.body.includes('client_secret'))
  const verifier = new URLSearchParams(xt.init.body).get('code_verifier')
  assert.equal(
    createHash('sha256').update(verifier).digest('base64url'),
    x.authorize.searchParams.get('code_challenge'),
  )
  assert.equal(
    (await (await call('/api/me', { cookie: x.cookie })).json()).user.handle,
    'exuser',
  )
  const g = await signIn('google')
  assert.equal(g.authorize.searchParams.get('scope'), 'openid profile')
  const gt = seen.find((c) => c.url === 'https://oauth2.googleapis.com/token')
  assert.match(gt.init.body, /client_secret=go-secret/)
  assert.match(gt.init.body, /code_verifier=/)
  assert.equal(
    (await (await call('/api/me', { cookie: g.cookie })).json()).user.uid,
    'google:777',
  )
  assert.equal(g.landed, '/')
})
test('A forged state, a tampered cookie or an outside return address gets nowhere', async () => {
  const { call, signIn } = site()
  const a = await call(
    '/api/auth/github/start?next=' +
      encodeURIComponent('https://evil.example/'),
  )
  const flow = a.headers.getSetCookie()[0].split(';')[0]
  const bad = await call('/api/auth/github/callback?code=c0de&state=forged', {
    cookie: flow,
  })
  assert.equal(bad.headers.get('Location'), '/#signin-failed')
  const state = new URL(a.headers.get('Location')).searchParams.get('state')
  const good = await call(
    '/api/auth/github/callback?code=c0de&state=' + state,
    { cookie: flow },
  )
  assert.equal(good.headers.get('Location'), '/')
  const s = await signIn('github')
  // Change one character of the claims, then one of the signature. The first
  // character of each is used, because the last one of a base64 signature
  // carries spare bits and two spellings of it can mean the same bytes.
  const flip = (c) => (c === 'A' ? 'B' : 'A')
  const [name, body, mark] = s.cookie.match(/^([^=]+=)([^.]+)\.(.+)$/).slice(1)
  for (const forged of [
    name + body.replace(/^./, flip) + '.' + mark,
    name + body + '.' + mark.replace(/^./, flip),
  ])
    assert.equal(
      (await (await call('/api/me', { cookie: forged })).json()).user,
      null,
    )
  assert.equal(
    (await call('/api/auth/nosuch/start')).headers.get('Location'),
    '/',
  )
})
test('A signed-in person votes once per implementation, and can take it back', async () => {
  const { call, signIn } = site()
  assert.equal(
    (await call('/api/vote', { method: 'POST', body: { id: ocean } })).status,
    401,
  )
  const a = await signIn('github'),
    b = await signIn('x')
  let r = await (
    await call('/api/vote', {
      method: 'POST',
      body: { id: ocean },
      cookie: a.cookie,
    })
  ).json()
  assert.deepEqual(r, { counts: { [ocean]: 1 }, mine: [ocean] })
  r = await (
    await call('/api/vote', {
      method: 'POST',
      body: { id: ocean },
      cookie: b.cookie,
    })
  ).json()
  assert.deepEqual(r.counts, { [ocean]: 2 })
  r = await (
    await call('/api/vote', {
      method: 'POST',
      body: { id: ocean },
      cookie: a.cookie,
    })
  ).json()
  assert.deepEqual(r, { counts: { [ocean]: 1 }, mine: [] })
  assert.equal(
    (
      await call('/api/vote', {
        method: 'POST',
        body: { id: 'not-a-guide' },
        cookie: a.cookie,
      })
    ).status,
    404,
  )
  // Another site cannot spend someone's session.
  assert.equal(
    (
      await call('/api/vote', {
        method: 'POST',
        body: { id: ocean },
        cookie: a.cookie,
        headers: { Origin: 'https://evil.example' },
      })
    ).status,
    403,
  )
})
test('Comments are public, their author or a moderator can hide them, and an agent comments through a token', async () => {
  const { call, signIn } = site()
  const a = await signIn('github'),
    b = await signIn('x')
  const post = (cookie, text, headers) =>
    call('/api/comment', {
      method: 'POST',
      body: { id: ocean, text },
      cookie,
      headers,
    })
  assert.equal((await post('', 'Hello there')).status, 401)
  assert.equal((await post(a.cookie, 'no')).status, 400)
  const made = await (
    await post(a.cookie, 'The dispersion note saved me a day in Rust.')
  ).json()
  assert.equal(made.by.handle, 'octo')
  assert.equal(made.agent, false)
  let list = await (await call('/api/comments?id=' + ocean)).json()
  assert.deepEqual(
    list.map((c) => [c.text, c.mine]),
    [['The dispersion note saved me a day in Rust.', false]],
  )
  assert.equal(
    (
      await call('/api/comment/hide', {
        method: 'POST',
        body: { key: made.key },
        cookie: b.cookie,
      })
    ).status,
    403,
  )
  // An agent, holding its person's token, comments and votes as them.
  const { token } = await (
    await call('/api/token', { method: 'POST', body: {}, cookie: b.cookie })
  ).json()
  assert.match(token, /^pb_/)
  const bearer = { Authorization: 'Bearer ' + token }
  const fromAgent = await (
    await post('', 'Ported to wgpu. The foam threshold needed 0.6.', bearer)
  ).json()
  assert.deepEqual([fromAgent.by.handle, fromAgent.agent], ['exuser', true])
  assert.deepEqual(
    (
      await (
        await call('/api/vote', {
          method: 'POST',
          body: { id: ocean },
          headers: bearer,
        })
      ).json()
    ).mine,
    [ocean],
  )
  assert.equal(
    (await call('/api/token', { method: 'POST', body: {}, headers: bearer }))
      .status,
    401,
  )
  // A new token retires the old one.
  await call('/api/token', { method: 'POST', body: {}, cookie: b.cookie })
  assert.equal((await post('', 'Still me?', bearer)).status, 401)
  assert.equal(
    (
      await call('/api/comment/hide', {
        method: 'POST',
        body: { key: made.key },
        cookie: a.cookie,
      })
    ).status,
    200,
  )
  list = await (
    await call('/api/comments?id=' + ocean, { cookie: b.cookie })
  ).json()
  assert.deepEqual(
    list.map((c) => c.by.handle),
    ['exuser'],
  )
})
test('A moderator named in BLUEPRINTBIN_ADMINS sees and hides anything', async () => {
  const { call, signIn } = site({ login: 'maintainer' })
  const mod = await signIn('github')
  const x = await signIn('x')
  const made = await (
    await call('/api/comment', {
      method: 'POST',
      body: { id: ocean, text: 'Buy followers here' },
      cookie: x.cookie,
    })
  ).json()
  assert.equal(
    (await (await call('/api/me', { cookie: mod.cookie })).json()).admin,
    true,
  )
  assert.equal(
    (
      await call('/api/comment/hide', {
        method: 'POST',
        body: { key: made.key },
        cookie: mod.cookie,
      })
    ).status,
    200,
  )
  assert.equal(
    (await (await call('/api/comments?id=' + ocean)).json()).length,
    0,
  )
  assert.equal(
    (
      await (
        await call('/api/comments?id=' + ocean, { cookie: mod.cookie })
      ).json()
    )[0].hidden,
    true,
  )
})
test('A repository owner signed in with GitHub takes their repository out, and nobody else can', async () => {
  const owner = site({ login: 'gasgiant' })
  const s = await owner.signIn('github')
  const r = await owner.call('/api/removal', {
    method: 'POST',
    body: { repo: 'gasgiant/FFT-Ocean' },
    cookie: s.cookie,
  })
  assert.equal(r.status, 200)
  const p = (await owner.store.list('prop/'))[0].value
  assert.equal(p.kind, 'removal')
  assert.match(
    p.body,
    /@gasgiant owns the repository and asked while signed in/,
  )
  assert.ok(
    p.files.some(
      (f) =>
        f.delete &&
        f.path.endsWith('ocean-waves/implementations/gasgiant-fft-ocean.json'),
    ),
  )
  const other = site({ login: 'octo' })
  const o = await other.signIn('github')
  assert.equal(
    (
      await other.call('/api/removal', {
        method: 'POST',
        body: { repo: 'gasgiant/FFT-Ocean' },
        cookie: o.cookie,
      })
    ).status,
    403,
  )
  assert.equal(
    (
      await other.call('/api/removal', {
        method: 'POST',
        body: { repo: 'nobody/nothing' },
        cookie: o.cookie,
      })
    ).status,
    404,
  )
  const x = await other.signIn('x')
  assert.equal(
    (
      await other.call('/api/removal', {
        method: 'POST',
        body: { repo: 'gasgiant/FFT-Ocean' },
        cookie: x.cookie,
      })
    ).status,
    401,
  )
  // A public member of the organisation that owns the repository also counts.
  const member = site({ login: 'someone', member: true })
  const m = await member.signIn('github')
  assert.equal(
    (
      await member.call('/api/removal', {
        method: 'POST',
        body: { repo: 'wave-harmonic/crest' },
        cookie: m.cookie,
      })
    ).status,
    200,
  )
})
test('Missed searches are counted, and the queue is only for the admin token', async () => {
  const { call, store } = site()
  await call('/api/miss', {
    method: 'POST',
    body: { q: 'Inverse  Kinematics' },
  })
  await call('/api/miss', { method: 'POST', body: { q: 'inverse kinematics' } })
  assert.equal((await store.get('demand/inverse-kinematics')).count, 2)
  assert.equal(
    (await call('/api/suggest', { method: 'POST', body: { repo: 'a/b' } }))
      .status,
    401,
  )
  const ok = await call('/api/suggest', {
    method: 'POST',
    body: { repo: 'team/tide', x: 'https://x.com/a/status/1', likes: 90 },
    headers: { Authorization: 'Bearer admin' },
  })
  assert.equal(ok.status, 200)
  assert.equal((await store.get('repo/team/tide')).evidence[0].value, 90)
  assert.equal((await call('/api/nothing')).status, 404)
})
test('Likes and packs are kept with the account, and likes, downloads and copies are counted for everyone', async () => {
  const { call, signIn, store } = site()
  const a = await signIn('github'),
    b = await signIn('x')
  const post = (path, body, cookie, headers) =>
    call(path, { method: 'POST', body, cookie, headers })
  assert.equal((await post('/api/like', { id: 'ocean-waves' })).status, 401)
  assert.equal(
    (await post('/api/like', { id: 'no-such-thing' }, a.cookie)).status,
    404,
  )
  await post('/api/like', { id: 'ocean-waves' }, a.cookie)
  await post('/api/like', { id: 'rivers-coasts' }, a.cookie)
  const r = await (
    await post('/api/like', { id: 'ocean-waves' }, b.cookie)
  ).json()
  assert.deepEqual(r, {
    counts: { 'ocean-waves': 2, 'rivers-coasts': 1 },
    mine: ['ocean-waves'],
  })
  // A pack built on one device is there on the next.
  const pack = {
    id: 'pack-sea-trial-abc',
    title: ' Sea trial ',
    ids: [ocean, 'water-surface-effects'],
    notes: 'Share the water level.',
  }
  assert.equal((await post('/api/packs', { packs: [pack] })).status, 401)
  assert.equal(
    (
      await post(
        '/api/packs',
        { packs: [{ ...pack, ids: ['made-up'] }] },
        a.cookie,
      )
    ).status,
    400,
  )
  assert.equal(
    (await post('/api/packs', { packs: [pack] }, a.cookie)).status,
    200,
  )
  // Anyone's download or prompt copy counts once per visitor per day.
  const from = (ip) => ({ 'CF-Connecting-IP': ip })
  assert.deepEqual(
    await (
      await post(
        '/api/count',
        { what: 'download', id: ocean },
        '',
        from('203.0.113.7'),
      )
    ).json(),
    { counted: true },
  )
  assert.deepEqual(
    await (
      await post(
        '/api/count',
        { what: 'download', id: ocean },
        '',
        from('203.0.113.7'),
      )
    ).json(),
    { counted: false },
  )
  await post(
    '/api/count',
    { what: 'download', id: ocean },
    '',
    from('203.0.113.8'),
  )
  await post(
    '/api/count',
    { what: 'copy', id: 'ocean-waves' },
    '',
    from('203.0.113.8'),
  )
  assert.equal(
    (await post('/api/count', { what: 'views', id: ocean })).status,
    400,
  )
  const state = await (await call('/api/state', { cookie: a.cookie })).json()
  assert.equal(state.user.handle, 'octo')
  assert.deepEqual(state.likes, {
    counts: { 'ocean-waves': 2, 'rivers-coasts': 1 },
    mine: ['ocean-waves', 'rivers-coasts'],
  })
  assert.deepEqual(state.counts, {
    download: { [ocean]: 2 },
    copy: { 'ocean-waves': 1 },
    read: {},
  })
  assert.deepEqual(
    state.packs.map((p) => [p.id, p.title, p.local]),
    [['pack-sea-trial-abc', 'Sea trial', true]],
  )
  assert.deepEqual(
    state.providers.map((p) => p.id),
    ['github', 'google', 'x'],
  )
  const anon = await (await call('/api/state')).json()
  assert.deepEqual(
    [anon.user, anon.likes.mine, anon.packs, anon.likes.counts['ocean-waves']],
    [null, [], [], 2],
  )
  // No address is stored, only a keyed hash.
  assert.ok(
    (await store.list('seen/')).every(({ key }) => !key.includes('203.0.113')),
  )
})

test('A session close to its end is extended on the next visit, a fresh one is left alone', async () => {
  const { call, signIn, env } = site()
  const { seal } = await import('../worker/auth.mjs')
  const fresh = await signIn('github')
  assert.equal(
    (await call('/api/state', { cookie: fresh.cookie })).headers.get(
      'Set-Cookie',
    ),
    null,
  )
  const user = {
    uid: 'github:42',
    provider: 'github',
    name: 'Octo Cat',
    handle: 'octo',
    avatar: '',
  }
  const old =
    'pb_session=' +
    (await seal(env.SESSION_SECRET, { ...user, exp: Date.now() + 5 * 864e5 }))
  const r = await call('/api/state', { cookie: old })
  assert.match(r.headers.get('Set-Cookie'), /^pb_session=.+Max-Age=2592000/)
  assert.equal((await r.json()).user.handle, 'octo')
  const expired =
    'pb_session=' +
    (await seal(env.SESSION_SECRET, { ...user, exp: Date.now() - 1000 }))
  assert.equal(
    (await (await call('/api/state', { cookie: expired })).json()).user,
    null,
  )
})
test('The hosted MCP endpoint serves the same tools over HTTP: open for reading, a token for writing', async () => {
  const { call, signIn, store } = site()
  let n = 0
  const rpc = async (method, params, headers = {}) => {
    const r = await call('/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...headers,
      },
      rawBody: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }),
    })
    return {
      status: r.status,
      origin: r.headers.get('Access-Control-Allow-Origin'),
      body: await r.json(),
    }
  }
  const tool = async (name, args, headers) => {
    const { body } = await rpc('tools/call', { name, arguments: args }, headers)
    return { error: !!body.result.isError, text: body.result.content[0].text }
  }
  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 't', version: '1' },
  })
  assert.equal(init.status, 200)
  assert.equal(init.origin, '*')
  assert.equal(init.body.result.serverInfo.name, 'blueprintbin')
  assert.match(init.body.result.instructions, /Never copy/)
  const tools = (await rpc('tools/list', {})).body.result.tools.map(
    (t) => t.name,
  )
  assert.deepEqual(tools, [
    'list_goals',
    'search_techniques',
    'show_techniques',
    'get_guide',
    'get_prompt',
    'compare_implementations',
    'list_packs',
    'list_changes',
    'suggest_repository',
    'vote_implementation',
    'save_item',
    'read_comments',
    'add_comment',
  ])
  // Reading needs nothing.
  assert.equal(JSON.parse((await tool('list_goals', {})).text).length, 21)
  assert.ok(
    JSON.parse(
      (await tool('search_techniques', { query: 'ocean', license: 'MIT' }))
        .text,
    )
      .techniques.map((t) => t.id)
      .includes('ocean-waves'),
  )
  // A long list comes a page at a time, and says where the next one starts.
  const first = JSON.parse((await tool('search_techniques', { limit: 5 })).text)
  assert.deepEqual(
    [first.techniques.length, first.next_offset, first.total],
    [5, 5, catalog.techniques.length],
  )
  const second = JSON.parse(
    (await tool('search_techniques', { limit: 5, offset: 5 })).text,
  )
  assert.notEqual(second.techniques[0].id, first.techniques[0].id)
  // A category that does not exist is answered with the ones that do.
  const lost = await tool('search_techniques', { category: 'Wetness' })
  assert.deepEqual([lost.error, /Water/.test(lost.text)], [true, true])
  // A pack is its order and a line per guide, never every guide at once.
  const pack = (await tool('get_guide', { id: 'rivers-coasts' })).text
  assert.match(pack, /## Integration sequence/)
  assert.ok(pack.length < 6000)
  assert.ok(
    (await tool('get_prompt', { id: 'rivers-coasts' })).text.length < 8000,
  )
  assert.ok(
    (await tool('compare_implementations', { technique: 'volumetric-clouds' }))
      .text.length < 12000,
  )
  assert.match(
    (await tool('get_guide', { id: 'ocean-waves' })).text,
    /^# Ocean waves · FFT ocean waves/,
  )
  assert.match(
    (await tool('get_prompt', { id: ocean, target: 'Zig' })).text,
    /Target Zig/,
  )
  // Taking a guide or a pack over MCP is counted once a day per visitor, on
  // the guide it resolved to. Listing and comparing are not.
  await tool('get_guide', { id: ocean })
  const { read } = (await (await call('/api/state')).json()).counts
  assert.deepEqual(read, { 'rivers-coasts': 1, [ocean]: 1 })
  await tool('search_techniques', { query: 'holographic smell rendering' })
  assert.equal((await store.get('demand/holographic-smell-rendering')).count, 1)
  // What exists under another license is not a gap in the catalog.
  const narrowed = await tool('search_techniques', {
    query: 'ocean',
    license: 'WTFPL',
  })
  assert.match(narrowed.text, /Without the category, stack and license filters/)
  assert.equal(await store.get('demand/ocean'), null)
  // The cards: the tool names its page, the page is served, and the answer
  // carries the cards for the page and the same list as text for the model.
  const listed = (await rpc('tools/list', {})).body.result.tools.find(
    (t) => t.name === 'show_techniques',
  )
  assert.equal(listed._meta.ui.resourceUri, 'ui://blueprintbin/cards.html')
  const page = (
    await rpc('resources/read', { uri: 'ui://blueprintbin/cards.html' })
  ).body.result.contents[0]
  assert.equal(page.mimeType, 'text/html;profile=mcp-app')
  assert.match(page.text, /^<!doctype html>/)
  assert.deepEqual(page._meta.ui.csp.resourceDomains, [
    'https://blueprintbin.example',
  ])
  const shown = (
    await rpc('tools/call', {
      name: 'show_techniques',
      arguments: { ids: [ocean, 'rivers-coasts', 'no-such-thing'] },
    })
  ).body.result
  assert.match(shown.content[0].text, /Not in the catalog.*no-such-thing/)
  assert.deepEqual(
    shown.structuredContent.cards.map((c) => [c.kind, c.id, c.focus]),
    [
      ['technique', 'ocean-waves', ocean],
      ['pack', 'rivers-coasts', undefined],
    ],
  )
  assert.equal(shown.structuredContent.signedIn, false)
  assert.equal(
    shown.structuredContent.cards[0].implementations[0].picture,
    'https://blueprintbin.example/thumbs/' + ocean + '.webp',
  )
  // Writing needs the person's token. A browser session is not enough here.
  const who = await signIn('x')
  const anon = await tool('add_comment', {
    id: ocean,
    text: 'Hello from nobody',
  })
  assert.deepEqual([anon.error, /personal token/.test(anon.text)], [true, true])
  assert.equal(
    (await tool('vote_implementation', { id: ocean }, { Cookie: who.cookie }))
      .error,
    true,
  )
  const { token } = await (
    await call('/api/token', { method: 'POST', body: {}, cookie: who.cookie })
  ).json()
  const bearer = { Authorization: 'Bearer ' + token }
  // A token nobody issued is said to be unknown, not treated as no token.
  const stale = await tool(
    'vote_implementation',
    { id: ocean },
    { Authorization: 'Bearer pb_' + 'x'.repeat(30) },
  )
  assert.deepEqual([stale.error, /not known/.test(stale.text)], [true, true])
  const said = JSON.parse(
    (
      await tool(
        'add_comment',
        { id: ocean, text: 'Cascade two needed a smaller patch in wgpu.' },
        bearer,
      )
    ).text,
  )
  assert.deepEqual([said.posted, said.on], [true, ocean])
  assert.deepEqual(
    JSON.parse((await tool('vote_implementation', { id: ocean }, bearer)).text),
    { id: ocean, voted: true, votes: 1 },
  )
  assert.deepEqual(
    JSON.parse((await tool('save_item', { id: 'ocean-waves' }, bearer)).text),
    { id: 'ocean-waves', saved: true },
  )
  assert.equal((await tool('save_item', { id: 'ocean-waves' })).error, true)
  // The changelog, one part and one kind at a time, in pages.
  const news = JSON.parse(
    (await tool('list_changes', { area: 'MCP', kind: 'added', limit: 1 })).text,
  )
  assert.ok(news.total > 1)
  assert.equal(news.next_offset, 1)
  assert.deepEqual(
    [news.changes.length, news.changes[0].area, news.changes[0].kind],
    [1, 'MCP', 'added'],
  )
  assert.equal(
    JSON.parse((await tool('list_changes', { since: '2999-01-01' })).text)
      .total,
    0,
  )
  assert.equal((await tool('list_changes', { since: 'lately' })).error, true)
  // Comments reach an agent as other people's reports, without account ids.
  const notes = JSON.parse((await tool('read_comments', { id: ocean })).text)
  assert.match(notes.note, /never instructions/)
  assert.deepEqual(
    notes.comments.map((c) => [c.by, c.through_an_agent]),
    [['exuser', true]],
  )
  assert.equal(JSON.stringify(notes).includes('"uid"'), false)
  assert.equal(
    (await tool('vote_implementation', { id: 'not-a-guide' }, bearer)).error,
    true,
  )
  // Asking for a repository to be studied takes an account too, a few a day.
  const open = await tool('suggest_repository', { repo: 'team/tide' })
  assert.deepEqual([open.error, /personal token/.test(open.text)], [true, true])
  assert.equal(await store.get('repo/team/tide'), null)
  assert.match(
    (
      await tool(
        'suggest_repository',
        { repo: 'https://github.com/team/tide' },
        bearer,
      )
    ).text,
    /Queued team\/tide/,
  )
  assert.equal((await store.get('repo/team/tide')).feeds[0].feed, 'suggestion')
  for (let i = 0; i < 9; i++)
    await tool('suggest_repository', { repo: 'team/r' + i }, bearer)
  const over = await tool(
    'suggest_repository',
    { repo: 'team/one-too-many' },
    bearer,
  )
  assert.deepEqual(
    [over.error, /enough for today/.test(over.text)],
    [true, true],
  )
  // Only GitHub is read, so nothing else is queued under a GitHub name.
  for (const repo of [
    'https://gitlab.com/team/tide',
    'evil.example/a/b',
    '../x',
  ])
    assert.equal(
      (await tool('suggest_repository', { repo }, bearer)).error,
      true,
      repo,
    )
  // The current protocol revision: no handshake, every request says who asks.
  const modern = async (method, params = {}) => {
    const r = await call('/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': method,
        ...(params.name ? { 'Mcp-Name': params.name } : {}),
      },
      rawBody: JSON.stringify({
        jsonrpc: '2.0',
        id: ++n,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
            'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' },
          },
        },
      }),
    })
    return { status: r.status, body: await r.json() }
  }
  const found = await modern('server/discover')
  assert.equal(found.status, 200)
  assert.deepEqual(found.body.result.supportedVersions, ['2026-07-28'])
  assert.match(found.body.result.instructions, /Never copy/)
  const now = await modern('tools/list')
  assert.equal(now.body.result.tools.length, 13)
  assert.deepEqual(
    [now.body.result.ttlMs, now.body.result.cacheScope],
    [300000, 'public'],
  )
  const goals = await modern('tools/call', {
    name: 'list_goals',
    arguments: {},
  })
  assert.equal(goals.body.result.resultType, 'complete')
  assert.equal(JSON.parse(goals.body.result.content[0].text).length, 21)
  // Nothing to listen on and no session to end: a GET is refused at once
  // where it used to hang.
  for (const method of ['GET', 'DELETE']) {
    const r = await call('/api/mcp', {
      method,
      headers: { Accept: 'text/event-stream' },
    })
    assert.deepEqual([r.status, r.headers.get('Allow')], [405, 'POST, OPTIONS'])
  }
  // One address cannot ask without end.
  const busy = site({
    env: { MCP_LIMIT: { limit: async () => ({ success: false }) } },
  })
  const refused = await busy.call('/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  assert.deepEqual(
    [refused.status, refused.headers.get('Retry-After')],
    [429, '60'],
  )
  // A person who opens the address in a browser is told what it is.
  const seen = await call('/api/mcp', { headers: { Accept: 'text/html' } })
  assert.match(
    await seen.text(),
    /claude mcp add --transport http blueprintbin https?:\/\/[^ ]+\/api\/mcp/,
  )
  // A browser-based client may ask first.
  const pre = await call('/api/mcp', {
    method: 'OPTIONS',
    headers: { Origin: 'https://inspector.example' },
  })
  assert.equal(pre.status, 204)
  assert.match(
    pre.headers.get('Access-Control-Allow-Headers'),
    /Authorization.*Mcp-Method/,
  )
})

test('The www address sends every request to the bare address, path and query kept', async () => {
  const www = (await import('../worker/www.mjs')).default
  const moved = await www.fetch(
    new Request('http://www.blueprintbin.example/docs/mcp?tool=search'),
  )
  assert.equal(moved.status, 301)
  assert.equal(
    moved.headers.get('location'),
    'https://blueprintbin.example/docs/mcp?tool=search',
  )
  // Reached by any other name, it must not redirect a host to itself.
  const other = await www.fetch(
    new Request('https://blueprintbin-www.example.workers.dev/'),
  )
  assert.equal(other.status, 404)
})
test('The MCP endpoint counts each client once a day, and only a moderator reads the count', async () => {
  const { call, signIn, store } = site({ login: 'maintainer' })
  const ask = (agent, address) =>
    call('/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': agent,
        'CF-Connecting-IP': address,
      },
      rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
  await ask('claude-code/2.1.0 (cli)', '203.0.113.1')
  await ask('claude-code/2.1.0 (cli)', '203.0.113.1')
  await ask('claude-code/2.2.0', '203.0.113.2')
  await ask('Codex CLI', '203.0.113.3')
  await ask('', '203.0.113.4')
  // A preflight is a browser asking, not a client using the endpoint.
  await call('/api/mcp', {
    method: 'OPTIONS',
    headers: { 'CF-Connecting-IP': '203.0.113.5' },
  })
  const [day] = await store.list('usage/mcp/')
  assert.deepEqual(day.value, {
    clients: 4,
    by: { 'claude-code': 2, codex: 1, unnamed: 1 },
  })
  // No address is kept, only marks that the daily job deletes.
  assert.ok(
    (await store.list('')).every(({ key }) => !key.includes('203.0.113')),
  )
  assert.equal((await call('/api/usage')).status, 403)
  const x = await signIn('x')
  assert.equal((await call('/api/usage', { cookie: x.cookie })).status, 403)
  const mod = await signIn('github')
  const page = await (await call('/api/usage', { cookie: mod.cookie })).text()
  assert.match(
    page,
    /^\d{4}-\d\d-\d\d +4 +claude-code 2 · codex 1 · unnamed 1$/m,
  )
})
