// Blueprint Bin on Cloudflare: one Worker serves the published site from dist/,
// answers a small API under /api, and runs the content pipeline on a schedule
// with its ledger in D1. Every key lives in Worker secrets:
//
//   OPENAI_API_KEY, GEMINI_API_KEY      model calls
//   BLUEPRINTBIN_GITHUB_TOKEN               reads GitHub, opens pull requests
//   X_BEARER_TOKEN, REDDIT_CLIENT_*     optional feeds
//   ADMIN_TOKEN                         guards the manual triggers
//   SESSION_SECRET                      signs sign-in cookies
//   GITHUB_CLIENT_*, GOOGLE_CLIENT_*, X_CLIENT_*   optional sign-in providers
//
// BLUEPRINTBIN_REPO in wrangler.jsonc names the Blueprint Bin repository, and
// BLUEPRINTBIN_ADMINS the moderators, such as "github:someone,x:someone".
import { createContext, tick } from '../pipeline/run.mjs'
import { digest } from '../pipeline/digest.mjs'
import { sight } from '../pipeline/feeds.mjs'
import { removal } from '../pipeline/optout.mjs'
import { slug } from '../lib/format.mjs'
import { d1Store } from './store.mjs'
import * as auth from './auth.mjs'
import * as social from './social.mjs'
import { serve as mcp } from './mcp.mjs'
import * as crew from './crew.mjs'
import settings from '../pipeline.config.json' with { type: 'json' }
function context(env, store, fetch = globalThis.fetch, hooks = {}) {
  let catalog
  return createContext({
    ...hooks,
    env,
    file: settings,
    store,
    fetch,
    // The catalog this deployment was built with, read once per invocation.
    catalog: () =>
      (catalog ||= env.ASSETS.fetch('https://assets.local/catalog.json').then(
        (r) => {
          if (!r.ok) throw Error('catalog.json is missing from the build')
          return r.json()
        },
      )),
    // The card-size pictures this deployment was built with.
    pictures: async (ids) =>
      (
        await Promise.all(
          ids.map(async (id) => {
            const r = await env.ASSETS.fetch(
              'https://assets.local/thumbs/' + id + '.webp',
            )
            if (!r.ok) return null
            const bytes = new Uint8Array(await r.arrayBuffer())
            let binary = ''
            for (let i = 0; i < bytes.length; i += 8192)
              binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
            return { mime: 'image/webp', base64: btoa(binary) }
          }),
        )
      ).filter(Boolean),
    log: (m) => console.log(m),
  })
}
// One issue on the repository always holds the latest digest.
async function publish(ctx) {
  const { markdown } = await digest(ctx)
  if (!ctx.cfg.repo || !ctx.cfg.keys.github) return
  const [issue] = await ctx.gh.issues(ctx.cfg.repo, 'pipeline-digest')
  if (issue)
    await ctx.gh.api('repos/' + ctx.cfg.repo + '/issues/' + issue.number, {
      method: 'PATCH',
      body: { body: markdown },
    })
  else
    await ctx.gh.api('repos/' + ctx.cfg.repo + '/issues', {
      method: 'POST',
      body: {
        title: 'Pipeline digest',
        body: markdown,
        labels: ['pipeline-digest'],
      },
    })
}
const jobs = {
  // Hourly, no model: find, sort, and pick up what reviewers decided.
  hourly: (ctx) => tick(ctx, { stages: ['discover', 'triage', 'sync'] }),
  // Every ten minutes: one map or one draft, under the day's caps.
  work: async (ctx) => {
    if (!ctx.cfg.keys.openai && !ctx.cfg.keys.gemini)
      return { skipped: 'no model key is set' }
    const mapped = await tick(ctx, { stages: ['draft'], drafts: 1 })
    return mapped.drafted ? mapped : tick(ctx, { stages: ['map'], maps: 1 })
  },
  // Daily: tidy up, then post the digest. Guides are compared with their
  // repositories by the daily check in .github/workflows/upkeep.yml, which
  // can write to the catalog.
  daily: async (ctx) => {
    const report = { forgotten: await social.forget(ctx.store) }
    await publish(ctx)
    return report
  },
}
// Each job belongs to one of the crew, who opens it with a line and closes it
// with what came of it. A run that found nothing to do is a quiet check-in.
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
const duty = {
  hourly: {
    agent: 'scout',
    opening: 'Making the rounds of the feeds',
    closing(r) {
      const feeds = Object.values(r.discover || {})
      const added = feeds.reduce((n, f) => n + (f.added || 0), 0)
      const down = feeds.filter((f) => f.error).length
      const { triaged = 0, rejected = 0, waiting = 0 } = r.triage || {}
      const settled = r.settled || 0
      if (!added && !triaged && !rejected && !settled)
        return {
          quiet: true,
          summary:
            'Read ' + plural(feeds.length, 'feed') + ', nothing new to report.',
        }
      return {
        summary:
          [
            'Read ' + plural(feeds.length, 'feed'),
            added &&
              'spotted ' +
                added +
                (added === 1 ? ' new repository' : ' new repositories'),
            triaged && 'queued ' + triaged + ' for a guide',
            rejected && 'turned ' + rejected + ' away',
            waiting && 'left ' + waiting + ' waiting on a traction check',
            settled && 'filed ' + plural(settled, 'review decision'),
            down && plural(down, 'feed') + ' did not answer',
          ]
            .filter(Boolean)
            .join(', ') + '.',
      }
    },
  },
  work: {
    agent: 'librarian',
    opening: 'Checking the queue',
    closing(r, made) {
      if (r.skipped)
        return { quiet: true, summary: 'Waiting: ' + r.skipped + '.' }
      if (made.proposals.length)
        return {
          summary:
            'Wrote ' +
            made.proposals.map((p) => p.title).join(', ') +
            ' and opened it for review.',
          touched: made.proposals,
        }
      if (r.drafted)
        return {
          summary:
            'Drafted a guide that did not pass its audit. It waits in the backlog.',
        }
      if (r.mapped && made.maps.length)
        return { summary: 'Mapped ' + made.maps.join('; ') + '.' }
      return {
        quiet: true,
        summary: r.stopped || 'The queue is empty.',
      }
    },
  },
  daily: {
    agent: 'bookkeeper',
    opening: 'Tidying the ledger and writing the digest',
    closing: (r) => ({
      summary:
        'Posted the daily digest' +
        (r.forgotten
          ? ' and cleared ' + plural(r.forgotten, 'stale record') + '.'
          : '.'),
    }),
  },
}
// Keeping the record never gets in the way of the work.
const gently = (rec) =>
  Object.fromEntries(
    Object.entries(rec).map(([k, f]) => [
      k,
      (...a) => f(...a).catch((e) => console.log('crew', e.message)),
    ]),
  )
