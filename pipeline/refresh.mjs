// Refresh. Keeps published guides tied to living code. It watches the blob id
// of every cited file rather than the repository head, so unrelated commits
// cost nothing.
//
//   cited files unchanged      nothing happens
//   cited lines only moved     a re-pin proposal with new line ranges
//   cited logic changed        the guide goes back through draft and verify
//   file or repository gone    the entry is flagged, the pinned links remain
import { stored } from '../lib/format.mjs'
import { day, subKey } from './store.mjs'
import { implPath } from './propose.mjs'
import { removal, TOPIC } from './optout.mjs'
const json = (v) => JSON.stringify(v, null, 2) + '\n'
// Where a block of lines sits in a newer version of its file, or 0.
export function locate(block, lines, near) {
  const fit = (same) => {
    const hits = []
    for (let i = 0; i + block.length <= lines.length; i++)
      if (block.every((b, j) => same(b, lines[i + j]))) hits.push(i + 1)
    return hits.sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0] || 0
  }
  return (
    fit((a, b) => a === b) ||
    fit((a, b) => a.trim() === b.trim() && a.trim() !== '') ||
    0
  )
}
async function flag(ctx, spec, technique, upstream, why) {
  const id = spec.id + '--flag-' + upstream.replace(/\W+/g, '-')
  if (spec.upstream === upstream || (await ctx.store.get('prop/' + id)))
    return null
  const proposal = {
    id,
    kind: 'flag',
    title: 'Flag ' + spec.title + ' (' + spec.repo + '): upstream ' + upstream,
    repo: spec.repo,
    technique: spec.technique,
    files: [
      {
        path: implPath(spec),
        text: json({ ...stored(spec, technique), upstream }),
      },
    ],
    body:
      why +
      '\n\nThe guide and its pinned links stay. The card gains an "upstream ' +
      upstream +
      '" badge.',
    state: 'open',
    created: new Date(ctx.now()).toISOString(),
  }
  if (ctx.proposer) proposal.pr = await ctx.proposer.open(proposal)
  await ctx.store.put('prop/' + id, proposal)
  return proposal
}
export async function check(ctx, spec, technique) {
  const at = new Date(ctx.now()).toISOString()
  const done = (status, more = {}) =>
    ctx.store
      .put('watch/' + spec.id, { checked: at, status, ...more })
      .then(() => status)
  let meta
  try {
    meta = await ctx.gh.repo(spec.repo)
  } catch (e) {
    if (e.status !== 404) throw e
    await flag(
      ctx,
      spec,
      technique,
      'unavailable',
      'The repository ' + spec.repo + ' no longer resolves on GitHub.',
    )
    return done('unavailable')
  }
  if ((meta.topics || []).includes(TOPIC)) {
    if (
      !(await ctx.store.get(
        'prop/' +
          spec.repo.toLowerCase().replace(/[^a-z0-9]+/g, '-') +
          '--removal',
      ))
    )
      await removal(
        ctx,
        spec.repo,
        'The repository carries the ' + TOPIC + ' topic.',
        {
          verified: 'Only maintainers can set repository topics.',
        },
      )
    return done('opted out')
  }
  if (meta.archived)
    await flag(
      ctx,
      spec,
      technique,
      'archived',
      'The repository ' + spec.repo + ' is archived.',
    )
  const paths = [...new Set(spec.evidence.map((e) => e.path))]
  const now = {}
  for (const p of paths)
    now[p] = await ctx.gh.blob(meta.full_name, p, meta.default_branch)
  const missing = paths.filter((p) => !now[p])
  const changed = paths.filter((p) => now[p] && now[p] !== spec.blobs?.[p])
  if (missing.length) {
    await flag(
      ctx,
      spec,
      technique,
      'moved on',
      'Cited files no longer exist on ' +
        meta.default_branch +
        ': ' +
        missing.join(', ') +
        '.',
    )
    return done('moved on', { missing })
  }
  if (!changed.length) return done('current')
  const sha = await ctx.gh.head(meta.full_name, meta.default_branch)
  const texts = {}
  for (const p of changed)
    texts[p] = {
      old: (await ctx.gh.raw(spec.repo, spec.sha, p)).split(/\r?\n/),
      new: (await ctx.gh.raw(meta.full_name, sha, p)).split(/\r?\n/),
    }
  const moved = spec.evidence.map((e) => {
    if (!texts[e.path]) return e
    const start = locate(
      texts[e.path].old.slice(e.start - 1, e.end),
      texts[e.path].new,
      e.start,
    )
    return start ? { ...e, start, end: start + (e.end - e.start) } : null
  })
  if (moved.every(Boolean)) {
    const id = spec.id + '--repin-' + sha.slice(0, 10)
    if (!(await ctx.store.get('prop/' + id))) {
      const proposal = {
        id,
        kind: 're-pin',
        title:
          'Re-pin ' +
          spec.title +
          ' (' +
          spec.repo +
          ') to ' +
          sha.slice(0, 10),
        repo: spec.repo,
        technique: spec.technique,
        files: [
          {
            path: implPath(spec),
            text: json({
              ...stored(spec, technique),
              sha,
              evidence: moved,
              files: moved.map((e) => e.path + '#L' + e.start + '-L' + e.end),
              blobs: { ...spec.blobs, ...now },
              verified_at: day(ctx.now()),
            }),
          },
        ],
        body:
          'Upstream changed ' +
          changed.join(', ') +
          ' but every cited block is still there, word for word. Only the pinned revision and line numbers move.\n\n' +
          moved
            .map(
              (e, i) =>
                '- ' +
                e.symbol +
                ': L' +
                spec.evidence[i].start +
                '–' +
                spec.evidence[i].end +
                ' → L' +
                e.start +
                '–' +
                e.end,
            )
            .join('\n'),
        state: 'open',
        created: at,
      }
      if (ctx.proposer) proposal.pr = await ctx.proposer.open(proposal)
      await ctx.store.put('prop/' + id, proposal)
      ctx.log('refresh ' + spec.id + ': re-pin proposed')
    }
    return done('moved', { sha })
  }
  // The cited logic itself changed: send the guide back through the author
  // and the auditor against the new code.
  const key = subKey(spec.repo, spec.id.slice(spec.technique.length + 2))
  const queued = await ctx.store.get(key)
  if (!queued || queued.sha !== sha)
    await ctx.store.put(key, {
      slug: spec.id.slice(spec.technique.length + 2),
      title: spec.title,
      variant: spec.variant || '',
      goal: spec.goal || '',
      category: spec.category,
      summary: spec.summary,
      files: paths,
      technique: spec.technique,
      verdict: 'new_implementation',
      notability: 10,
      reason: 'Refresh after upstream changed ' + changed.join(', ') + '.',
      repo: meta.full_name,
      sha,
      license:
        meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
          ? meta.license.spdx_id
          : null,
      blobs: now,
      tech: spec.tech,
      score: 99,
      replaces: spec.id,
      state: 'mapped',
      created: at,
      updated: at,
      cost: { in: 0, out: 0, calls: 0 },
    })
  ctx.log('refresh ' + spec.id + ': cited code changed, queued for redraft')
  return done('changed', { sha })
}
// Check the guides whose last look is oldest, at most `limit` per call.
export async function refresh(ctx, limit = 20, maxAgeHours = 24) {
  const { specs, techniques } = await ctx.catalog()
  const watch = new Map(
    (await ctx.store.list('watch/')).map(({ key, value }) => [
      key.slice(6),
      value,
    ]),
  )
  const due = specs
    .filter((s) => s.evidence?.length && !['unavailable'].includes(s.upstream))
    .map((s) => ({
      s,
      last: new Date(watch.get(s.id)?.checked || 0).getTime(),
    }))
    .filter((x) => ctx.now() - x.last >= maxAgeHours * 36e5)
    .sort((a, b) => a.last - b.last)
    .slice(0, limit)
  const report = {}
  for (const { s } of due) {
    const status = await check(
      ctx,
      s,
      techniques.find((t) => t.id === s.technique),
    )
    report[status] = (report[status] || 0) + 1
  }
  ctx.log(
    'refresh: ' +
      (due.length
        ? Object.entries(report)
            .map(([k, n]) => n + ' ' + k)
            .join(', ')
        : 'nothing due'),
  )
  return report
}
