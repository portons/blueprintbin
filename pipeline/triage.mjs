// Triage. Decides which discovered repositories are worth a model's time,
// from GitHub metadata alone.
//
//   score = signal × demand × gap × feed
//
// signal  how alive and noticed the repository is
// demand  whether people searched for something like it and found nothing
// gap     whether its category is thin in the catalog
// feed    how candidates from the same feed fared with reviewers so far
import { guess } from './scan.mjs'
import { update } from './store.mjs'
import { optedOut, licenseAllowed, TOPIC } from './optout.mjs'
import { weigh, xProof, hnProof } from './traction.mjs'
const relevant =
  /game|engine|render|shader|webgpu|wgpu|three\.?js|bevy|godot|raylib|unity|unreal|physics|voxel|terrain|procedural|simulation|graphics|opengl|vulkan|metal|glsl|wgsl|hlsl|ecs\b|raytrac|pathtrac|sdf\b|particle|animation|navmesh|pathfind|tilemap|sprite|roguelike|platformer/i
const days = (ctx, t) => Math.max(1, (ctx.now() - new Date(t)) / 864e5)
export function score(ctx, row, meta, { demand, counts, feeds }) {
  const text = [
    meta.full_name,
    meta.description,
    (meta.topics || []).join(' '),
    meta.language,
  ]
    .join(' ')
    .toLowerCase()
  // Stars gained per day since we first saw it, or since creation.
  const base = row.sightings?.[0]
  const perDay = base
    ? Math.max(0, meta.stargazers_count - base.stars) / days(ctx, base.at)
    : meta.stargazers_count / days(ctx, meta.created_at)
  const signal =
    0.6 * Math.log10(1 + meta.stargazers_count) +
    Math.min(3, Math.log10(1 + perDay * 10)) +
    (days(ctx, meta.pushed_at) <= 7 ? 0.5 : 0)
  const asked = row.feeds.some((f) => f.feed === 'suggestion')
  const hits = demand
    .filter((d) => d.words.every((w) => text.includes(w)))
    .reduce((n, d) => n + d.count, 0)
  // A surveyed repository carries a 1 to 5 quality mark from whoever looked.
  const marked = Math.max(0, ...(row.hints || []).map((h) => h.quality || 0))
  const want = asked ? 2 : Math.max(1 + marked / 5, 1 + Math.min(1, hits / 3))
  const category = guess(text)
  const most = Math.max(1, ...Object.values(counts))
  const gap = category ? 1 + 0.5 * (1 - (counts[category] || 0) / most) : 1.25
  // Laplace-smoothed share of this feed's proposals that reviewers merged.
  const feed = Math.max(
    ...row.feeds.map((f) => {
      const s = feeds[f.feed]
      return s ? (2 * (s.merged + 1)) / (s.merged + s.rejected + 2) : 1
    }),
  )
  return {
    score: Number((signal * want * gap * feed).toFixed(3)),
    parts: {
      signal: Number(signal.toFixed(2)),
      demand: Number(want.toFixed(2)),
      gap: Number(gap.toFixed(2)),
      feed: Number(feed.toFixed(2)),
    },
    category,
    relevant: asked || marked > 0 || relevant.test(text),
  }
}
// only: triage just this repository, whatever else is waiting.
export async function triage(ctx, limit = ctx.cfg.caps.triage, only = '') {
  const { specs, techniques, optout } = await ctx.catalog()
  const known = new Set(specs.map((s) => s.repo.toLowerCase()))
  const counts = {}
  for (const t of techniques) counts[t.category] = (counts[t.category] || 0) + 1
  const demand = (await ctx.store.list('demand/')).map(({ value }) => ({
    words: value.term.split(/\s+/).filter((w) => w.length > 2),
    count: value.count,
  }))
  const feeds = (await ctx.store.get('stats/feeds')) || {}
  const rows = (await ctx.store.list('repo/'))
    .filter(
      ({ value }) =>
        value.state === 'discovered' &&
        (!only || value.repo.toLowerCase() === only.toLowerCase()),
    )
    // A repository still waiting on a traction lookup goes behind the ones
    // not looked at yet, so it never holds up the queue.
    .sort((a, b) => Number(!!a.value.waiting) - Number(!!b.value.waiting))
    .slice(0, limit)
  const report = { triaged: 0, rejected: 0 }
  let lookups = 40
  let xOff = false
  for (const { key, value } of rows) {
    let meta
    await ctx.say('scout', 'Sizing up ' + value.repo, { repo: value.repo })
    try {
      meta = await ctx.gh.repo(value.repo)
    } catch (e) {
      if (e.status !== 404) throw e
    }
    // No proof of traction on file: ask once. X needs a token; Hacker News
    // does not.
    let found = null
    // Why the lookup has no answer yet. "Nobody noticed it" is only said
    // when the search ran and came back empty, never when it failed or was
    // not made.
    let unknown = ''
    if (meta && !weigh(ctx.cfg, value, meta).ok) {
      if (lookups > 0) {
        lookups--
        if (ctx.cfg.keys.x && !xOff)
          try {
            found = await xProof(ctx, meta.full_name)
          } catch (e) {
            // A token X turns away is the same as no token: say so once
            // and go on without X. Anything else may pass by the next run.
            if ([401, 402, 403].includes(e.status)) {
              xOff = true
              ctx.log('triage: X refused the token (' + e.message + ')')
            } else unknown = e.message
          }
        if (!found || !weigh(ctx.cfg, { evidence: [found] }, meta).ok)
          try {
            found = (await hnProof(ctx.fetch, meta.full_name)) || found
          } catch (e) {
            unknown = e.message
          }
        // A search that is down is not asked again for every repository.
        if (unknown) lookups = 0
      } else unknown = 'the traction lookups for this run were used up'
    }
    const out = await update(ctx.store, key, (row) => {
      if (found)
        row.evidence = [
          ...(row.evidence || []),
          { ...found, at: new Date(ctx.now()).toISOString() },
        ]
      const reject = (reason) => {
        row.state = 'rejected'
        row.reason = reason
        report.rejected++
      }
      row.updated = new Date(ctx.now()).toISOString()
      if (!meta) return reject('gone')
      row.repo = meta.full_name
      row.meta = {
        stars: meta.stargazers_count,
        license:
          meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
            ? meta.license.spdx_id
            : null,
        language: meta.language,
        description: String(meta.description || '').slice(0, 300),
        topics: meta.topics || [],
        pushed_at: meta.pushed_at,
        created_at: meta.created_at,
        branch: meta.default_branch,
        size: meta.size,
      }
      row.sightings = [
        ...(row.sightings || []),
        { at: row.updated, stars: meta.stargazers_count },
      ].slice(-6)
      if (optedOut(optout, meta.full_name) || row.meta.topics.includes(TOPIC))
        return reject('opted out')
      if (meta.private) return reject('private')
      if (meta.fork) return reject('fork')
      // Archived code is still good to learn from when someone picked it
      // on purpose. The entry then carries an "upstream archived" badge.
      const chosen =
        row.hints?.length ||
        (row.evidence || []).some((e) => e.type === 'vouched')
      if (meta.archived && !chosen) return reject('archived')
      if (known.has(meta.full_name.toLowerCase())) return reject('in catalog')
      if (meta.size < 20) return reject('too small')
      if (
        /(^|\/)awesome[-_]/i.test(meta.full_name) ||
        row.meta.topics.some((t) => /^awesome(-list)?$/.test(t))
      )
        return reject('a list, not code')
      if (!licenseAllowed(ctx.cfg.licenses, row.meta.license))
        return reject('license not allowed by policy')
      const s = score(ctx, row, meta, { demand, counts, feeds })
      if (!s.relevant) return reject('off topic')
      const proof = weigh(ctx.cfg, row, meta)
      if (!proof.ok) {
        if (!unknown) return reject('no traction yet')
        // Stays in the queue for the next run.
        row.waiting = 'traction not checked: ' + unknown
        report.waiting = (report.waiting || 0) + 1
        return
      }
      delete row.waiting
      row.traction = proof.proofs
      row.state = 'triaged'
      row.score = s.score
      row.parts = s.parts
      row.category = s.category
      report.triaged++
    })
    ctx.log(
      'triage ' +
        out.repo +
        ': ' +
        (out.state === 'triaged'
          ? 'score ' + out.score
          : out.reason || out.waiting),
    )
  }
  return report
}
