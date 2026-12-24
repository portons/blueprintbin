// The crew: every automated job that keeps Blueprint Bin going, with a duty,
// a schedule and a record of what it did. One that thinks with a model (it
// has a stage) is an agent and has a name. The rest are plain code and are
// shown apart, as the clockwork. The Worker's own
// jobs write here as they run. The jobs on GitHub Actions report over
// /api/agents/report, signed by GitHub itself, so no key is shared.
//
//   agent/<id>                 where one agent stands, and its recent runs
//   agentlog/<time>-<id>       one line of the activity feed
// Whether visitors see the crew. Off while the agents have no model credit
// to work with: the jobs still report, and the page comes back by turning
// this on here and in public/ui.js.
export const shown = false
export const crew = [
  {
    id: 'scout',
    name: 'Feed reader',
    icon: 'radar',
    hue: 196,
    duty: 'Reads the feeds and the repositories people suggest, and decides which deserve a guide.',
    when: 'Every hour',
    every: { minutes: 60, at: 7 },
  },
  {
    id: 'librarian',
    // The pipeline stage whose model does this agent's thinking.
    stage: 'draft',
    name: 'The Librarian',
    icon: 'book-open-text',
    hue: 152,
    duty: 'Maps each new repository and writes its guides from the source.',
    when: 'Every ten minutes',
    every: { minutes: 10, at: 0 },
  },
  {
    id: 'auditor',
    stage: 'verify',
    name: 'The Auditor',
    icon: 'scan-search',
    hue: 44,
    duty: 'Checks every claim in a draft against the lines of code it cites.',
    when: 'After every draft',
  },
  {
    id: 'illustrator',
    stage: 'illustrate',
    name: 'The Illustrator',
    icon: 'palette',
    hue: 322,
    duty: 'Draws the picture for each new guide.',
    when: 'With each new guide',
  },
  {
    id: 'watch',
    stage: 'draft',
    name: 'The Night Watch',
    icon: 'moon-star',
    hue: 258,
    duty: 'Compares every guide with its repository once a day and brings it up to date.',
    when: 'Every day',
    daily: [5, 41],
    // A full check with rewrites can take two hours.
    patience: 150,
  },
  {
    id: 'inspector',
    name: 'Pull request check',
    icon: 'clipboard-check',
    hue: 18,
    duty: 'Reads each pull request and reports on its citations, licenses and copied code.',
    when: 'On every pull request',
  },
  {
    id: 'courier',
    name: 'Deploy',
    icon: 'rocket',
    hue: 210,
    duty: 'Tests every change to main and ships it to the live site.',
    when: 'On every change',
  },
  {
    id: 'bookkeeper',
    name: 'Daily digest',
    icon: 'notebook-pen',
    hue: 88,
    duty: 'Tidies the ledger and posts the daily digest of what was found, written and spent.',
    when: 'Every day',
    daily: [4, 23],
  },
]
const known = new Map(crew.map((a) => [a.id, a]))
const STEPS = 24
const RUNS = 6
const DAYS = 14
const FEED = 80
const clip = (v, n) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
const iso = (ms) => new Date(ms).toISOString()
// A link out is only ever to GitHub.
const link = (v) =>
  /^https:\/\/github\.com\/[\w./#?=&%-]+$/.test(String(v || ''))
    ? String(v).slice(0, 300)
    : ''
// What a run touched: a guide on the site (id), or a pull request (url).
const touched = (list) =>
  (Array.isArray(list) ? list : [])
    .slice(0, 40)
    .map((t) => ({
      title: clip(t?.title, 120),
      ...(/^[a-z0-9-]{3,160}$/.test(t?.id || '') ? { id: t.id } : {}),
      ...(link(t?.url) ? { url: link(t.url) } : {}),
      // The upstream commits that caused it.
      ...(link(t?.cause) ? { cause: link(t.cause) } : {}),
    }))
    .filter((t) => t.title)
// What one line is about: a repository on GitHub, a guide on the site.
const subject = (a) => ({
  ...(/^[A-Za-z0-9-]+\/[\w.-]+$/.test(a?.repo || '') ? { repo: a.repo } : {}),
  ...(/^[a-z0-9-]{3,160}$/.test(a?.id || '') && clip(a.title, 120)
    ? { id: a.id, title: clip(a.title, 120) }
    : {}),
  ...(link(a?.cause) ? { cause: link(a.cause) } : {}),
})
// When an agent with a schedule runs next, in UTC like the schedules.
export function next(agent, now) {
  const d = new Date(now)
  if (agent.daily) {
    const [h, m] = agent.daily
    const t = Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate(),
      h,
      m,
    )
    return iso(t > now ? t : t + 864e5)
  }
  if (agent.every) {
    const step = agent.every.minutes * 6e4
    const t = Math.floor(now / step) * step + agent.every.at * 6e4
    return iso(t > now ? t : t + step)
  }
  return null
}
// Writes what the agents do. One recorder lives for one job, keeps each
// agent's document in hand, and saves it a few times a second at most.
export function recorder(store, { now = Date.now, pace = 1500 } = {}) {
  const docs = new Map()
  const saved = new Map()
  const doc = async (id) => {
    if (!docs.has(id))
      docs.set(id, (await store.get('agent/' + id)) || { runs: [], days: {} })
    return docs.get(id)
  }
  const save = async (id, force) => {
    if (!force && now() - (saved.get(id) || 0) < pace) return
    saved.set(id, now())
    await store.put('agent/' + id, docs.get(id))
  }
  const today = (d) => {
    const key = iso(now()).slice(0, 10)
    d.days ||= {}
    d.days[key] ||= { jobs: 0, failed: 0, checks: 0 }
    for (const k of Object.keys(d.days).sort().slice(0, -DAYS)) delete d.days[k]
    return d.days[key]
  }
  const api = {
    async start(id, { url = '', text = '' } = {}) {
      if (!known.has(id)) return
      const d = await doc(id)
      d.run = { started: iso(now()), steps: [], url: link(url) }
      if (text) d.run.steps.push({ at: d.run.started, text: clip(text, 240) })
      await save(id, true)
    },
    // One line of what the agent is doing now. An agent that was not
    // running starts.
    // about: { repo, id, title } names the repository and the guide the line
    // is about, so the page can link them where the line mentions them.
    async say(id, text, { force = false, ...about } = {}) {
      if (!known.has(id) || !clip(text, 240)) return
      const d = await doc(id)
      const fresh = !d.run
      d.run ||= { started: iso(now()), steps: [], url: '' }
      d.run.steps.push({
        at: iso(now()),
        text: clip(text, 240),
        ...subject(about),
      })
      d.run.steps = d.run.steps.slice(-STEPS)
      await save(id, fresh || force)
    },
    // quiet: it looked and there was nothing to do. That moves "checked in"
    // and leaves the last real job where it was.
    async finish(
      id,
      {
        ok = true,
        summary = '',
        error = '',
        quiet = false,
        url = '',
        ...more
      } = {},
    ) {
      if (!known.has(id)) return
      const d = await doc(id)
      const run = d.run || { started: iso(now()), steps: [], url: '' }
      delete d.run
      const at = iso(now())
      const day = today(d)
      if (quiet && ok) {
        day.checks++
        d.checked = { at, note: clip(summary, 200) }
        return save(id, true)
      }
      const done = {
        started: run.started,
        ended: at,
        ok: !!ok,
        summary: clip(summary, 300),
        error: ok ? '' : clip(error || 'It stopped without saying why.', 300),
        steps: run.steps,
        touched: touched(more.touched),
        url: link(url) || run.url,
      }
      day.jobs++
      if (!ok) day.failed++
      d.runs = [done, ...(d.runs || [])].slice(0, RUNS)
      d.checked = { at, note: '' }
      await save(id, true)
      await store.put('agentlog/' + at + '-' + id, {
        at,
        agent: id,
        ok: done.ok,
        text: done.ok ? done.summary : done.error,
        touched: done.touched,
        url: done.url,
      })
      const log = await store.list('agentlog/')
      for (const { key } of log.slice(0, Math.max(0, log.length - FEED)))
        await store.del(key)
    },
    // Whoever is still running when the job ends is done.
    async close(result = {}) {
      for (const [id, d] of docs) if (d.run) await api.finish(id, result)
    },
  }
  return api
}
// Everything the page shows, in one answer.
// model(stage): the model that stage runs on in this deployment, or ''.
export async function roster(
  store,
  { now = Date.now(), brief = false, model = () => '' } = {},
) {
  const rows = new Map(
    (await store.list('agent/')).map(({ key, value }) => [key.slice(6), value]),
  )
  const agents = crew.map((a) => {
    const d = rows.get(a.id) || {}
    // A run that never said it ended is taken to be over.
    const live =
      d.run &&
      now - Date.parse(d.run.started) < (a.patience || 30) * 6e4 &&
      d.run
    const last = d.runs?.[0] || null
    const days = []
    for (let i = DAYS - 1; i >= 0; i--) {
      const date = iso(now - i * 864e5).slice(0, 10)
      days.push({ date, jobs: 0, failed: 0, checks: 0, ...d.days?.[date] })
    }
    return {
      id: a.id,
      name: a.name,
      icon: a.icon,
      hue: a.hue,
      duty: a.duty,
      when: a.when,
      kind: a.stage ? 'agent' : 'job',
      // A job with no stage is plain code: it calls no model.
      model: a.stage ? model(a.stage) || 'not set' : '',
      next: next(a, now),
      state: live
        ? 'running'
        : last && !last.ok
          ? 'failed'
          : last || d.checked
            ? 'idle'
            : 'new',
      run: live
        ? brief
          ? { started: live.started, steps: live.steps.slice(-1) }
          : live
        : null,
      last: last && brief ? { ...last, steps: [] } : last,
      checked: d.checked || null,
      ...(brief ? {} : { days, runs: (d.runs || []).slice(1) }),
    }
  })
  return {
    now: iso(now),
    // Agents at work. A plain job that is running is not counted.
    working: agents.filter((a) => a.kind === 'agent' && a.state === 'running')
      .length,
    agents,
    ...(brief
      ? {}
      : {
          feed: (await store.list('agentlog/'))
            .map((x) => x.value)
            .reverse()
            .slice(0, 40),
        }),
  }
}
// GitHub signs a short-lived token for every workflow run, naming the
// repository and the workflow file. That is all a report has to prove.
const ISSUER = 'https://token.actions.githubusercontent.com'
const workflows = {
  'upkeep.yml': ['watch'],
  'ci.yml': ['courier'],
  'guide-check.yml': ['inspector'],
}
let keys = { at: 0, list: [] }
const bytes = (b64url) =>
  Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  )
