// Discovery. Each feed returns sightings: { repo, feed, url, note }.
// No model is involved, so this stage is cheap enough to run every hour.
import { repoLinks } from './github.mjs'
import { repoKey, update } from './store.mjs'
import { xPosts } from './traction.mjs'
import { slug } from '../lib/format.mjs'
const iso = (ctx) => new Date(ctx.now()).toISOString()
const ago = (ctx, days) => new Date(ctx.now() - days * 864e5)
const agent = { 'User-Agent': 'BlueprintBin-pipeline' }
async function json(ctx, url) {
  const r = await ctx.fetch(url, {
    headers: agent,
    signal: AbortSignal.timeout(25000),
  })
  if (!r.ok) throw Error('HTTP ' + r.status + ' from ' + new URL(url).host)
  return r.json()
}
export const feeds = {
  // Recently pushed repositories under game and graphics topics.
  async search(ctx) {
    const since = ago(ctx, ctx.cfg.windowDays).toISOString().slice(0, 10)
    const out = []
    for (const q of ctx.cfg.searches) {
      const items = await ctx.gh.search(
        q +
          ' pushed:>' +
          since +
          ' fork:false archived:false stars:>=' +
          ctx.cfg.traction.stars,
      )
      for (const x of items)
        out.push({
          repo: x.full_name,
          feed: 'search',
          url: x.html_url,
          note: q,
        })
    }
    return out
  },
  // New work from people whose code is already in the catalog, plus cfg.follow.
  async authors(ctx) {
    const { specs } = await ctx.catalog()
    const known = new Set(specs.map((s) => s.repo.toLowerCase()))
    const owners = new Set([
      ...specs.map((s) => s.repo.split('/')[0]),
      ...ctx.cfg.follow,
    ])
    const out = []
    for (const owner of owners) {
      let repos
      try {
        repos = await ctx.gh.ownerRepos(owner)
      } catch (e) {
        if (e.status === 404) continue
        throw e
      }
      for (const x of repos)
        if (
          !x.fork &&
          !x.archived &&
          !known.has(x.full_name.toLowerCase()) &&
          new Date(x.pushed_at) > ago(ctx, ctx.cfg.windowDays)
        )
          out.push({
            repo: x.full_name,
            feed: 'authors',
            url: x.html_url,
            note: 'by ' + owner,
          })
    }
    return out
  },
  // Links that appeared in curated lists since the last look. The first look
  // only records what is there.
  async awesome(ctx) {
    const out = []
    for (const list of ctx.cfg.awesome) {
      const links = repoLinks(await ctx.gh.readme(list))
      const key = 'feed/awesome/' + list.toLowerCase()
      const seen = await ctx.store.get(key)
      if (seen) {
        const old = new Set(seen.repos)
        for (const repo of links)
          if (!old.has(repo.toLowerCase()))
            out.push({
              repo,
              feed: 'awesome',
              url: 'https://github.com/' + list,
              note: 'added to ' + list,
              evidence: {
                type: 'curated',
                url: 'https://github.com/' + list,
                note: list,
              },
            })
      }
      await ctx.store.put(key, {
        repos: links.map((r) => r.toLowerCase()),
        at: iso(ctx),
      })
    }
    return out
  },
  // Newsletters, release notes and mirrors: the same idea for any URL.
  async pages(ctx) {
    const out = []
    for (const page of ctx.cfg.pages) {
      const r = await ctx.fetch(page.url, {
        headers: agent,
        signal: AbortSignal.timeout(25000),
      })
      if (!r.ok) throw Error('HTTP ' + r.status + ' from ' + page.name)
      const links = repoLinks((await r.text()).slice(0, 3000000))
      const key =
        'feed/pages/' + page.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const seen = await ctx.store.get(key)
      if (seen) {
        const old = new Set(seen.repos)
        for (const repo of links)
          if (!old.has(repo.toLowerCase()))
            out.push({
              repo,
              feed: 'pages',
              url: page.url,
              note: page.name,
              evidence: { type: 'curated', url: page.url, note: page.name },
            })
      }
      // Remember everything ever seen, so a link that scrolls off and returns
      // is not new again.
      await ctx.store.put(key, {
        repos: [
          ...new Set([
            ...(seen?.repos || []),
            ...links.map((r) => r.toLowerCase()),
          ]),
        ].slice(-5000),
        at: iso(ctx),
      })
    }
    return out
  },
  // Show HN posts that link to a repository.
  async hn(ctx) {
    const cursor = (await ctx.store.get('feed/cursor/hn'))?.at
    const since = Math.floor(
      (cursor ? new Date(cursor) : ago(ctx, ctx.cfg.windowDays)) / 1000,
    )
    const data = await json(
      ctx,
      'https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&hitsPerPage=200&numericFilters=created_at_i>' +
        since,
    )
    await ctx.store.put('feed/cursor/hn', { at: iso(ctx) })
    return data.hits.flatMap((h) =>
      repoLinks((h.url || '') + ' ' + (h.story_text || '')).map((repo) => ({
        repo,
        feed: 'hn',
        url: 'https://news.ycombinator.com/item?id=' + h.objectID,
        note: h.title,
        evidence: {
          type: 'hn',
          value: h.points || 0,
          url: 'https://news.ycombinator.com/item?id=' + h.objectID,
        },
      })),
    )
  },
  // Reddit turns away anonymous API calls. With REDDIT_CLIENT_ID and
  // REDDIT_CLIENT_SECRET (a free "script" app) the feed signs in app-only.
  async reddit(ctx) {
    let base = 'https://www.reddit.com',
      headers = agent
    if (ctx.cfg.keys.reddit) {
      const r = await ctx.fetch('https://www.reddit.com/api/v1/access_token', {
        method: 'POST',
        headers: {
          ...agent,
          Authorization: 'Basic ' + btoa(ctx.cfg.keys.reddit),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(25000),
      })
      if (!r.ok) throw Error('Reddit sign-in failed with HTTP ' + r.status)
      base = 'https://oauth.reddit.com'
      headers = {
        ...agent,
        Authorization: 'Bearer ' + (await r.json()).access_token,
      }
    }
    const out = []
    for (const sub of ctx.cfg.subreddits) {
      const r = await ctx.fetch(
        base + '/r/' + sub + '/new.json?limit=75&raw_json=1',
        {
          headers,
          signal: AbortSignal.timeout(25000),
        },
      )
      if (!r.ok)
        throw Error(
          'HTTP ' +
            r.status +
            ' from Reddit' +
            (ctx.cfg.keys.reddit
              ? ''
              : '. It needs REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET'),
        )
      const data = await r.json()
      for (const { data: p } of data.data.children)
        if (new Date(p.created_utc * 1000) > ago(ctx, ctx.cfg.windowDays))
          for (const repo of repoLinks(
            (p.url || '') + ' ' + (p.selftext || ''),
          ))
            out.push({
              repo,
              feed: 'reddit',
              url: 'https://www.reddit.com' + p.permalink,
              note: p.title,
              evidence: {
                type: 'reddit',
                value: p.score || 0,
                url: 'https://www.reddit.com' + p.permalink,
              },
            })
    }
    return out
  },
  // Posts on X that link to a repository and were liked enough to count.
  async x(ctx) {
    if (!ctx.cfg.keys.x) return []
    const out = []
    for (const q of ctx.cfg.xQueries)
      for (const post of await xPosts(ctx, q, 100))
        if (post.likes >= ctx.cfg.traction.x)
          for (const repo of post.repos)
            out.push({
              repo,
              feed: 'x',
              url: post.url,
              note: post.note,
              evidence: {
                type: 'x',
                value: post.likes,
                url: post.url,
                note: post.note,
              },
            })
    return out
  },
  // Open "Suggest a repository" issues on the Blueprint Bin repository. The form's
  // answers travel with the sighting: which part is worth a guide, and the
  // goal it serves, become a lead for the mapping stage.
  async suggestions(ctx) {
    if (!ctx.cfg.repo) return []
    const issues = await ctx.gh.issues(ctx.cfg.repo, 'suggest-repo')
    const { goals } = await ctx.catalog()
    return issues.flatMap((i) => {
      const part = answer(i.body, 'Which part is worth a guide?')
      const goal = goals.find(
        (g) => g.title === answer(i.body, 'What does it help someone build?'),
      )
      return repoLinks(
        answer(i.body, 'Repository') || i.title + ' ' + (i.body || ''),
      )
        .filter((r) => r.toLowerCase() !== ctx.cfg.repo.toLowerCase())
        .slice(0, 3)
        .map((repo) => ({
          repo,
          feed: 'suggestion',
          url: i.html_url,
          note: part || i.title,
          ...(part
            ? {
                hint: {
                  technique: '',
                  goal: goal?.id || '',
                  variant: part,
                  title: part,
                  category: '',
                  where: [],
                  why: 'Suggested by a person in an issue.',
                  quality: 0,
                },
              }
            : {}),
          // A maintainer adds the label `vouched` to wave a suggestion through.
          ...((i.labels || []).some((l) => l.name === 'vouched')
            ? {
                evidence: {
                  type: 'vouched',
                  url: i.html_url,
                  note: 'a maintainer',
                },
              }
            : {}),
        }))
    })
  },
  // Open "Ask for a technique" issues. Each one is demand, which ranks the
  // repositories that match it higher at triage. It counts for more than a
  // search that came up empty, because someone took the time to write it.
  // Repositories the issue points at are sightings like any other suggestion.
  async requests(ctx) {
    if (!ctx.cfg.repo) return []
    const out = []
    for (const i of await ctx.gh.issues(ctx.cfg.repo, 'request-technique')) {
      const term = (
        answer(i.body, 'What should the guide explain?') ||
        String(i.title || '').replace(/^Technique:\s*/i, '')
      )
        .toLowerCase()
        .slice(0, 80)
      const key = 'demand/' + slug(term)
      if (slug(term).length >= 3) {
        const row = (await ctx.store.get(key)) || { term, count: 0 }
        if (!(row.issues || []).includes(i.number))
          await ctx.store.put(key, {
            ...row,
            count: row.count + 5,
            issues: [...(row.issues || []), i.number],
            at: iso(ctx),
          })
      }
      for (const repo of repoLinks(i.body || '')
        .filter((r) => r.toLowerCase() !== ctx.cfg.repo.toLowerCase())
        .slice(0, 3))
        out.push({
          repo,
          feed: 'suggestion',
          url: i.html_url,
          note: term || i.title,
        })
    }
    return out
  },
}
// One answer from an issue form. GitHub writes a form into the issue as a
// "### Label" heading, a blank line and the answer. An optional field left
// empty reads "_No response_".
export function answer(body, label) {
  const lines = String(body || '').split(/\r?\n/)
  const at = lines.findIndex((l) => l.trim() === '### ' + label)
  if (at < 0) return ''
  const rest = lines.slice(at + 1)
  const end = rest.findIndex((l) => /^### /.test(l))
  const text = (end < 0 ? rest : rest.slice(0, end))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return /^(_No response_|None)$/.test(text) ? '' : text.slice(0, 140)
}
// Record one sighting. Returns true when the repository is new to the ledger.
export async function sight(ctx, s) {
  let fresh = false
  await update(ctx.store, repoKey(s.repo), (row) => {
    if (!row.repo) {
      fresh = true
      Object.assign(row, {
        repo: s.repo,
        state: 'discovered',
        first_seen: iso(ctx),
        feeds: [],
      })
    }
    if (!row.feeds.some((f) => f.feed === s.feed && f.url === s.url))
      row.feeds = [
        ...row.feeds,
        {
          feed: s.feed,
          url: s.url,
          note: String(s.note || '').slice(0, 140),
          at: iso(ctx),
        },
      ].slice(-12)
    // One sighting can carry one proof (evidence) or several (evidences).
    for (const proof of [s.evidence, ...(s.evidences || [])].filter(Boolean)) {
      const rest = (row.evidence || []).filter(
        (e) => !(e.type === proof.type && e.url === proof.url),
      )
      row.evidence = [...rest, { ...proof, at: iso(ctx) }].slice(-12)
    }
    // Someone asking again reopens a past rejection. So does new proof of
    // traction, or two weeks passing, for a repository nobody had noticed yet.
    // So does a star bar that has since come down to where its stars were.
    if (
      row.state === 'rejected' &&
      !fresh &&
      (s.feed === 'suggestion' ||
        (row.reason === 'no traction yet' &&
          (s.evidence ||
            s.evidences?.length ||
            row.meta?.stars >= ctx.cfg.traction.stars ||
            ctx.now() - new Date(row.updated) > 14 * 864e5)))
    ) {
      row.state = 'discovered'
      delete row.reason
    }
    // What a human or an earlier survey said is worth a guide here.
    if (
      s.hint &&
      !(row.hints || []).some(
        (h) => h.technique === s.hint.technique && h.variant === s.hint.variant,
      )
    )
      row.hints = [...(row.hints || []), s.hint].slice(0, 8)
    row.updated = iso(ctx)
  })
  return fresh
}
export async function discover(ctx, only) {
  const report = {}
  for (const [name, feed] of Object.entries(feeds)) {
    if (only && !only.includes(name)) continue
    const entry = { at: iso(ctx), found: 0, added: 0 }
    await ctx.say('scout', 'Reading the ' + name + ' feed')
    try {
      const found = await feed(ctx)
      entry.found = found.length
      for (const s of found) if (await sight(ctx, s)) entry.added++
    } catch (e) {
      entry.error = e.message
    }
    await ctx.store.put('feed/status/' + name, entry)
    report[name] = entry
    ctx.log(
      'discover ' +
        name +
        ': ' +
        (entry.error || entry.found + ' sightings, ' + entry.added + ' new'),
    )
  }
  return report
}