async function run(name, env, store, fetch) {
  // A draft can take minutes; an overlapping run would redo the same work.
  if (store.lease && !(await store.lease(name, 14 * 60 * 1000)))
    return { skipped: 'already running' }
  const rec = gently(crew.recorder(store))
  const made = { proposals: [], maps: [] }
  const ctx = context(env, store, fetch, { say: rec.say, done: rec.finish })
  // What the stages log on their way out names what was made.
  const log = ctx.log
  ctx.log = (m) => {
    log(m)
    const p = String(m).match(/^propose (.+?)(?: → (\S+))?$/)
    if (p) made.proposals.push({ title: p[1], url: p[2] || '' })
    const mapped = String(m).match(/^map (.+)$/)
    if (mapped) made.maps.push(mapped[1])
  }
  const { agent, opening, closing } = duty[name]
  try {
    await rec.start(agent, { text: opening })
    const result = await jobs[name](ctx)
    await rec.finish(agent, closing(result, made))
    await rec.close()
    return result
  } catch (e) {
    await rec.close({ ok: false, error: e.message })
    throw e
  } finally {
    await store.release?.(name)
  }
}
const json = (v, status = 200, headers = {}) =>
  new Response(JSON.stringify(v, null, 1), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  })
// store and fetch are passed in so the same handler runs in tests.
// A search that found nothing is demand: the pipeline looks for what people
// asked for and did not get.
async function missed(store, q) {
  const term = String(q || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  if (slug(term).length < 3) return false
  const key = 'demand/' + slug(term)
  const row = (await store.get(key)) || { term, count: 0 }
  await store.put(key, {
    ...row,
    count: row.count + 1,
    at: new Date().toISOString(),
  })
  return true
}
// A visitor is an opaque hash, never an address.
const visitor = async (request, env) =>
  (
    await auth.sha256(
      (env.SESSION_SECRET || '') +
        (request.headers.get('CF-Connecting-IP') || 'local'),
    )
  ).slice(0, 16)
export async function handle(request, env, { store, fetch }) {
  const url = new URL(request.url)
  const path = url.pathname
  const is = (method, route) => request.method === method && path === route
  const body = () => request.json().catch(() => ({}))
  // The crew's page has an address that is easy to say.
  if (is('GET', '/agents'))
    return Response.redirect(url.origin + (crew.shown ? '/crew' : '/'), 302)
  // Every page of the site is the same document, which reads its address:
  // /crew, /docs/mcp, /<guide id>. Files are served before this code runs,
  // so what arrives here without an extension is a page.
  if (
    ['GET', 'HEAD'].includes(request.method) &&
    !path.startsWith('/api/') &&
    !/\.\w+$/.test(path) &&
    env.ASSETS
  )
    return env.ASSETS.fetch(new Request(url.origin + '/', request))
  // Who is on duty and what they are doing. Public, and read often.
  if (is('GET', '/api/agents')) {
    const { models, cfg } = context(env, store, fetch)
    return json(
      await crew.roster(store, {
        brief: url.searchParams.has('brief'),
        // What each stage really runs on here, fallbacks included.
        model(stage) {
          if (stage === 'illustrate')
            return models.canIllustrate()
              ? cfg.models.illustrate.split(':').pop()
              : ''
          try {
            return models.pick(stage).model
          } catch {
            return ''
          }
        },
      }),
      200,
      { 'Cache-Control': 'no-store' },
    )
  }
  // A workflow on GitHub Actions says what its agent is doing. The token is
  // one GitHub signed for that run, made out to this site.
  if (is('POST', '/api/agents/report')) {
    const who = await crew
      .verify((request.headers.get('Authorization') || '').slice(7), {
        repo: env.BLUEPRINTBIN_REPO,
        audience: url.origin,
        fetch,
      })
      .catch(() => null)
    if (!who) return json({ error: 'Unauthorized' }, 401)
    const done = await crew.report(store, who, await body())
    return json(done, done.status || 200)
  }
  // Agents: the catalog's tools over MCP. A token, never a cookie, says who.
  if (path === '/api/mcp') {
    // Someone opened the address in a browser.
    if (
      request.method === 'GET' &&
      (request.headers.get('Accept') || '').includes('text/html')
    )
      return new Response(
        'This is the Blueprint Bin MCP endpoint, for agents.\n\nClaude app, with cards in the chat: Settings, Connectors, Add custom connector, and paste the address of this page.\n\nCoding agents, text only:\n\n  claude mcp add --transport http blueprintbin ' +
          url.origin +
          '/api/mcp\n  codex mcp add blueprintbin --url ' +
          url.origin +
          '/api/mcp\n\nAny other agent: add it as a remote MCP server (streamable HTTP).\n',
        { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
      )
    // One address may ask often, never without end.
    const ip = request.headers.get('CF-Connecting-IP') || 'local'
    if (env.MCP_LIMIT && !(await env.MCP_LIMIT.limit({ key: ip })).success)
      return json(
        {
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: 'Too many requests. Wait a minute and try again.',
          },
          id: null,
        },
        429,
        { 'Retry-After': '60', 'Access-Control-Allow-Origin': '*' },
      )
    if (request.method === 'POST')
      await social
        .client(
          store,
          await visitor(request, env),
          request.headers.get('User-Agent'),
        )
        .catch((e) => console.log('error', e.stack || e.message))
    const ctx = context(env, store, fetch)
    // A token says who is asking. One that is sent and not known is said to
    // be so, or its owner is left wondering why nothing they do is kept.
    const sent = request.headers.has('Authorization')
    const user = sent ? await auth.whoami(request, env, store) : null
    const has = async (kinds, id) => {
      const c = await ctx.catalog()
      return kinds.some((k) => c[k].some((x) => x.id === id))
    }
    const need = () => {
      if (!user)
        throw Error(
          sent
            ? 'This token is not known. It may have been replaced by a newer one. Create a token from your account menu on ' +
                url.origin +
                ' and connect again with it.'
            : 'This needs a personal token. Create one from your account menu on ' +
                url.origin +
                ' and send it as "Authorization: Bearer pb_...".',
        )
    }
    return mcp(request, {
      library: () => ctx.catalog(),
      // Recording what was asked for and not found costs a write, so one
      // address gets a few a minute.
      miss: async (term) =>
        (!env.MISS_LIMIT ||
          (await env.MISS_LIMIT.limit({ key: ip })).success) &&
        missed(store, term),
      async suggest(repo, note) {
        need()
        await social.ask(store, user)
        await sight(ctx, {
          repo,
          feed: 'suggestion',
          url: 'https://github.com/' + repo,
          note: note || 'suggested by an agent',
        })
        return 'Queued ' + repo + ' for the content pipeline.'
      },
      async vote(id) {
        need()
        const ok = await has(['specs'], id)
        return social.vote(store, user, id, () => ok)
      },
      async save(id) {
        need()
        const ok = await has(['techniques', 'specs', 'packs'], id)
        return social.like(store, user, id, () => ok)
      },
      comments: (id) =>
        social.comments(
          store,
          env,
          user,
          String(id).replace(/[^a-z0-9-]/g, ''),
        ),
      async comment(id, text) {
        need()
        const ok = await has(['specs'], id)
        return social.comment(store, user, id, text, () => ok)
      },
      counts: async () => (await social.votes(store, null)).counts,
      // An agent took this guide or pack. A count that fails to save must not
      // cost the agent its answer.
      used: async (id) =>
        social
          .count(store, 'read', id, await visitor(request, env), () => true)
          .catch((e) => console.log('error', e.stack || e.message)),
      viewer: async () => user,
      site: url.origin,
      changes: async () => {
        const r = await env.ASSETS.fetch('https://assets.local/changelog.json')
        if (!r.ok) throw Error('changelog.json is missing from the build')
        return r.json()
      },
      view: async () => {
        const r = await env.ASSETS.fetch('https://assets.local/mcp-app.html')
        if (!r.ok) throw Error('mcp-app.html is missing from the build')
        return r.text()
      },
    })
  }
  // Changes from a browser must come from this site's own pages.
  if (
    request.method === 'POST' &&
    request.headers.get('Origin') &&
    request.headers.get('Origin') !== url.origin
  )
    return json({ error: 'Cross-site request refused' }, 403)
  try {
    if (is('GET', '/api/status')) {
      const { markdown } = await digest(context(env, store, fetch))
      return new Response(markdown, {
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      })
    }
    if (is('GET', '/api/status.json'))
      return json((await digest(context(env, store, fetch))).data)
    // The site reports a search that found nothing. That is the demand signal.
    if (is('POST', '/api/miss'))
      return (await missed(store, (await body()).q))
        ? json({ ok: true })
        : json({ error: 'Too short' }, 400)
    // Sign-in.
    const flow = path.match(/^\/api\/auth\/([a-z]+)\/(start|callback)$/)
    if (flow && request.method === 'GET') {
      // A stand-in account for trying the site on a developer's machine.
      if (flow[1] === 'dev' && env.DEV_LOGIN === '1' && flow[2] === 'start') {
        const name = (url.searchParams.get('name') || 'tester').slice(0, 30)
        const user = {
          uid: 'dev:' + slug(name),
          provider: 'dev',
          name,
          handle: slug(name),
          avatar: '',
        }
        await store.put('user/' + user.uid, {
          ...user,
          joined: new Date().toISOString(),
        })
        return new Response(null, {
          status: 302,
          headers: {
            Location: auth.safe(url.searchParams.get('next')),
            'Set-Cookie': await auth.session(url, env, user),
          },
        })
      }
      return flow[2] === 'start'
        ? auth.start(request, env, flow[1])
        : auth.callback(request, env, flow[1], store, fetch)
    }
    if (is('POST', '/api/auth/signout'))
      return json({ ok: true }, 200, { 'Set-Cookie': auth.signout(request) })
    const user = await auth.whoami(request, env, store)
    if (is('GET', '/api/me'))
      return json({
        user,
        admin: auth.isAdmin(env, user),
        providers: [
          ...auth.enabled(env).map((id) => ({
            id,
            name: auth.providers[id].name,
          })),
          ...(env.DEV_LOGIN === '1' && env.SESSION_SECRET
            ? [{ id: 'dev', name: 'Test account' }]
            : []),
        ],
      })
    // Votes and comments.
    const ctx = context(env, store, fetch)
    const exists = async () => {
      const ids = new Set((await ctx.catalog()).specs.map((s) => s.id))
      return (id) => ids.has(id)
    }
    // Every id something can be attached to: techniques, guides and packs.
    const known = async () => {
      const c = await ctx.catalog()
      const ids = new Set(
        [...c.techniques, ...c.specs, ...c.packs].map((x) => x.id),
      )
      return (id) => ids.has(id)
    }
    const who = {
      user,
      admin: auth.isAdmin(env, user),
      providers: [
        ...auth.enabled(env).map((id) => ({
          id,
          name: auth.providers[id].name,
        })),
        ...(env.DEV_LOGIN === '1' && env.SESSION_SECRET
          ? [{ id: 'dev', name: 'Test account' }]
          : []),
      ],
    }
    // Everything the page needs to draw itself, in one request.
    if (is('GET', '/api/state')) {
      const fresh = await auth.renew(request, env)
      return json(
        {
          ...who,
          votes: await social.votes(store, user),
          likes: await social.likes(store, user),
          counts: await social.counts(store),
          packs: await social.shelf(store, user),
        },
        200,
        fresh ? { 'Set-Cookie': fresh } : {},
      )
    }
    if (is('POST', '/api/like'))
      return json(
        await social.like(store, user, (await body()).id, await known()),
      )
    if (is('POST', '/api/packs'))
      return json(
        await social.keep(store, user, (await body()).packs, await known()),
      )
    if (is('POST', '/api/count')) {
      const b = await body()
      return json(
        await social.count(
          store,
          b.what,
          b.id,
          await visitor(request, env),
          await known(),
        ),
      )
    }
    // Who uses the MCP endpoint, for moderators.
    if (is('GET', '/api/usage')) {
      if (!who.admin) return json({ error: 'Moderators only.' }, 403)
      return new Response(await social.usage(store), {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }
    if (is('GET', '/api/votes')) return json(await social.votes(store, user))
    if (is('POST', '/api/vote'))
      return json(
        await social.vote(store, user, (await body()).id, await exists()),
      )
    if (is('GET', '/api/comments'))
      return json(
        await social.comments(
          store,
          env,
          user,
          String(url.searchParams.get('id') || '').replace(/[^a-z0-9-]/g, ''),
        ),
      )
    if (is('POST', '/api/comment')) {
      const b = await body()
      return json(
        await social.comment(store, user, b.id, b.text, await exists()),
      )
    }
    if (is('POST', '/api/comment/hide'))
      return json(await social.hide(store, env, user, (await body()).key))
    if (is('POST', '/api/token')) return json(await social.mint(store, user))
    // A repository's owner, signed in with GitHub, takes it out.
    if (is('POST', '/api/removal')) {
      const repo = String((await body()).repo || '')
      const mine = (await ctx.catalog()).specs.some(
        (s) => s.repo.toLowerCase() === repo.toLowerCase(),
      )
      if (!user || user.provider !== 'github' || user.agent)
        return json(
          { error: 'Sign in with GitHub to remove a repository.' },
          401,
        )
      if (!mine)
        return json({ error: 'That repository is not in the catalog.' }, 404)
      const [owner] = repo.split('/')
      let proof =
        owner.toLowerCase() === user.handle.toLowerCase()
          ? '@' +
            user.handle +
            ' owns the repository and asked while signed in.'
          : ''
      if (!proof)
        try {
          await ctx.gh.api('orgs/' + owner + '/public_members/' + user.handle)
          proof =
            '@' +
            user.handle +
            ' is a public member of ' +
            owner +
            ' and asked while signed in.'
        } catch {
          return json(
            {
              error:
                'Sign in as the owner of that repository, or as a public member of its organisation.',
            },
            403,
          )
        }
      const p = await removal(
        ctx,
        repo,
        'Requested on the site by @' + user.handle + '.',
        {
          verified: proof,
        },
      )
      return json({ ok: true, pr: p.pr?.url || null })
    }
    // Everything below changes the queue and needs the admin token.
    if (is('POST', '/api/run') || is('POST', '/api/suggest')) {
      if (
        !env.ADMIN_TOKEN ||
        request.headers.get('Authorization') !== 'Bearer ' + env.ADMIN_TOKEN
      )
        return json({ error: 'Unauthorized' }, 401)
      const b = await body()
      if (path === '/api/run')
        return jobs[b.job]
          ? json(await run(b.job, env, store, fetch))
          : json({ error: 'job must be hourly, work or daily' }, 400)
      if (!/^[A-Za-z0-9-]+\/[\w.-]+$/.test(b.repo || ''))
        return json({ error: 'repo must be owner/name' }, 400)
      await sight(ctx, {
        repo: b.repo,
        feed: 'suggestion',
        url: 'https://github.com/' + b.repo,
        note: String(b.note || 'suggested by a maintainer').slice(0, 140),
        evidence: b.x
          ? {
              type: 'x',
              value: Number(b.likes) || 0,
              url: String(b.x),
              note: 'supplied with the suggestion',
            }
          : { type: 'vouched', url: '', note: 'a maintainer' },
      })
      return json({ ok: true })
    }
    return json({ error: 'Not found' }, 404)
  } catch (e) {
    if (e.status) return json({ error: e.message }, e.status)
    console.log('error', e.stack || e.message)
    return json({ error: 'Something went wrong.' }, 500)
  }
}
export default {
  async scheduled(controller, env) {
    const name = {
      '7 * * * *': 'hourly',
      '*/10 * * * *': 'work',
      '23 4 * * *': 'daily',
    }[controller.cron]
    if (name)
      console.log(name, JSON.stringify(await run(name, env, d1Store(env.DB))))
  },
  fetch: (request, env) =>
    handle(request, env, { store: d1Store(env.DB), fetch }),
}