const parse = (part) => JSON.parse(new TextDecoder().decode(bytes(part)))
export async function verify(
  token,
  { repo, audience, fetch = globalThis.fetch, now = Date.now() },
) {
  const parts = String(token || '').split('.')
  if (parts.length !== 3) return null
  let head, claims
  try {
    head = parse(parts[0])
    claims = parse(parts[1])
  } catch {
    return null
  }
  if (head.alg !== 'RS256') return null
  const find = () => keys.list.find((k) => k.kid === head.kid)
  if (!find() || now - keys.at > 36e5) {
    const r = await fetch(ISSUER + '/.well-known/jwks')
    if (r.ok) keys = { at: now, list: (await r.json()).keys || [] }
  }
  const jwk = find()
  if (!jwk) return null
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const good = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    bytes(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1]),
  )
  if (
    !good ||
    claims.iss !== ISSUER ||
    claims.aud !== audience ||
    !(claims.exp * 1000 > now) ||
    !repo ||
    String(claims.repository).toLowerCase() !== repo.toLowerCase()
  )
    return null
  // Only a workflow file on main speaks for an agent.
  const m = String(claims.workflow_ref || '').match(
    /\/\.github\/workflows\/([\w.-]+)@refs\/heads\/main$/,
  )
  return m && workflows[m[1]] ? { agents: workflows[m[1]] } : null
}
// One report from a workflow: { agent, event: start | step | finish, ... }.
export async function report(store, who, body, now = Date.now) {
  const id = String(body.agent || '')
  if (!who.agents.includes(id)) return { error: 'Not your agent', status: 403 }
  const rec = recorder(store, { now, pace: Infinity })
  const steps = (Array.isArray(body.steps) ? body.steps : [body.text])
    .filter(Boolean)
    .slice(-STEPS)
  if (body.event === 'start')
    await rec.start(id, { url: body.url, text: steps[0] })
  else if (body.event === 'step') {
    // A line is its text, or { text, repo, id, title }.
    for (const [i, s] of steps.entries())
      await rec.say(id, s?.text ?? s, {
        ...(typeof s === 'object' ? s : {}),
        force: i === steps.length - 1,
      })
  } else if (body.event === 'finish')
    await rec.finish(id, {
      ok: body.ok !== false,
      summary: body.summary,
      error: body.error,
      touched: body.touched,
      url: body.url,
    })
  else return { error: 'event must be start, step or finish', status: 400 }
  return { ok: true }
}
