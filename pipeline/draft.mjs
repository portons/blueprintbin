// Draft. Turns one mapped subsystem into a guide with the same schema,
// directions and validation the hand-reviewed guides went through.
import {
  schema,
  directions,
  excerpt,
  validateGuide,
  BUDGET,
} from '../lib/guide.mjs'
import { NO_COPY } from '../lib/format.mjs'
import { pool } from './map.mjs'
import { facts, unwritten } from './scan.mjs'
const extra = [
  'Describe the mechanism in prose and formulas. Identifiers, constants and short expressions are fine. Never reproduce source lines or comments.',
  'The guide is for agents that will read it and then write their own code. ' +
    NO_COPY,
].join('\n')
const differs =
  'This catalog already holds other implementations of the same technique. Their mechanism summaries are listed under existing and can be taken as accurate. Add a differs field of 40 to 120 words that compares this implementation with them: where the approach, the parameters or the trade-offs part ways, and when someone would pick this one. Describe this implementation only from the supplied files.'
const withDiffers = {
  ...schema,
  properties: { ...schema.properties, differs: { type: 'string' } },
  required: [...schema.required, 'differs'],
}
// Models cite real lines but sometimes name a symbol that sits just outside
// them, or a range that runs into lines they were not given. A citation that
// can be put right is put right; one that cannot is dropped. The guide still
// needs two good ones, and every claim is audited against the code afterwards.
export function mend(guide, excerpts) {
  const prose = [
    guide.mechanism,
    guide.contract,
    guide.integration,
    ...(guide.steps || []),
  ].join(' ')
  const kept = [],
    dropped = []
  const seen = new Set()
  for (const ref of Array.isArray(guide.evidence) ? guide.evidence : []) {
    const file = excerpts.find((f) => f.path === ref.path)
    const why = !file
      ? 'the file was not supplied'
      : !Number.isSafeInteger(ref.start) ||
          !Number.isSafeInteger(ref.end) ||
          ref.start < 1 ||
          ref.end < ref.start
        ? 'the line range is not valid'
        : ref.end - ref.start >= 60
          ? 'the range is longer than 60 lines'
          : ''
    const rows = why
      ? []
      : file.rows.filter(([n]) => n >= ref.start && n <= ref.end)
    const key = ref.path + '#' + ref.start + '-' + ref.end
    if (why || rows.length !== ref.end - ref.start + 1 || seen.has(key)) {
      dropped.push(
        ref.path +
          ' L' +
          ref.start +
          '–' +
          ref.end +
          ': ' +
          (why ||
            (seen.has(key)
              ? 'cited twice'
              : 'some of those lines were omitted from what you were given')),
      )
      continue
    }
    const text = rows.map((r) => r[1]).join('\n')
    let symbol =
      typeof ref.symbol === 'string' &&
      /[a-z_]\w+/i.test(ref.symbol) &&
      text.includes(ref.symbol)
        ? ref.symbol
        : ''
    if (!symbol) {
      // An identifier from those lines that the guide itself talks about,
      // else the first thing the lines declare.
      const words = [...new Set(text.match(/[A-Za-z_]\w{3,}/g) || [])]
      symbol =
        words.find((w) => prose.includes(w)) ||
        facts({ path: ref.path, text }).names[0]?.name ||
        ''
    }
    if (!symbol) {
      dropped.push(key + ': no identifier in those lines matches the guide')
      continue
    }
    seen.add(key)
    kept.push({ path: ref.path, start: ref.start, end: ref.end, symbol })
  }
  return { evidence: kept, dropped }
}
// Files of a subsystem at its pinned revision, excerpted the way guides expect.
export async function sources(ctx, sub) {
  const key = sub.repo + '@' + sub.sha
  const files = await pool(sub.files, 5, async (path) => {
    const id = key + '/' + path
    if (!ctx.cache.has(id))
      ctx.cache.set(id, await ctx.gh.raw(sub.repo, sub.sha, path))
    const text = ctx.cache.get(id)
    const why = unwritten(text)
    if (why)
      throw Object.assign(
        Error(path + ' is ' + why + ', so it is not readable source text'),
        { status: 415 },
      )
    return { path, text }
  })
  // A subsystem in one long file may read four times as much of it as one
  // spread over four files reads of each.
  const budget = Math.max(BUDGET, Math.floor((4 * BUDGET) / files.length))
  return {
    files,
    excerpts: files.map((f) =>
      excerpt(f, sub.title + ' ' + (sub.variant || ''), {
        symbols: sub.symbols || [],
        budget,
      }),
    ),
  }
}
// feedback: notes from a failed validation or review of an earlier attempt.
export async function draft(ctx, sub, feedback = '') {
  const { specs } = await ctx.catalog()
  const { excerpts } = await sources(ctx, sub)
  const peers = sub.technique
    ? specs
        .filter((s) => s.technique === sub.technique && s.id !== sub.replaces)
        .map((s) => ({ repo: s.repo, mechanism: s.mechanism }))
    : []
  let note = feedback,
    spent = { in: 0, out: 0, calls: 0 },
    last
  for (let attempt = 0; attempt < 2; attempt++) {
    const { json, usage, provider, model } = await ctx.models.call('draft', {
      name: 'engineering_guide',
      schema: peers.length ? withDiffers : schema,
      system: [directions, extra, peers.length ? differs : ''].join('\n'),
      input: [
        note
          ? 'A previous attempt was rejected. Fix this before anything else: ' +
            note
          : '',
        JSON.stringify({
          scope: sub.variant ? sub.title + ': ' + sub.variant : sub.title,
          hint: sub.summary,
          repo: sub.repo,
          revision: sub.sha,
          ...(peers.length ? { existing: peers } : {}),
          files: excerpts,
        }),
      ]
        .filter(Boolean)
        .join('\n'),
    })
    spent = {
      in: spent.in + usage.in,
      out: spent.out + usage.out,
      calls: spent.calls + 1,
    }
    try {
      const fixed = mend(json, excerpts)
      if (fixed.evidence.length < 2)
        throw Error(
          'Guide incomplete. Fewer than two citations could be verified. ' +
            (fixed.dropped.join('; ') || 'None were given.') +
            ' Cite at least three ranges of 5 to 40 lines from the numbered lines you were given, each with an identifier that appears inside the range.',
        )
      const guide = validateGuide(
        { ...json, evidence: fixed.evidence },
        excerpts,
      )
      if (peers.length) {
        if (
          String(json.differs || '')
            .trim()
            .split(/\s+/).length < 25
        )
          throw Error('Guide incomplete. Missing detail in differs.')
        guide.differs = json.differs.trim()
      }
      return {
        guide: {
          ...guide,
          excerpted: excerpts.filter((s) => s.partial).map((s) => s.path),
        },
        spent,
        provider,
        model,
      }
    } catch (e) {
      last = e
      note = e.message
    }
  }
  last.spent = spent
  throw last
}
