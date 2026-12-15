// How a job on GitHub Actions tells the site what its agent is doing, for
// the crew page. GitHub signs a short-lived token for the run, made out to
// the site, and the site checks it: no key is shared. Outside GitHub Actions,
// or in a workflow without `id-token: write`, every call does nothing.
// A report that fails is dropped. It never fails the job.
//
//   node cli.mjs pipeline crew <agent> start  [--text "..."]
//   node cli.mjs pipeline crew <agent> step    --text "..."
//   node cli.mjs pipeline crew <agent> finish [--ok no] [--summary "..."] [--file run.json]
export function reporter({
  env = process.env,
  fetch = globalThis.fetch,
  site = (env.BLUEPRINTBIN_SITE || 'https://blueprintbin.com').replace(
    /\/$/,
    '',
  ),
  pace = 3000,
  now = Date.now,
} = {}) {
  const on = !!(
    env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  )
  const url =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? env.GITHUB_SERVER_URL +
        '/' +
        env.GITHUB_REPOSITORY +
        '/actions/runs/' +
        env.GITHUB_RUN_ID
      : ''
  let token = { at: 0, value: '' }
  const sign = async () => {
    if (!token.value || now() - token.at > 4 * 6e4) {
      const r = await fetch(
        env.ACTIONS_ID_TOKEN_REQUEST_URL +
          '&audience=' +
          encodeURIComponent(site),
        {
          headers: {
            Authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
          },
          signal: AbortSignal.timeout(8000),
        },
      )
      token = { at: now(), value: (await r.json()).value }
    }
    return token.value
  }
  const send = async (body) => {
    if (!on) return false
    try {
      const r = await fetch(site + '/api/agents/report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (await sign()),
        },
        body: JSON.stringify({ url, ...body }),
        signal: AbortSignal.timeout(8000),
      })
      return r.ok
    } catch {
      return false
    }
  }
  // Lines come faster than they are worth sending. They go a few at a time.
  const waiting = new Map()
  let sent = 0
  const flush = async () => {
    sent = now()
    for (const [agent, steps] of waiting) {
      waiting.delete(agent)
      await send({ agent, event: 'step', steps: steps.slice(-12) })
    }
  }
  return {
    on,
    start: (agent, text = '') => send({ agent, event: 'start', text }),
    // about: { repo, id, title }, what the line is about, for its links.
    async say(agent, text, about) {
      if (!on) return
      waiting.set(agent, [
        ...(waiting.get(agent) || []),
        about ? { text, ...about } : text,
      ])
      if (now() - sent >= pace) await flush()
    },
    async finish(agent, result = {}) {
      await flush()
      return send({ agent, event: 'finish', ...result })
    },
    flush,
  }
}
