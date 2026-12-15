// Propose. A verified draft becomes a proposal: the exact content files plus
// a report a maintainer can judge in a minute. With a repository configured
// the proposal is a pull request; without one it waits in the local store.
// Nothing reaches the catalog until a person accepts it.
import { implId, implName, implPath, slug } from '../lib/format.mjs'
export { implPath }
import { day, repoKey, update } from './store.mjs'
const sentence = (s) =>
  (String(s).match(/^.*?[.!?](?=\s|$)/)?.[0] || String(s)).trim()
const json = (v) => JSON.stringify(v, null, 2) + '\n'
export function implementation(ctx, sub, technique, id) {
  const g = sub.guide
  return {
    id,
    technique,
    ...(sub.variant ? { variant: sub.variant } : {}),
    repo: sub.repo,
    sha: sub.sha,
    tech: sub.tech,
    license: sub.license ?? null,
    origin: 'pipeline',
    verified_at: day(ctx.now()),
    summary: g.summary,
    needs: g.needs,
    mechanism: g.mechanism,
    ...(g.differs ? { differs: g.differs } : {}),
    contract: g.contract,
    steps: g.steps,
    integration: g.integration,
    cost: g.cost,
    risks: g.risks,
    fixture: g.fixture,
    test: g.test,
    evidence: g.evidence,
    files: g.files,
    ...(g.excerpted?.length ? { excerpted: g.excerpted } : {}),
    blobs: sub.blobs,
    verify: sub.verify,
  }
}
// The pictures that lead the catalog set the look of a new one: the first
// three, no two from one technique.
export const lookalikes = (specs) => {
  const seen = new Set()
  return specs
    .filter((s) => s.thumb && !seen.has(s.technique) && seen.add(s.technique))
    .slice(0, 3)
    .map((s) => s.id)
}
// sub: { title, guide: { mechanism } }. Returns the brief and the picture.
export async function illustration(ctx, sub, style, specs) {
  const { json: out } = await ctx.models.call('brief', {
    name: 'image_brief',
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['brief'],
      properties: { brief: { type: 'string' } },
    },
    system:
      'Write a 50 to 80 word brief for one illustration that makes a game-engine technique obvious at thumbnail size: one clear subject as an in-engine view, plus a thin technical overlay that shows the mechanism. No text, numbers, logos or interface in the image. Return JSON.',
    input: JSON.stringify({
      technique: sub.title,
      mechanism: sub.guide.mechanism,
    }),
  })
  const image = await ctx.models.image(
    style + ' ' + out.brief,
    await ctx.pictures(lookalikes(specs)),
  )
  return {
    brief: out.brief,
    ext:
      image.mime === 'image/png'
        ? 'png'
        : image.mime === 'image/webp'
          ? 'webp'
          : 'jpg',
    base64: image.base64,
  }
}
function report(ctx, sub, row, kind, notes) {
  const v = sub.verify || {}
  const where = (row?.feeds || [])
    .map((f) => '- ' + f.feed + ': ' + (f.note ? f.note + ' · ' : '') + f.url)
    .join('\n')
  return [
    '**' +
      sub.title +
      '** from [' +
      sub.repo +
      '](https://github.com/' +
      sub.repo +
      ') at `' +
      sub.sha.slice(0, 10) +
      '`',
    kind === 'new-technique'
      ? 'New technique for the catalog.'
      : kind === 'redraft'
        ? 'Upstream changed the cited code. This redraft replaces the current guide.'
        : 'Another implementation of the existing technique `' +
          sub.technique +
          '`.',
    '| | |\n| --- | --- |\n' +
      [
        ['Notability', sub.notability + ' / 10. ' + (sub.reason || '')],
        [
          'Claims audit',
          v.score != null
            ? Math.round(v.score * 100) +
              '% supported (' +
              v.supported +
              ' supported, ' +
              v.unsupported +
              ' unsupported, ' +
              v.contradicted +
              ' contradicted) by ' +
              v.auditor
            : 'not run',
        ],
        [
          'Copy check',
          'longest run shared with upstream source: ' +
            (v.overlap ?? 0) +
            ' tokens (limit ' +
            ctx.cfg.thresholds.overlap +
            ')',
        ],
        [
          'Traction',
          (row?.traction || [])
            .map((t) => (t.url ? '[' + t.text + '](' + t.url + ')' : t.text))
            .join(', ') || 'requested directly',
        ],
        [
          'Upstream license',
          sub.license ||
            'none declared. Readers may read it; the guide never tells anyone to copy it.',
        ],
        [
          'Triage score',
          row?.score != null
            ? row.score +
              ' (' +
              Object.entries(row.parts || {})
                .map(([k, n]) => k + ' ' + n)
                .join(', ') +
              ')'
            : 'direct request',
        ],
        [
          'Model use',
          (sub.cost?.calls || 0) +
            ' calls, ' +
            (sub.cost?.in || 0) +
            ' tokens in, ' +
            (sub.cost?.out || 0) +
            ' out',
        ],
        ['Draft attempts', String(sub.attempts || 1)],
      ]
        .map(
          ([a, b]) =>
            '| ' +
            a +
            ' | ' +
            String(b).replace(/\|/g, '/').replace(/\n/g, ' ') +
            ' |',
        )
        .join('\n'),
    v.flagged?.length
      ? 'Claims the auditor could not confirm:\n' +
        v.flagged
          .map((c) => '- [' + c.verdict + '] ' + c.claim + ' — ' + c.note)
          .join('\n')
      : '',
    where ? 'Found through:\n' + where : '',
    ...notes,
    'Review the guide against the linked lines before merging. Closing this with a label of `shallow`, `wrong`, `duplicate` or `not-notable` teaches the pipeline what to skip.',
  ]
    .filter(Boolean)
    .join('\n\n')
}
export async function propose(ctx, sub) {
  const { techniques, specs, goals = [], style } = await ctx.catalog()
  const row = await ctx.store.get(repoKey(sub.repo))
  const technique = sub.technique || sub.slug
  const home = techniques.find((t) => t.id === technique)
  const kind = sub.replaces
    ? 'redraft'
    : home
      ? 'new-implementation'
      : 'new-technique'
  // Proposals still waiting for a person. What they add is not in the catalog
  // yet, so two of them could otherwise write the same file.
  const own = slug(sub.repo) + '--' + sub.slug
  const waiting = (await ctx.store.list('prop/'))
    .map(({ value }) => value)
    .filter((p) => p.state === 'open' && p.id !== own)
  const claimed = (file) =>
    waiting.find((p) => p.files.some((f) => f.path === file))
  // A redraft keeps the name of the guide it replaces. Otherwise the guide is
  // named after its repository, plus its variant when that name is taken by
  // a different approach from the same repository, published or waiting.
  const plain = implId(technique, sub.repo)
  const taken = specs.find((s) => s.id === plain)
  const id = sub.replaces
    ? sub.replaces
    : (taken && (taken.variant || '') !== (sub.variant || '')) ||
        claimed(implPath({ technique, id: plain }))
      ? implId(technique, sub.repo, sub.variant || sub.slug)
      : plain
  const guide = implementation(ctx, sub, technique, id)
  const stem = implPath(guide).slice(0, -5)
  const files = []
  const notes = []
  if (!sub.replaces) {
    if (ctx.models.canIllustrate())
      try {
        await ctx.say('illustrator', 'Drawing the picture for ' + sub.title, {
          repo: sub.repo,
          title: sub.title,
          id,
        })
        const art = await illustration(ctx, sub, style || '', specs)
        guide.brief = art.brief
        files.push({ path: stem + '.' + art.ext, base64: art.base64 })
        await ctx.done('illustrator', {
          summary: 'Drew the picture for ' + sub.title + ' (' + sub.repo + ').',
          touched: [
            { title: sub.title, id },
            { title: sub.repo, url: 'https://github.com/' + sub.repo },
          ],
        })
      } catch (e) {
        notes.push('No illustration: ' + e.message)
        await ctx.done('illustrator', {
          ok: false,
          error: 'No picture for ' + sub.title + ': ' + e.message,
        })
      }
    else
      notes.push(
        'No illustration: no image model is configured. The card shows the cited file names until one is added.',
      )
  }
  files.unshift({ path: stem + '.json', text: json(guide) })
  if (kind === 'new-technique') {
    const listed = goals.find((g) =>
      g.techniques.some((t) => t.id === technique),
    )
    // A waiting proposal may already introduce this technique. Both then
    // carry the same technique.json and the same line in goals.json, so
    // either one can merge first and the other still merges cleanly.
    const file = 'content/techniques/' + technique + '/technique.json'
    const first = claimed(file)
    const theirs = first?.files.find((f) => f.path === file).text
    const entry = theirs
      ? JSON.parse(theirs)
      : {
          id: technique,
          title: sub.title,
          category: sub.category,
          goal: listed?.id || sub.goal || '',
          summary: sentence(sub.guide.summary),
        }
    const goal = entry.goal
    files.unshift({ path: file, text: theirs || json(entry) })
    if (first)
      notes.push(
        '"' +
          first.title +
          '" introduces the same technique. Both carry the same technique.json, so either can merge first.',
      )
    // A technique the taxonomy has never heard of joins its goal.
    if (!listed && goals.some((g) => g.id === goal))
      files.push({
        path: 'content/goals.json',
        text: json(
          goals.map((g) =>
            g.id === goal
              ? {
                  ...g,
                  techniques: [
                    ...g.techniques,
                    {
                      id: technique,
                      title: entry.title,
                      category: entry.category,
                    },
                  ],
                }
              : g,
          ),
        ),
      })
    if (!goal)
      notes.push(
        'This technique has no goal yet. Add one to its technique.json before merging.',
      )
  }
  const name = sub.variant ? sub.title + ' · ' + sub.variant : sub.title
  const proposal = {
    id: own,
    kind,
    title:
      (kind === 'new-technique'
        ? 'Add '
        : kind === 'redraft'
          ? 'Refresh '
          : 'Add implementation: ') +
      name +
      ' (' +
      sub.repo +
      ')',
    repo: sub.repo,
    technique,
    sub: sub.slug,
    score: sub.verify?.score ?? null,
    files,
    body: report(ctx, sub, row, kind, notes),
    state: 'open',
    created: new Date(ctx.now()).toISOString(),
  }
  if (ctx.proposer) proposal.pr = await ctx.proposer.open(proposal)
  // A pull request holds the picture from here on. The ledger is read whole
  // on every run, so it keeps the picture's path and not its bytes.
  await ctx.store.put(
    'prop/' + proposal.id,
    proposal.pr
      ? {
          ...proposal,
          files: files.map((f) => (f.base64 != null ? { path: f.path } : f)),
        }
      : proposal,
  )
  ctx.log(
    'propose ' + proposal.title + (proposal.pr ? ' → ' + proposal.pr.url : ''),
  )
  return proposal
}
// Record what a human decided, and let triage learn from it.
export async function settleProposal(ctx, id, outcome, reason = '') {
  const at = new Date(ctx.now()).toISOString()
  const p = await update(ctx.store, 'prop/' + id, (p) => {
    p.state = outcome
    p.reason = reason
    p.settled = at
  })
  if (p.sub) {
    const key = 'sub/' + p.repo.toLowerCase() + '/' + p.sub
    if (await ctx.store.get(key))
      await update(ctx.store, key, (s) => {
        s.state = outcome
        s.reason = reason
        s.updated = at
      })
    const row = await ctx.store.get(repoKey(p.repo))
    if (row) {
      await update(ctx.store, 'stats/feeds', (stats) => {
        for (const feed of new Set(row.feeds.map((f) => f.feed))) {
          const s = (stats[feed] ||= { merged: 0, rejected: 0 })
          s[outcome]++
        }
      })
      const open = (
        await ctx.store.list('sub/' + p.repo.toLowerCase() + '/')
      ).some(
        ({ value }) => !['merged', 'rejected', 'backlog'].includes(value.state),
      )
      if (!open)
        await update(ctx.store, repoKey(p.repo), (r) => {
          r.state = 'done'
          r.updated = at
        })
    }
  }
  return p
}
// Pull request outcomes on GitHub flow back into the ledger.
export async function syncProposals(ctx) {
  if (!ctx.cfg.repo) return 0
  let settled = 0
  for (const { value: p } of await ctx.store.list('prop/')) {
    if (p.state !== 'open' || !p.pr) continue
    const pr = await ctx.gh.pull(ctx.cfg.repo, p.pr.number)
    if (pr.state !== 'closed') continue
    const label = (pr.labels || [])
      .map((l) => l.name)
      .find((n) => ['shallow', 'wrong', 'duplicate', 'not-notable'].includes(n))
    await settleProposal(
      ctx,
      p.id,
      pr.merged ? 'merged' : 'rejected',
      pr.merged ? '' : label || 'closed',
    )
    settled++
  }
  return settled
}
