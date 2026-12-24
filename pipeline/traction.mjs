// Traction. A repository only gets a model's time once there is proof that
// people noticed it: a post that travelled, a front page, a curated list,
// real star counts, or a maintainer who vouches for it. Without that proof a
// catalog fills up with one-off experiments nobody will maintain.
//
// Evidence is collected by the feeds and kept on the ledger row:
//   { type: 'x' | 'hn' | 'reddit' | 'curated' | 'vouched', value, url, note, at }
// Stars are read from GitHub at triage time.
import { repoLinks } from './github.mjs'
const label = {
  x: (e) => 'X post with ' + e.value + ' likes',
  hn: (e) => 'Hacker News post with ' + e.value + ' points',
  reddit: (e) => 'Reddit post with ' + e.value + ' points',
  curated: (e) => 'listed by ' + (e.note || 'a curated source'),
  vouched: (e) => 'vouched for by ' + (e.note || 'a maintainer'),
}
export function weigh(cfg, row, meta) {
  const t = cfg.traction
  const proofs = []
  if (meta.stargazers_count >= t.stars)
    proofs.push({
      type: 'stars',
      text: meta.stargazers_count + ' stars',
      url: 'https://github.com/' + meta.full_name + '/stargazers',
    })
  const owner = String(meta.full_name || '')
    .split('/')[0]
    .toLowerCase()
  if ((cfg.vouch || []).some((o) => String(o).toLowerCase() === owner))
    proofs.push({
      type: 'vouched',
      text: 'vouched for by a maintainer, for all of ' + owner + "'s work",
      url: 'https://github.com/' + owner,
    })
  for (const e of row.evidence || []) {
    const enough =
      e.type === 'curated' ||
      e.type === 'vouched' ||
      (t[e.type] != null && e.value >= t[e.type])
    if (enough && label[e.type])
      proofs.push({ type: e.type, text: label[e.type](e), url: e.url || '' })
  }
  // One line per kind of proof, strongest first.
  const best = new Map()
  for (const p of proofs) if (!best.has(p.type)) best.set(p.type, p)
  return { ok: best.size > 0, proofs: [...best.values()] }
}
// The Hacker News story with the most points that links to the repository.
// Needs no key.
export async function hnProof(fetch, repo) {
  const r = await fetch(
    'https://hn.algolia.com/api/v1/search?tags=story&restrictSearchableAttributes=url&hitsPerPage=20&query=' +
      encodeURIComponent('github.com/' + repo),
    { signal: AbortSignal.timeout(15000) },
  )
  if (!r.ok)
    throw Object.assign(Error('Hacker News search ' + r.status), {
      status: r.status,
    })
  const home = 'github.com/' + repo.toLowerCase()
  const best = ((await r.json()).hits || [])
    .filter((h) =>
      new RegExp(home.replace(/[.]/g, '\\.') + '(/|$|[?#])').test(
        String(h.url || '').toLowerCase(),
      ),
    )
    .sort((a, b) => (b.points || 0) - (a.points || 0))[0]
  return best
    ? {
        type: 'hn',
        value: best.points || 0,
        url: 'https://news.ycombinator.com/item?id=' + best.objectID,
        note: String(best.title || '').slice(0, 140),
      }
    : null
}
// Posts from the last seven days that link to a repository, most liked first.
// Needs X_BEARER_TOKEN; X's recent search is a paid API.
export async function xPosts(ctx, query, max = 50) {
  const r = await ctx.fetch(
    'https://api.x.com/2/tweets/search/recent?max_results=' +
      Math.max(10, Math.min(100, max)) +
      '&tweet.fields=public_metrics,entities,created_at&expansions=author_id&user.fields=username&query=' +
      encodeURIComponent(query),
    {
      headers: { Authorization: 'Bearer ' + ctx.cfg.keys.x },
      signal: AbortSignal.timeout(25000),
    },
  )
  if (!r.ok)
    throw Object.assign(Error('X API ' + r.status), { status: r.status })
  const j = await r.json()
  const names = new Map(
    (j.includes?.users || []).map((u) => [u.id, u.username]),
  )
  return (j.data || [])
    .map((p) => ({
      url:
        'https://x.com/' + (names.get(p.author_id) || 'i') + '/status/' + p.id,
      likes: p.public_metrics?.like_count || 0,
      repos: repoLinks(
        (p.entities?.urls || [])
          .map((u) => (u.unwound_url || '') + ' ' + (u.expanded_url || ''))
          .join(' '),
      ),
      note: '@' + (names.get(p.author_id) || 'unknown'),
    }))
    .sort((a, b) => b.likes - a.likes)
}
// The most liked recent post about one repository, as evidence, or null.
export async function xProof(ctx, repo) {
  const posts = await xPosts(ctx, 'url:"github.com/' + repo + '" -is:retweet')
  return posts[0]
    ? {
        type: 'x',
        value: posts[0].likes,
        url: posts[0].url,
        note: posts[0].note,
      }
    : null
}
