// Digest. The one page a maintainer reads: what was found, what was drafted,
// what is waiting for them, what was turned away and why, and what it cost.
import { day } from './store.mjs'
export async function digest(ctx) {
  const all = async (p) => (await ctx.store.list(p)).map((x) => x.value)
  const repos = await all('repo/'),
    subs = await all('sub/'),
    props = await all('prop/'),
    watch = await all('watch/')
  const count = (rows, by) => {
    const out = {}
    for (const r of rows) out[by(r)] = (out[by(r)] || 0) + 1
    return out
  }
  const today = day(ctx.now())
  const budget = (await ctx.store.get('budget/' + today)) || {
    tokens: 0,
    calls: 0,
    by: {},
  }
  const feeds = (await ctx.store.list('feed/status/')).map(
    ({ key, value }) => ({ name: key.slice(12), ...value }),
  )
  const data = {
    date: today,
    repos: count(repos, (r) => r.state),
    subsystems: count(subs, (s) => s.state),
    proposals: count(props, (p) => p.state),
    watched: count(watch, (w) => w.status),
    budget,
    caps: ctx.cfg.caps,
    feeds,
    open: props
      .filter((p) => p.state === 'open')
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
    queue: repos
      .filter((r) => r.state === 'triaged')
      .sort((a, b) => b.score - a.score)
      .slice(0, 10),
    turned: [
      ...repos.filter((r) => r.state === 'rejected'),
      ...subs.filter((s) => s.state === 'rejected' || s.state === 'backlog'),
    ]
      .sort((a, b) => String(b.updated).localeCompare(String(a.updated)))
      .slice(0, 15),
  }
  const line = (o) =>
    Object.entries(o)
      .map(([k, n]) => n + ' ' + k)
      .join(' · ') || 'none'
  const markdown = [
    '# Blueprint Bin pipeline · ' + today,
    '**Repositories** ' + line(data.repos),
    '**Subsystems** ' + line(data.subsystems),
    '**Proposals** ' + line(data.proposals),
    '**Published guides checked upstream** ' + line(data.watched),
    '## Waiting for review',
    data.open.length
      ? data.open
          .map(
            (p) =>
              '- ' +
              p.title +
              (p.score != null
                ? ' · ' + Math.round(p.score * 100) + '% of claims supported'
                : '') +
              (p.pr ? ' · ' + p.pr.url : ' · `' + p.id + '`'),
          )
          .join('\n')
      : 'Nothing is waiting.',
    '## Next in the queue',
    data.queue.length
      ? data.queue
          .map(
            (r) =>
              '- ' +
              r.repo +
              ' · score ' +
              r.score +
              ' · ' +
              r.meta.stars +
              ' stars · ' +
              [...new Set(r.feeds.map((f) => f.feed))].join(', '),
          )
          .join('\n')
      : 'The queue is empty.',
    '## Turned away',
    data.turned.length
      ? data.turned
          .map(
            (r) =>
              '- ' +
              r.repo +
              (r.title ? ' / ' + r.title : '') +
              ': ' +
              (r.reason || r.state),
          )
          .join('\n')
      : 'Nothing was turned away.',
    '## Feeds',
    feeds.length
      ? feeds
          .map(
            (f) =>
              '- ' +
              f.name +
              ': ' +
              (f.error
                ? 'failed, ' + f.error
                : f.found + ' sightings, ' + f.added + ' new') +
              ' · ' +
              f.at.slice(0, 16).replace('T', ' '),
          )
          .join('\n')
      : 'No feed has run yet.',
    '## Spend today',
    budget.tokens +
      ' of ' +
      ctx.cfg.caps.tokens +
      ' tokens in ' +
      budget.calls +
      ' model calls. ' +
      (budget.maps || 0) +
      ' of ' +
      ctx.cfg.caps.maps +
      ' maps and ' +
      (budget.drafts || 0) +
      ' of ' +
      ctx.cfg.caps.drafts +
      ' drafts.',
    Object.entries(budget.by)
      .map(
        ([k, v]) =>
          '- ' +
          k +
          ': ' +
          v.calls +
          ' calls, ' +
          v.in +
          ' in, ' +
          v.out +
          ' out' +
          (v.estimated ? ' (estimated)' : ''),
      )
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n')
  return { data, markdown }
}
