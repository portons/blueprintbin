// Orchestration. `tick` moves everything one step under the day's caps and is
// what a schedule calls. `runRepo` takes one repository end to end on request.
import { configure } from './config.mjs'
import { github } from './github.mjs'
import { models, BudgetError } from './models.mjs'
import { discover, sight } from './feeds.mjs'
import { triage } from './triage.mjs'
import { map } from './map.mjs'
import { draft } from './draft.mjs'
import { verify } from './verify.mjs'
import { propose, syncProposals } from './propose.mjs'
import { refresh } from './refresh.mjs'
import { removals } from './optout.mjs'
import { day, repoKey, subKey, update } from './store.mjs'
// env: keys and overrides. store: the ledger. catalog: async () => { techniques, specs, style }.
// pictures: async (guide ids) => [{ mime, base64 }], the published pictures a
// new one takes its look from. providers: extra model providers.
// proposer: opens pull requests, when set.
export function createContext({
  env = {},
  file = {},
  store,
  catalog,
  pictures = async () => [],
  providers = {},
  proposer,
  fetch = globalThis.fetch,
  log = () => {},
  // say(agent, text): what an agent of the crew is doing right now.
  // done(agent, { ok, summary, touched }): it finished. See worker/crew.mjs.
  say = async () => {},
  done = async () => {},
  now = Date.now,
}) {
  const cfg = configure(env, file)
  const ctx = {
    cfg,
    store,
    catalog,
    pictures,
    providers,
    // Always called as a plain function: Cloudflare's fetch refuses to run as
    // a method of another object, which ctx.fetch(...) would make it.
    fetch: (...a) => fetch(...a),
    log,
    say,
    done,
    now,
    cache: new Map(),
  }
  ctx.gh = github({ token: cfg.keys.github, fetch })
  ctx.models = models(ctx)
  ctx.proposer =
    proposer ||
    (cfg.repo && cfg.keys.github
      ? {
          open: (p) =>
            ctx.gh.pullRequest(cfg.repo, {
              base: cfg.branch,
              branch: 'pipeline/' + p.id + '-' + day(now()),
              title: p.title,
              body: p.body,
              files: p.files,
              labels: ['pipeline', p.kind],
            }),
        }
      : null)
  return ctx
}
const left = async (ctx, name) =>
  ctx.cfg.caps[name] -
  ((await ctx.store.get('budget/' + day(ctx.now())))?.[name] || 0)
const used = (ctx, name) =>
  update(
    ctx.store,
    'budget/' + day(ctx.now()),
    (b) => {
      b[name] = (b[name] || 0) + 1
    },
    { tokens: 0, calls: 0, by: {} },
  )
