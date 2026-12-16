// Upkeep. Once a day, every repository in the catalog is compared with the
// revision its guides were written from, and the catalog is brought up to
// date in place. Nothing waits for a person. A guide that cannot be brought
// up to date stays pinned to the revision it describes, where every line it
// cites still stands, and says so with a mark.
//
//   repository head unchanged       nothing to read
//   cited files unchanged           the guide stays as it is
//   cited lines only moved          the guide moves to the new revision
//   cited logic changed             the guide is written and audited again
//   it could not be written again   flagged "upstream changed", and tried
//                                   again on later days, TRIES times in all
//   a cited file is gone            flagged "upstream moved on"
//   repository archived             flagged
//   repository gone                 flagged, and listed for a person: the
//                                   lines the guide cites cannot be read
//   license changed                 the guide says the new one, listed
//   owner opted out                 the repository and its guides go
//
// What it knows between runs is in content/upstream.json:
//   repos[owner/name]  the day it was last checked, the head seen then and
//                      the license GitHub reported
//   held[guide id]     a rewrite that failed, the cited code it failed on
//                      and how many times, so the same code is paid for
//                      TRIES times and no more
import { stored, implPath, naming } from '../lib/format.mjs'
import { locate } from './refresh.mjs'
import { implementation } from './propose.mjs'
import { author } from './run.mjs'
import { BudgetError } from './models.mjs'
import { pool } from './map.mjs'
import { day, subKey } from './store.mjs'
import { TOPIC, removal } from './optout.mjs'
import { memoryStore } from './store.mjs'
// How many days a rewrite is tried against the same code. A model does not
// write the same guide twice, so a second and a third day often pass.
export const TRIES = 3
const json = (v) => JSON.stringify(v, null, 2) + '\n'
const spdx = (meta) =>
  meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
    ? meta.license.spdx_id
    : null
const paths = (s) => [...new Set(s.evidence.map((e) => e.path))]
// The cited code a rewrite was tried against, as one string.
const codeKey = (s, blobs) =>
  paths(s)
    .map((p) => p + ':' + blobs[p])
    .join('|')
