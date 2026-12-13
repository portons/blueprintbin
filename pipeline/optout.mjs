// Opt-out and removal. A repository owner can take their code out of Blueprint Bin
// in two ways, and neither needs anyone's permission but theirs:
//
//   1. Add the topic `blueprintbin-optout` to the repository. Only its maintainers
//      can set topics, so the topic is its own proof of ownership. The next
//      upstream check proposes the removal.
//   2. Open a "Remove my repository" issue on the Blueprint Bin repository.
//
// A removal deletes the repository's guides, drops techniques it leaves empty,
// and lists the repository in content/optout.json so no feed brings it back.
import { slug, licensed } from '../lib/format.mjs'
import { repoLinks } from './github.mjs'
import { repoKey, update } from './store.mjs'
import { implPath } from './propose.mjs'
export const TOPIC = 'blueprintbin-optout'
const json = (v) => JSON.stringify(v, null, 2) + '\n'
// list: [{ repo: 'owner/name' | 'owner/*', reason, at }]
export const optedOut = (list, repo) => {
  const r = repo.toLowerCase()
  return (list || []).some((o) => {
    const x = o.repo.toLowerCase()
    return x === r || (x.endsWith('/*') && r.startsWith(x.slice(0, -1)))
  })
}
export const licenseAllowed = licensed
export async function removal(
  ctx,
  repo,
  reason,
  { verified = '', source = '' } = {},
) {
  const {
    techniques,
    specs,
    packs,
    optout = [],
    featured = [],
  } = await ctx.catalog()
  const mine = specs.filter((s) => s.repo.toLowerCase() === repo.toLowerCase())
  const name = mine[0]?.repo || repo
  const files = mine.flatMap((s) => [
    { path: implPath(s), delete: true },
    ...(s.thumb
      ? [{ path: implPath(s).slice(0, -4) + s.thumb, delete: true }]
      : []),
  ])
  const emptied = techniques.filter(
    (t) =>
      t.implementations.length &&
      t.implementations.every((id) => mine.some((s) => s.id === id)),
  )
  for (const t of emptied)
    files.push({
      path: 'content/techniques/' + t.id + '/technique.json',
      delete: true,
    })
  // Packs name techniques or exact guides. Both kinds of entry go.
  const lost = new Set([...emptied.map((t) => t.id), ...mine.map((s) => s.id)])
  const gone = new Set(emptied.map((t) => t.id))
  for (const p of packs.filter(
    (p) => !p.local && p.ids.some((id) => lost.has(id)),
  )) {
    const ids = p.ids.filter((id) => !lost.has(id))
    files.push(
      ids.length
        ? { path: 'content/packs/' + p.id + '.json', text: json({ ...p, ids }) }
        : { path: 'content/packs/' + p.id + '.json', delete: true },
    )
  }
  if (featured.some((id) => gone.has(id)))
    files.push({
      path: 'content/featured.json',
      text: json(featured.filter((id) => !gone.has(id))),
    })
  if (!optedOut(optout, name))
    files.push({
      path: 'content/optout.json',
      text: json([
        ...optout,
        {
          repo: name,
          reason,
          at: new Date(ctx.now()).toISOString().slice(0, 10),
        },
      ]),
    })
  const proposal = {
    id: slug(name) + '--removal',
    kind: 'removal',
    title: 'Remove ' + name,
    repo: name,
    files,
    body: [
      'Removes ' +
        mine.length +
        ' guide(s) that cite [' +
        name +
        '](https://github.com/' +
        name +
        ') and lists the repository in `content/optout.json` so the pipeline never proposes it again.',
      reason,
      verified
        ? 'Ownership: ' + verified
        : 'Ownership has not been verified automatically. Check that the request comes from a maintainer of the repository.',
      source ? 'Request: ' + source : '',
      emptied.length
        ? 'Techniques left without an implementation, removed with it: ' +
          emptied.map((t) => t.title).join(', ') +
          '.'
        : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    state: 'open',
    created: new Date(ctx.now()).toISOString(),
  }
  if (ctx.proposer) proposal.pr = await ctx.proposer.open(proposal)
  await ctx.store.put('prop/' + proposal.id, proposal)
  if (await ctx.store.get(repoKey(name)))
    await update(ctx.store, repoKey(name), (r) => {
      r.state = 'rejected'
      r.reason = 'opted out'
    })
  ctx.log('removal proposed for ' + name)
  return proposal
}
// Open "Remove my repository" issues (label: removal) become removal proposals.
// The issue author must be the repository's owner, or a public member of the
// organisation that owns it, for the proposal to say ownership is verified.
export async function removals(ctx) {
  if (!ctx.cfg.repo) return 0
  let made = 0
  for (const issue of await ctx.gh.issues(ctx.cfg.repo, 'removal')) {
    const repo = repoLinks(issue.title + ' ' + (issue.body || '')).find(
      (r) => r.toLowerCase() !== ctx.cfg.repo.toLowerCase(),
    )
    if (!repo || (await ctx.store.get('prop/' + slug(repo) + '--removal')))
      continue
    const [owner] = repo.split('/')
    const who = issue.user.login
    let verified = ''
    if (who.toLowerCase() === owner.toLowerCase())
      verified = '@' + who + ' owns the repository.'
    else
      try {
        await ctx.gh.api('orgs/' + owner + '/public_members/' + who)
        verified = '@' + who + ' is a public member of ' + owner + '.'
      } catch {
        // not verifiable from public data
      }
    await removal(ctx, repo, 'Requested in an issue by @' + who + '.', {
      verified,
      source: issue.html_url,
    })
    made++
  }
  return made
}
