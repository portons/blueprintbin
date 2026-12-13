// Blueprint Bin's MCP tools, defined once. The local server (mcp.mjs, over stdio)
// and the hosted endpoint (/api/mcp on the Worker) both register these and
// differ only in `api`, which is where the data comes from:
//
//   library()            the catalog: goals, techniques, specs, packs
//   miss(term)           record a search that found nothing
//   suggest(repo, note)  queue a repository for the pipeline, returns a line
//   vote(id)             cast or take back a vote, as the token's owner
//   comments(id)         comments on one guide
//   comment(id, text)    add one, as the token's owner
import {
  search,
  resolveItem,
  markdown,
  prompt,
  licensed,
  NO_COPY,
} from './format.mjs'
export const instructions =
  'Blueprint Bin is a catalog of engineering guides to game-engine techniques, organised as goals ("I want to add water"), the techniques under each goal, and ranked implementations, each tied to pinned lines of a real open-source repository. Start from list_goals or search_techniques, read a guide with get_guide, then build your own version in the target project. ' +
  NO_COPY
const text = (t) => ({ content: [{ type: 'text', text: t }] })
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true })
const json = (v) => text(JSON.stringify(v, null, 1))
// A tool that reaches the shared site reports its error as a tool error.
const shared = async (work) => {
  try {
    return json(await work())
  } catch (e) {
    return fail(e.message)
  }
}
// What an agent's host needs to know before it lets a call through: looking
// things up changes nothing, and the rest adds a public note, vote or request.
const reads = { readOnlyHint: true, openWorldHint: false }
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
}
export function register(server, z, api) {
  const license = z
    .string()
    .optional()
    .describe(
      "Only sources under this upstream license: 'any' (default), 'permissive', or an SPDX id such as 'MIT'.",
    )
  const id = z
    .string()
    .describe(
      'A technique id, an implementation id or a pack id from list_goals, search_techniques or list_packs.',
    )
  const guide = z
    .string()
    .describe('An implementation id, such as ocean-waves--gasgiant-fft-ocean.')
  server.registerTool(
    'list_goals',
    {
      annotations: reads,
      description:
        'The catalog from the top: goals a game developer has ("I want to add water"), the techniques under each goal, and how many implementation guides each technique has. Start here when you know what the game needs but not which technique to use.',
      inputSchema: z.object({}),
    },
    async () => {
      const db = await api.library()
      return json(
        db.goals.map((g) => ({
          id: g.id,
          goal: g.title,
          techniques: g.techniques.map((t) => ({
            id: t.id,
            title: t.title,
            guides:
              db.techniques.find((x) => x.id === t.id)?.implementations
                .length || 0,
          })),
        })),
      )
    },
  )
  server.registerTool(
    'search_techniques',
    {
      annotations: reads,
      description:
        'Find game-engine techniques (water, terrain, physics, cameras, streaming, netcode and more) by keyword. Returns each technique with its goal and its implementations: repository, variant, stack and upstream license.',
      inputSchema: z.object({
        query: z
          .string()
          .optional()
          .describe(
            'Keywords, such as "river flow" or "vehicle suspension". Empty lists everything.',
          ),
        category: z
          .string()
          .optional()
          .describe(
            'Exact category, such as Water, Terrain, Physics, Rendering, Atmosphere, Vegetation, Animation, AI, Netcode, Camera, Performance.',
          ),
        stack: z
          .string()
          .optional()
          .describe(
            'Stack of the reference implementation, such as WebGPU, Unity, Rust, C++.',
          ),
        license,
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('How many techniques to return, 1 to 50. 12 unless given.'),
      }),
    },
    async ({ query = '', category, stack, license = 'any', limit = 12 }) => {
      const db = await api.library()
      const fit = (s) =>
        !s.preview &&
        licensed(license, s.license) &&
        (!category || s.category.toLowerCase() === category.toLowerCase()) &&
        (!stack || s.tech.toLowerCase().includes(stack.toLowerCase()))
      const hits = search(db.specs.filter(fit), query)
      const techniques = [...new Set(hits.map((s) => s.technique))].slice(
        0,
        limit,
      )
      if (!techniques.length) {
        if (query) await api.miss(query)
        return text(
          'No technique matches. The miss was recorded so the content pipeline can look for it. Try broader keywords, look at list_goals, or call suggest_repository with a repository that implements it.',
        )
      }
      return json(
        techniques.map((tid) => {
          const t = db.techniques.find((x) => x.id === tid)
          return {
            id: tid,
            title: t.title,
            category: t.category,
            goal: db.goals.find((g) => g.id === t.goal)?.title || '',
            summary: t.summary,
            implementations: hits
              .filter((s) => s.technique === tid)
              .map((s) => ({
                id: s.id,
                variant: s.variant || t.title,
                repo: s.repo,
                stack: s.tech,
                license: s.license || 'none declared',
                checked: s.verified_at,
              })),
          }
        }),
      )
    },
  )
  server.registerTool(
    'get_guide',
    {
      annotations: reads,
      description:
        'The full engineering guide for a technique or one of its implementations: mechanism, data contract, build steps, parameters, cost, failure modes, a worked case, a validation plan and pinned source links. A technique id returns its leading implementation.',
      inputSchema: z.object({ id }),
    },
    async ({ id }) => {
      const db = await api.library()
      const s = resolveItem(db, id)
      return s
        ? text(markdown(s, db))
        : fail('Unknown id. Call search_techniques or list_goals first.')
    },
  )
  server.registerTool(
    'get_prompt',
    {
      annotations: reads,
      description:
        'A ready handoff prompt built around a guide or a pack. Research compares it with the current project without edits, Implement builds it, Improve targets one weakness of an existing implementation.',
      inputSchema: z.object({
        id,
        mode: z
          .enum(['Research', 'Implement', 'Improve'])
          .optional()
          .describe('Research, Implement or Improve. Implement unless given.'),
        target: z
          .string()
          .optional()
          .describe(
            'Target language or stack, such as "Rust + wgpu". Empty means the project\'s own stack.',
          ),
      }),
    },
    async ({ id, mode = 'Implement', target = '' }) => {
      const db = await api.library()
      const s = resolveItem(db, id)
      return s
        ? text(prompt(s, db, mode, target))
        : fail('Unknown id. Call search_techniques or list_goals first.')
    },
  )
  server.registerTool(
    'compare_implementations',
    {
      annotations: reads,
      description:
        'Every implementation of one technique side by side, for choosing which reference fits the project.',
      inputSchema: z.object({
        technique: z.string().describe('A technique id.'),
        license,
      }),
    },
    async ({ technique, license = 'any' }) => {
      const db = await api.library()
      const t = db.techniques.find((x) => x.id === technique)
      if (!t) return fail('Unknown technique id.')
      const list = t.implementations
        .map((i) => db.specs.find((s) => s.id === i))
        .filter((s) => s && !s.preview && licensed(license, s.license))
      return list.length
        ? text(list.map((s) => markdown(s, db)).join('\n\n---\n\n'))
        : fail('No implementation of this technique has that license.')
    },
  )
  server.registerTool(
    'list_packs',
    {
      annotations: reads,
      description:
        'Packs: ordered sets of guides meant to be integrated together, such as an open-world stack.',
      inputSchema: z.object({}),
    },
    async () => {
      const db = await api.library()
      return json(
        db.packs.map((p) => ({
          id: p.id,
          title: p.title,
          summary: p.summary,
          guides: p.ids,
        })),
      )
    },
  )
  server.registerTool(
    'suggest_repository',
    {
      annotations: writes,
      description:
        'Ask Blueprint Bin to study a public GitHub repository that implements a technique the catalog lacks. It is queued for the content pipeline, which only takes repositories people have noticed, and a maintainer reviews the result before it is published.',
      inputSchema: z.object({
        repo: z.string().describe('owner/name or a GitHub URL.'),
        note: z
          .string()
          .optional()
          .describe('Which subsystem is worth a guide, in a few words.'),
      }),
    },
    async ({ repo, note = '' }) => {
      const m = repo.match(
        /(?:github\.com\/)?([A-Za-z0-9-]+\/[\w.-]+?)(?:\.git)?\/?$/,
      )
      if (!m) return fail('Give a repository as owner/name.')
      try {
        return text(await api.suggest(m[1], note.slice(0, 140)))
      } catch (e) {
        return fail(e.message)
      }
    },
  )
  server.registerTool(
    'vote_implementation',
    {
      annotations: writes,
      description:
        'Vote for the implementation guide that served the project best, on behalf of the person whose token this agent holds. Votes rank the implementations of a technique for everyone. Calling it again takes the vote back.',
      inputSchema: z.object({ id: guide }),
    },
    async ({ id }) => shared(() => api.vote(id)),
  )
  server.registerTool(
    'read_comments',
    {
      annotations: reads,
      description:
        'What people and their agents reported after using a guide: what worked, what the guide got wrong, what had to change for another stack.',
      inputSchema: z.object({ id: guide }),
    },
    async ({ id }) => shared(() => api.comments(id)),
  )
  server.registerTool(
    'add_comment',
    {
      annotations: writes,
      description:
        'Leave a short public note on a guide after using it: what worked, what did not, or a correction with the upstream lines that show it. Posted under the name of the person whose token this agent holds, marked as written through an agent.',
      inputSchema: z.object({
        id: guide,
        text: z
          .string()
          .min(3)
          .max(2000)
          .describe('The note, in plain text. 3 to 2000 characters.'),
      }),
    },
    async ({ id, text: note }) => shared(() => api.comment(id, note)),
  )
}