const why = {
  unavailable: 'the repository is no longer on GitHub',
  archived: 'the repository was archived',
  'moved on': 'the files it describes were removed upstream',
  changed:
    'the code changed and the guide could not be brought up to date by itself',
}
// Everything GitHub has to say about one repository today. Reads only.
async function look(ctx, repo, specs, known) {
  let meta
  try {
    meta = await ctx.gh.repo(repo)
  } catch (e) {
    if (e.status === 404) return { gone: true }
    throw e
  }
  const head = await ctx.gh.head(meta.full_name, meta.default_branch)
  // Yesterday's head, with every guide settled against it: nothing to read.
  if (specs.every((s) => s.sha === head) || known?.head === head)
    return { meta, head, settled: true }
  const wanted = [...new Set(specs.flatMap(paths))]
  const blobs = {}
  let tree = null
  try {
    tree = await ctx.gh.tree(meta.full_name, head)
  } catch (e) {
    if (e.status === 429) throw e
  }
  if (tree && !tree.truncated) {
    const at = new Map(tree.files.map((f) => [f.path, f.sha]))
    for (const p of wanted) blobs[p] = at.get(p) || null
  } else
    for (const p of wanted)
      blobs[p] = await ctx.gh.blob(meta.full_name, p, head)
  return { meta, head, blobs }
}
// state: the parsed content/upstream.json. drafts: how many guides may be
// written again in this run. only: repositories to look at, or all of them.
// Returns the files to write, the next state, changelog lines and a report.
export async function upkeep(ctx, { state = {}, drafts, only = [] } = {}) {
  const today = day(ctx.now())
  const { specs, techniques } = await ctx.catalog()
  const technique = (s) => techniques.find((t) => t.id === s.technique)
  const next = {
    repos: { ...(state.repos || {}) },
    held: { ...(state.held || {}) },
  }
  const report = {
    date: today,
    repos: 0,
    guides: 0,
    current: 0,
    repinned: [],
    rewritten: [],
    flagged: [],
    cleared: [],
    licenses: [],
    held: [],
    waiting: [],
    optout: [],
    errors: [],
    stopped: '',
    spent: { in: 0, out: 0, calls: 0 },
  }
  // A guide changes at most once per run. Changes build up here.
  const edits = new Map()
  const edit = (s, change) => {
    const now = edits.get(s.id) || { ...stored(s, technique(s)) }
    delete now.checked
    edits.set(s.id, { ...now, ...change })
  }
  const flagOf = (s) =>
    edits.has(s.id) ? edits.get(s.id).upstream : s.upstream
  const label = (s) => naming(s) + ' (' + s.repo + ')'
  // What a line about a guide links to: the guide, its repository, and,
  // when upstream commits caused the change, those commits.
  const about = (s, head) => ({
    id: s.id,
    name: label(s),
    title: naming(s),
    repo: s.repo,
    ...(head && head !== s.sha
      ? {
          cause:
            'https://github.com/' + s.repo + '/compare/' + s.sha + '...' + head,
        }
      : {}),
  })
  const flag = (s, upstream) => {
    if (flagOf(s) === upstream) return
    edit(s, { upstream })
    report.flagged.push({ ...about(s, heads.get(s.repo)), upstream })
  }
  // A flag that no longer holds comes off.
  const clear = (s, ...flags) => {
    if (!flags.includes(flagOf(s))) return
    const now = { ...(edits.get(s.id) || stored(s, technique(s))) }
    delete now.upstream
    delete now.checked
    edits.set(s.id, now)
    report.cleared.push(about(s, heads.get(s.repo)))
  }
  // The newest commit seen in each repository this run.
  const heads = new Map()
  const groups = new Map()
  for (const s of specs) {
    if (!s.evidence?.length || !s.repo || !s.sha) continue
    const key = s.repo.toLowerCase()
    if (only.length && !only.some((r) => r.toLowerCase() === key)) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(s)
  }
  // Repositories not looked at for the longest come first, so a run cut
  // short by a rate limit picks up where it stopped.
  const order = [...groups.keys()].sort((a, b) =>
    (next.repos[a]?.checked || '').localeCompare(next.repos[b]?.checked || ''),
  )
  const todo = []
  await pool(order, 6, async (key) => {
    if (report.stopped) return
    const group = groups.get(key)
    let seen
    await ctx.say(
      'watch',
      'Comparing ' +
        group[0].repo +
        ' with ' +
        (group.length === 1 ? 'its guide' : 'its ' + group.length + ' guides'),
      // One guide can be linked by name. Several are reached by the repository.
      group.length === 1
        ? { repo: group[0].repo, id: group[0].id, title: 'its guide' }
        : { repo: group[0].repo },
    )
    // A held rewrite with tries left, not tried today, is a reason to read
    // the repository even when its head has not moved.
    const retry = group.some((s) => {
      const h = next.held[s.id]
      return h && (h.tries || 1) < TRIES && h.at !== today
    })
    const seenBefore = next.repos[key]
    try {
      seen = await look(
        ctx,
        group[0].repo,
        group,
        retry && seenBefore ? { ...seenBefore, head: null } : seenBefore,
      )
    } catch (e) {
      if (e.status === 429) report.stopped = e.message
      else report.errors.push(group[0].repo + ': ' + e.message)
      return
    }
    report.repos++
    report.guides += group.length
    if (seen.head) heads.set(group[0].repo, seen.head)
    const known = next.repos[key] || {}
    if (seen.gone) {
      // One 404 can be a hiccup. Two days running is a repository that left.
      if (known.gone && known.gone < today)
        for (const s of group) flag(s, 'unavailable')
      next.repos[key] = { ...known, gone: known.gone || today, checked: today }
      return
    }
    const { meta, head } = seen
    const license = spdx(meta)
    const row = { checked: today, head, license }
    for (const s of group) clear(s, 'unavailable')
    if ((meta.topics || []).includes(TOPIC)) {
      report.optout.push(group[0].repo)
      return
    }
    for (const s of group)
      if (meta.archived && !flagOf(s)) flag(s, 'archived')
      else if (!meta.archived) clear(s, 'archived')
    // The first look only notes the license. After that a change is news.
    if ('license' in known && known.license !== license) {
      report.licenses.push({
        repo: group[0].repo,
        from: known.license,
        to: license,
      })
      for (const s of group) edit(s, { license })
    }
    let settled = true
    if (!seen.settled)
      for (const s of group) {
        if (s.sha === head) {
          report.current++
          continue
        }
        const cited = paths(s)
        const missing = cited.filter((p) => !seen.blobs[p])
        if (missing.length) {
          flag(s, 'moved on')
          continue
        }
        const changed = cited.filter((p) => seen.blobs[p] !== s.blobs?.[p])
        if (!changed.length) {
          clear(s, 'moved on', 'changed')
          delete next.held[s.id]
          report.current++
          continue
        }
        // Where each cited block sits in the new files, if it is still
        // there word for word.
        let moved = null
        try {
          const texts = {}
          for (const p of changed)
            texts[p] = {
              old: (await ctx.gh.raw(s.repo, s.sha, p)).split(/\r?\n/),
              new: (await ctx.gh.raw(meta.full_name, head, p)).split(/\r?\n/),
            }
          moved = s.evidence.map((e) => {
            if (!texts[e.path]) return e
            const start = locate(
              texts[e.path].old.slice(e.start - 1, e.end),
              texts[e.path].new,
              e.start,
            )
            return start
              ? { ...e, start, end: start + (e.end - e.start) }
              : null
          })
        } catch (e) {
          // A file that is gone at the pinned revision, or is not text, has
          // no lines to find: the guide is written again. A read that only
          // failed says nothing about the code, so the guide is left for
          // tomorrow and no rewrite is paid for.
          if (e.status !== 404 && e.status !== 415) {
            report.errors.push(label(s) + ': ' + e.message)
            settled = false
            continue
          }
        }
        if (moved?.every(Boolean)) {
          edit(s, {
            sha: head,
            evidence: moved,
            files: moved.map((e) => e.path + '#L' + e.start + '-L' + e.end),
            blobs: { ...s.blobs, ...seen.blobs },
            verified_at: today,
          })
          clear(s, 'moved on', 'changed')
          delete next.held[s.id]
          report.repinned.push(about(s, head))
          continue
        }
        const code = codeKey(s, seen.blobs)
        const was = next.held[s.id]?.code === code ? next.held[s.id] : null
        const tried = was ? was.tries || 1 : 0
        // Tried today already, or as often as it is worth: it rests.
        if (was && (tried >= TRIES || was.at === today)) {
          report.held.push({ id: s.id, name: label(s), reason: was.reason })
          // With tries left the repository is read again tomorrow.
          if (tried < TRIES) settled = false
          continue
        }
        settled = false
        todo.push({
          s,
          meta,
          head,
          blobs: seen.blobs,
          code,
          license,
          key,
          tried,
        })
      }
    else report.current += group.length
    // A repository with a rewrite still owed is read again tomorrow.
    next.repos[key] = settled ? row : { ...row, head: known.head }
  })
  // The paid part: guides whose cited logic changed.
  let able = true
  try {
    ctx.models.pick('draft')
  } catch {
    able = false
  }
  const cap = drafts ?? ctx.cfg.caps.drafts
  let done = 0
  for (const job of todo) {
    const { s, meta, head, blobs, code, license, tried } = job
    const wait = (reason) =>
      report.waiting.push({ id: s.id, name: label(s), reason })
    if (!able) {
      wait('no model key is set')
      continue
    }
    if (report.stopped || done >= cap) {
      wait(report.stopped || 'over the limit of ' + cap + ' rewrites a run')
      continue
    }
    done++
    await ctx.say(
      'watch',
      'Rewriting ' + label(s) + ' against the new code',
      about(s, head),
    )
    const slug = s.id.slice(s.technique.length + 2)
    const at = new Date(ctx.now()).toISOString()
    const sub = {
      slug,
      title: s.title,
      variant: s.variant || '',
      goal: s.goal || '',
      category: s.category,
      summary: s.summary,
      files: paths(s),
      // What the guide cites today says where to look in a long file.
      symbols: [...new Set(s.evidence.map((e) => e.symbol).filter(Boolean))],
      technique: s.technique,
      verdict: 'new_implementation',
      notability: 10,
      reason: 'Upstream changed the cited code.',
      repo: meta.full_name,
      sha: head,
      license,
      blobs: Object.fromEntries(paths(s).map((p) => [p, blobs[p]])),
      tech: s.tech,
      score: 99,
      replaces: s.id,
      state: 'mapped',
      created: at,
      updated: at,
      cost: { in: 0, out: 0, calls: 0 },
    }
    await ctx.store.put(subKey(sub.repo, slug), sub)
    let made
    try {
      made = await author(ctx, sub)
    } catch (e) {
      if (e instanceof BudgetError) report.stopped = e.message
      wait(e.message)
      continue
    }
    for (const k of ['in', 'out', 'calls'])
      report.spent[k] += made.cost?.[k] || 0
    if (made.state === 'verified') {
      const guide = implementation(ctx, made, s.technique, s.id)
      // The repository keeps the name the catalog knows it by, and the
      // picture and its brief stay: the technique is the same one.
      edits.set(s.id, {
        ...guide,
        repo: s.repo,
        ...(s.brief ? { brief: s.brief } : {}),
        ...(s.created ? { created: s.created } : {}),
        ...(flagOf(s) === 'archived' ? { upstream: 'archived' } : {}),
      })
      delete next.held[s.id]
      next.repos[job.key] = { ...next.repos[job.key], head }
      report.rewritten.push({
        ...about(s, head),
        score: made.verify?.score ?? null,
      })
      continue
    }
    // A try that never reached a model does not use up the run's limit.
    if (!made.cost?.calls) done--
    // A guide that came back incomplete or failed its audit is a real
    // answer about this code, and so is a cited file that turned into
    // generated, minified or binary content. Anything else is a fault to
    // try again.
    const reason = made.reason || 'the rewrite did not finish'
    if (
      made.verify ||
      /^(Guide incomplete|Draft kept repeating)/.test(reason) ||
      /is not readable source text$/.test(reason)
    ) {
      next.held[s.id] = { code, reason, at: today, tries: tried + 1 }
      flag(s, 'changed')
      report.held.push({ id: s.id, name: label(s), reason })
    } else wait(reason)
  }
  // An owner who set the opt-out topic is taken out, one repository a run
  // so two removals never rewrite the same pack.
  const removed = []
  if (report.optout.length) {
    const repo = report.optout[0]
    const gone = await removal(
      { ...ctx, proposer: null, store: memoryStore(), log: () => {} },
      repo,
      'The repository carries the ' + TOPIC + ' topic.',
    )
    removed.push(...gone.files)
    for (const s of groups.get(repo.toLowerCase())) {
      edits.delete(s.id)
      delete next.held[s.id]
    }
    delete next.repos[repo.toLowerCase()]
    report.removed = repo
  }
  // Repositories that left the catalog leave the state too.
  if (!only.length) {
    const live = new Set(specs.map((s) => String(s.repo).toLowerCase()))
    for (const k of Object.keys(next.repos))
      if (!live.has(k)) delete next.repos[k]
    const ids = new Set(specs.map((s) => s.id))
    for (const k of Object.keys(next.held)) if (!ids.has(k)) delete next.held[k]
  }
  const sorted = (o) =>
    Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
  const files = [
    ...[...edits.values()].map((g) => ({ path: implPath(g), text: json(g) })),
    ...removed,
  ]
  files.push({
    path: 'content/upstream.json',
    text: json({ repos: sorted(next.repos), held: sorted(next.held) }),
  })
  // Guides that carry a flag after this run. Only one whose repository is
  // gone is for a person: its cited lines can no longer be read. The rest
  // stay on the revision they describe, and nobody has to do anything.
  const attention = specs
    .map((s) => ({ s, upstream: flagOf(s) }))
    .filter(
      (x) =>
        x.upstream &&
        x.s.repo.toLowerCase() !== (report.removed || '').toLowerCase(),
    )
    .map(({ s, upstream }) => ({
      id: s.id,
      name: label(s),
      upstream,
      person: upstream === 'unavailable',
      why:
        (why[upstream] || upstream) +
        (upstream === 'changed' && next.held[s.id]
          ? ' (' +
            next.held[s.id].reason +
            ' ' +
            ((next.held[s.id].tries || 1) < TRIES
              ? 'Try ' +
                (next.held[s.id].tries || 1) +
                ' of ' +
                TRIES +
                ', tried again on the next run'
              : 'Tried ' + TRIES + ' times, and rests until the code changes') +
            ')'
          : ''),
    }))
  return {
    files,
    state: next,
    report: { ...report, attention },
    entries: entries(report, today),
  }
}
// What a run changed, as changelog lines.
// Each line carries links: the guide it is about, by its name, and its
// repository, which leads to the upstream commits when they are the cause.
export function entries(report, date) {
  const links = (list) =>
    list.flatMap((g) =>
      g.title
        ? [
            { title: g.title, id: g.id },
            {
              title: g.repo,
              url: g.cause || 'https://github.com/' + g.repo,
            },
          ]
        : [],
    )
  const line = (text, about = []) => ({
    date,
    kind: 'changed',
    area: 'Catalog',
    text,
    ...(links(about).length ? { links: links(about) } : {}),
  })
  const names = (list) => list.map((x) => x.name).join('; ')
  const out = []
  for (const g of report.rewritten)
    out.push(
      line(
        'Guide rewritten after its repository changed the code it describes: ' +
          g.name +
          '.',
        [g],
      ),
    )
  if (report.repinned.length)
    out.push(
      line(
        (report.repinned.length === 1
          ? 'One guide now points at the newest version of its repository. The code it describes'
          : report.repinned.length +
            ' guides now point at the newest version of their repositories. The code they describe') +
          ' is the same and only the line numbers moved' +
          (report.repinned.length <= 6
            ? ': ' + names(report.repinned) + '.'
            : '.'),
        report.repinned.length <= 6 ? report.repinned : [],
      ),
    )
  for (const g of report.flagged)
    out.push(
      line(
        'Guide marked "upstream ' +
          g.upstream +
          '": ' +
          g.name +
          '. ' +
          sentence(why[g.upstream]),
        [g],
      ),
    )
  for (const g of report.cleared)
    out.push(
      line(
        'Guide no longer marked as out of step with its repository: ' +
          g.name +
          '.',
        [g],
      ),
    )
  for (const l of report.licenses)
    out.push({
      ...line(
        l.repo +
          ' changed its license from ' +
          (l.from || 'none GitHub recognises') +
          ' to ' +
          (l.to || 'none GitHub recognises') +
          '. Its guides now say so.',
      ),
      links: [{ title: l.repo, url: 'https://github.com/' + l.repo }],
    })
  return out
}
const sentence = (s) => (s ? s[0].toUpperCase() + s.slice(1) + '.' : '')
// The report as Markdown: the run's summary and the standing issue.
export function markdown(r) {
  const list = (title, rows, show) =>
    rows.length
      ? ['### ' + title, rows.map((x) => '- ' + show(x)).join('\n')]
      : []
  const guide = (x) => x.name + ' · `' + x.id + '`'
  return (
    [
      '## Daily guide check · ' + r.date,
      'Looked at ' +
        r.repos +
        ' repositories and ' +
        r.guides +
        ' guides. ' +
        r.current +
        ' need nothing, ' +
        r.repinned.length +
        ' moved to a newer revision, ' +
        r.rewritten.length +
        ' rewritten, ' +
        r.flagged.length +
        ' newly flagged.' +
        (r.spent.calls
          ? ' Model use: ' +
            r.spent.calls +
            ' calls, ' +
            r.spent.in +
            ' tokens in, ' +
            r.spent.out +
            ' out.'
          : ''),
      r.stopped
        ? 'Stopped early: ' +
          r.stopped +
          ' The rest is checked on the next run.'
        : '',
      ...list(
        'Needs a person',
        r.attention.filter((x) => x.person),
        (x) => guide(x) + ': ' + x.why + '.',
      ),
      ...list(
        'Staying on the revision they describe, nothing to do',
        r.attention.filter((x) => !x.person),
        (x) => guide(x) + ': ' + x.why + '.',
      ),
      r.removed
        ? 'Removed ' +
          r.removed +
          ' and its guides: the owner set the `' +
          TOPIC +
          '` topic.'
        : '',
      ...list(
        'Owner asked for removal, next in line',
        r.optout.filter((x) => x !== r.removed),
        (x) => x,
      ),
      ...list(
        'License changed',
        r.licenses,
        (x) => x.repo + ': ' + (x.from || 'none') + ' → ' + (x.to || 'none'),
      ),
      ...list(
        'Rewritten today',
        r.rewritten,
        (x) =>
          guide(x) +
          (x.score != null
            ? ' · ' + Math.round(x.score * 100) + '% of claims supported'
            : ''),
      ),
      ...list('Moved to a newer revision today', r.repinned, guide),
      ...list(
        'Waiting for a rewrite',
        r.waiting,
        (x) => guide(x) + ': ' + x.reason,
      ),
      ...list('Could not be checked', r.errors, (x) => x),
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  )
}
