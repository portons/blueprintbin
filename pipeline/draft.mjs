// Draft. Turns one mapped subsystem into a guide with the same schema,
// directions and validation the hand-reviewed guides went through.
import { schema, directions, excerpt, validateGuide } from '../lib/guide.mjs'
import { NO_COPY } from '../lib/format.mjs'
import { pool } from './map.mjs'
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
// Files of a subsystem at its pinned revision, excerpted the way guides expect.
export async function sources(ctx, sub) {
  const key = sub.repo + '@' + sub.sha
  const files = await pool(sub.files, 5, async (path) => {
    const id = key + '/' + path
    if (!ctx.cache.has(id))
      ctx.cache.set(id, await ctx.gh.raw(sub.repo, sub.sha, path))
    return { path, text: ctx.cache.get(id) }
  })
  return { files, excerpts: files.map((f) => excerpt(f, sub.title)) }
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
      const guide = validateGuide(json, excerpts)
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
