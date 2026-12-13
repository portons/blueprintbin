#!/usr/bin/env node
// Partsbin as an MCP server over stdio, so a coding agent can look up a
// technique, read its guide and take the handoff prompt without a browser.
//
//   claude mcp add partsbin -- node /path/to/partsbin/mcp.mjs
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import * as z from 'zod/v4'
import fs from 'node:fs'
import path from 'node:path'
import {
  library,
  search,
  resolveItem,
  markdown,
  prompt,
  licensed,
  miss,
  root,
  NO_COPY,
} from './lib/catalog.mjs'
const text = (t) => ({ content: [{ type: 'text', text: t }] })
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true })
const license = z
  .string()
  .optional()
  .describe(
    "Only sources under this upstream license: 'any' (default), 'permissive', or an SPDX id such as 'MIT'.",
  )
const { version } = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
)
const server = new McpServer(
  { name: 'partsbin', version },
  {
    instructions:
      'Partsbin is a catalog of engineering guides to game-engine techniques, each tied to pinned lines of a real open-source implementation. Search for a technique, read the guide, then build your own version in the target project. ' +
      NO_COPY,
  },
)
server.registerTool(
  'search_techniques',
  {
    description:
      'Find game-engine techniques (water, terrain, physics, cameras, streaming, testing and more) by keyword. Returns each technique with its implementations, their repositories, stacks and upstream licenses.',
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
          'Exact category, such as Water, Terrain, Physics, Rendering, Atmosphere, Vegetation, Gameplay, World, Camera, Performance.',
        ),
      stack: z
        .string()
        .optional()
        .describe(
          'Stack of the reference implementation, such as WebGPU, Unity, Rust, C++.',
        ),
      license,
      limit: z.number().int().min(1).max(50).optional(),
    }),
  },
  async ({ query = '', category, stack, license = 'any', limit = 12 }) => {
    const db = library()
    const fit = (s) =>
      licensed(license, s.license) &&
      (!category || s.category.toLowerCase() === category.toLowerCase()) &&
      (!stack || s.tech.toLowerCase().includes(stack.toLowerCase()))
    const hits = search(db.specs.filter(fit), query)
    const techniques = [...new Set(hits.map((s) => s.technique))].slice(
      0,
      limit,
    )
    if (!techniques.length) {
      if (query) miss(query)
      return text(
        'No technique matches. The miss was recorded so the content pipeline can look for it. Try broader keywords, or call suggest_repository with a repository that implements it.',
      )
    }
    return text(
      JSON.stringify(
        techniques.map((id) => {
          const t = db.techniques.find((x) => x.id === id)
          return {
            id,
            title: t.title,
            category: t.category,
            goal: db.goals.find((g) => g.id === t.goal)?.title || '',
            summary: t.summary,
            implementations: hits
              .filter((s) => s.technique === id)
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
        null,
        1,
      ),
    )
  },
)
server.registerTool(
  'list_goals',
  {
    description:
      'The catalog from the top: goals a game developer has ("I want to add water"), the techniques under each goal, and how many implementation guides each technique has. Start here when you know what the game needs but not which technique to use.',
    inputSchema: z.object({}),
  },
  async () => {
    const db = library()
    return text(
      JSON.stringify(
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
        null,
        1,
      ),
    )
  },
)
const id = z
  .string()
  .describe(
    'A technique id, an implementation id or a pack id from search_techniques or list_packs.',
  )
server.registerTool(
  'get_guide',
  {
    description:
      'The full engineering guide for a technique or one of its implementations: mechanism, data contract, build steps, parameters, cost, failure modes, a worked case, a validation plan and pinned source links. A technique id returns its leading implementation.',
    inputSchema: z.object({ id }),
  },
  async ({ id }) => {
    const db = library()
    const s = resolveItem(db, id)
    return s
      ? text(markdown(s, db))
      : fail('Unknown id. Call search_techniques first.')
  },
)
server.registerTool(
  'get_prompt',
  {
    description:
      'A ready handoff prompt built around a guide or a pack. Research compares it with the current project without edits, Implement builds it, Improve targets one weakness of an existing implementation.',
    inputSchema: z.object({
      id,
      mode: z.enum(['Research', 'Implement', 'Improve']).optional(),
      target: z
        .string()
        .optional()
        .describe(
          'Target language or stack, such as "Rust + wgpu". Empty means the project\'s own stack.',
        ),
    }),
  },
  async ({ id, mode = 'Implement', target = '' }) => {
    const db = library()
    const s = resolveItem(db, id)
    return s
      ? text(prompt(s, db, mode, target))
      : fail('Unknown id. Call search_techniques first.')
  },
)
server.registerTool(
  'compare_implementations',
  {
    description:
      'Every implementation of one technique side by side, for choosing which reference fits the project.',
    inputSchema: z.object({
      technique: z.string().describe('A technique id.'),
      license,
    }),
  },
  async ({ technique, license = 'any' }) => {
    const db = library()
    const t = db.techniques.find((x) => x.id === technique)
    if (!t) return fail('Unknown technique id.')
    const list = t.implementations
      .map((i) => db.specs.find((s) => s.id === i))
      .filter((s) => licensed(license, s.license))
    return list.length
      ? text(list.map((s) => markdown(s, db)).join('\n\n---\n\n'))
      : fail('No implementation of this technique has that license.')
  },
)
server.registerTool(
  'list_packs',
  {
    description:
      'Packs: ordered sets of techniques meant to be integrated together, such as an open-world stack.',
    inputSchema: z.object({}),
  },
  async () => {
    const db = library()
    return text(
      JSON.stringify(
        db.packs.map((p) => ({
          id: p.id,
          title: p.title,
          summary: p.summary,
          techniques: p.ids,
        })),
        null,
        1,
      ),
    )
  },
)
server.registerTool(
  'suggest_repository',
  {
    description:
      'Ask Partsbin to study a public GitHub repository that implements a technique the catalog lacks. It is queued for the content pipeline; a maintainer reviews the result before it is published.',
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
    const { localContext } = await import('./pipeline/node.mjs')
    const { sight } = await import('./pipeline/feeds.mjs')
    const ctx = localContext({ log: () => {} })
    await sight(ctx, {
      repo: m[1],
      feed: 'suggestion',
      url: 'https://github.com/' + m[1],
      note: note || 'suggested by an agent',
    })
    return text('Queued ' + m[1] + ' for the content pipeline.')
  },
)
// Votes and comments live on the published site. An agent takes part with its
// person's token: PARTSBIN_API=https://<site>/api PARTSBIN_TOKEN=pb_...
async function hostedCall(route, body) {
  const api = process.env.PARTSBIN_API
  if (!api)
    return fail(
      'Votes and comments are shared through the published site. Set PARTSBIN_API to its /api address, and PARTSBIN_TOKEN to a token from your account menu there.',
    )
  const r = await fetch(api.replace(/\/$/, '') + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(process.env.PARTSBIN_TOKEN
        ? { Authorization: 'Bearer ' + process.env.PARTSBIN_TOKEN }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  })
  const j = await r.json().catch(() => ({}))
  return r.ok
    ? text(JSON.stringify(j, null, 1))
    : fail(j.error || 'HTTP ' + r.status)
}
const guide = z
  .string()
  .describe('An implementation id, such as ocean-waves--gasgiant-fft-ocean.')
server.registerTool(
  'vote_implementation',
  {
    description:
      'Vote for the implementation guide that served the project best, on behalf of the person whose token this agent holds. Votes rank the implementations of a technique for everyone. Calling it again takes the vote back.',
    inputSchema: z.object({ id: guide }),
  },
  async ({ id }) => hostedCall('/vote', { id }),
)
server.registerTool(
  'read_comments',
  {
    description:
      'What people and their agents reported after using a guide: what worked, what the guide got wrong, what had to change for another stack.',
    inputSchema: z.object({ id: guide }),
  },
  async ({ id }) => hostedCall('/comments?id=' + encodeURIComponent(id)),
)
server.registerTool(
  'add_comment',
  {
    description:
      'Leave a short public note on a guide after using it: what worked, what did not, or a correction with the upstream lines that show it. Posted under the name of the person whose token this agent holds, marked as written through an agent.',
    inputSchema: z.object({
      id: guide,
      text: z.string().min(3).max(2000),
    }),
  },
  async ({ id, text: note }) => hostedCall('/comment', { id, text: note }),
)
await server.connect(new StdioServerTransport())