// Draft, audit, and once more with the auditor's notes if the first try fails.
export async function author(ctx, sub) {
  const key = subKey(sub.repo, sub.slug)
  // What the crew's lines about this guide link to.
  const about = {
    repo: sub.repo,
    title: sub.title,
    id: sub.technique ? sub.technique + '--' + sub.slug : '',
  }
  const cost = { ...(sub.cost || { in: 0, out: 0, calls: 0 }) }
  const add = (s) => {
    if (!s) return
    cost.in += s.in
    cost.out += s.out
    cost.calls += s.calls
  }
  const save = (change) =>
    update(ctx.store, key, (s) => {
      Object.assign(s, change, {
        cost,
        updated: new Date(ctx.now()).toISOString(),
      })
    })
  let feedback = '',
    result
  for (let attempt = 1; attempt <= 2; attempt++) {
    let made
    await ctx.say(
      'librarian',
      (attempt > 1 ? 'Rewriting ' : 'Writing ') +
        sub.title +
        ' from ' +
        sub.repo,
      about,
    )
    try {
      made = await draft(ctx, sub, feedback)
    } catch (e) {
      if (e instanceof BudgetError) throw e
      add(e.spent)
      ctx.log('draft ' + sub.repo + ' / ' + sub.title + ': ' + e.message)
      return save({ state: 'backlog', reason: e.message, attempts: attempt })
    }
    add(made.spent)
    await ctx.say(
      'auditor',
      'Checking every claim in ' + sub.title + ' against ' + sub.repo,
      about,
    )
    result = await verify(ctx, sub, made.guide)
    add(result.spent)
    await ctx.done('auditor', {
      touched: [
        { title: sub.title, id: about.id },
        { title: sub.repo, url: 'https://github.com/' + sub.repo },
      ],
      summary:
        (result.pass ? 'Passed ' : 'Sent back ') +
        sub.title +
        ' (' +
        sub.repo +
        '): ' +
        (result.report
          ? Math.round(result.report.score * 100) +
            '% of claims supported, ' +
            result.report.contradicted +
            ' contradicted.'
          : 'it repeated upstream text.'),
    })
    ctx.log(
      'verify ' +
        sub.repo +
        ' / ' +
        sub.title +
        ' (attempt ' +
        attempt +
        '): ' +
        (result.report
          ? Math.round(result.report.score * 100) +
            '% supported, ' +
            result.report.contradicted +
            ' contradicted'
          : 'copied text, ' + result.overlap + ' tokens'),
    )
    if (result.pass)
      return save({
        state: 'verified',
        guide: made.guide,
        verify: result.report,
        author: made.provider + (made.model ? ':' + made.model : ''),
        attempts: attempt,
      })
    feedback = result.feedback
  }
  return save({
    state: 'backlog',
    reason: result.report
      ? 'Audit below the bar: ' +
        Math.round(result.report.score * 100) +
        '% supported, ' +
        result.report.contradicted +
        ' contradicted.'
      : 'Draft kept repeating upstream text.',
    verify: result.report,
    attempts: 2,
  })
}
export async function tick(
  ctx,
  { stages, maps = Infinity, drafts = Infinity } = {},
) {
  const on = (s) => !stages || stages.includes(s)
  const report = {}
  if (on('discover')) report.discover = await discover(ctx)
  if (on('triage')) report.triage = await triage(ctx)
  try {
    if (on('map')) {
      report.mapped = 0
      while (report.mapped < maps && (await left(ctx, 'maps')) > 0) {
        const next = (await ctx.store.list('repo/'))
          .map((x) => x.value)
          .filter((r) => r.state === 'triaged')
          .sort((a, b) => b.score - a.score)[0]
        if (!next) break
        await used(ctx, 'maps')
        await ctx.say(
          'librarian',
          'Reading ' + next.repo + ' to map what is in it',
          { repo: next.repo },
        )
        await map(ctx, next)
        report.mapped++
      }
    }
    if (on('draft')) {
      report.drafted = 0
      // Subsystems an empty account once put in the backlog go back in line.
      for (const { value: s } of await ctx.store.list('sub/'))
        if (s.state === 'backlog' && /^OpenAI 429/.test(s.reason))
          await update(ctx.store, subKey(s.repo, s.slug), (row) => {
            row.state = 'mapped'
            delete row.reason
          })
      while (report.drafted < drafts && (await left(ctx, 'drafts')) > 0) {
        const next = (await ctx.store.list('sub/'))
          .map((x) => x.value)
          .filter((s) => s.state === 'mapped')
          .sort((a, b) => b.score - a.score)[0]
        if (!next) break
        await used(ctx, 'drafts')
        const done = await author(ctx, next)
        if (done.state === 'verified') {
          await propose(ctx, done)
          await update(ctx.store, subKey(done.repo, done.slug), (s) => {
            s.state = 'proposed'
          })
        }
        report.drafted++
      }
    }
  } catch (e) {
    if (!(e instanceof BudgetError)) throw e
    report.stopped = e.message
    ctx.log(e.message)
  }
  if (on('sync')) {
    report.settled = await syncProposals(ctx)
    report.removals = await removals(ctx)
  }
  if (on('refresh')) report.refresh = await refresh(ctx)
  return report
}
// One repository, start to finish, outside the queue. Daily caps on maps and
// drafts do not apply; the token cap still does.
export async function runRepo(
  ctx,
  repo,
  { most = 2, note = 'requested' } = {},
) {
  // Running one repository by hand is a maintainer vouching for it.
  await sight(ctx, {
    repo,
    feed: 'suggestion',
    url: 'https://github.com/' + repo,
    note,
    evidence: { type: 'vouched', url: '', note: 'the maintainer who ran it' },
  })
  await update(ctx.store, repoKey(repo), (r) => {
    if (['rejected', 'done', 'mapped'].includes(r.state)) {
      r.state = 'discovered'
      delete r.reason
    }
  })
  await triage(ctx, 1, repo)
  let row = await ctx.store.get(repoKey(repo))
  if (row.state !== 'triaged')
    return {
      repo: row.repo,
      state: row.state,
      reason: row.reason,
      proposals: [],
    }
  row = await map(ctx, row)
  const proposals = []
  const subs = (await ctx.store.list('sub/' + row.repo.toLowerCase() + '/'))
    .map((x) => x.value)
    .filter((s) => s.state === 'mapped')
    .sort((a, b) => b.notability - a.notability)
    .slice(0, most)
  for (const sub of subs) {
    const done = await author(ctx, sub)
    if (done.state === 'verified') {
      proposals.push(await propose(ctx, done))
      await update(ctx.store, subKey(done.repo, done.slug), (s) => {
        s.state = 'proposed'
      })
    }
  }
  return {
    repo: row.repo,
    state: row.state,
    reason: row.reason,
    subsystems: row.subsystems,
    proposals,
    backlog: (await ctx.store.list('sub/' + row.repo.toLowerCase() + '/'))
      .map((x) => x.value)
      .filter((s) => s.state === 'backlog')
      .map((s) => ({ title: s.title, reason: s.reason })),
  }
}
