#!/usr/bin/env node
// Partsbin as an MCP server over stdio, reading the catalog in this folder.
//
//   claude mcp add partsbin -- node /path/to/partsbin/mcp.mjs
//
// The published site serves the same tools with nothing to install:
//
//   claude mcp add --transport http partsbin https://<site>/api/mcp
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import * as z from 'zod/v4'
import fs from 'node:fs'
import path from 'node:path'
import { library, miss, root } from './lib/catalog.mjs'
import { register, instructions } from './lib/mcp-tools.mjs'
const { version } = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
)
// Votes and comments live on the published site. An agent takes part with its
// person's token: PARTSBIN_API=https://<site>/api PARTSBIN_TOKEN=pb_...
async function hosted(route, body) {
  const api = process.env.PARTSBIN_API
  if (!api)
    throw Error(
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
  if (!r.ok) throw Error(j.error || 'HTTP ' + r.status)
  return j
}
const server = new McpServer({ name: 'partsbin', version }, { instructions })
register(server, z, {
  library: async () => library(),
  miss: async (term) => miss(term),
  async suggest(repo, note) {
    const { localContext } = await import('./pipeline/node.mjs')
    const { sight } = await import('./pipeline/feeds.mjs')
    await sight(localContext({ log: () => {} }), {
      repo,
      feed: 'suggestion',
      url: 'https://github.com/' + repo,
      note: note || 'suggested by an agent',
    })
    return 'Queued ' + repo + ' for the content pipeline.'
  },
  vote: (id) => hosted('/vote', { id }),
  comments: (id) => hosted('/comments?id=' + encodeURIComponent(id)),
  comment: (id, text) => hosted('/comment', { id, text }),
})
await server.connect(new StdioServerTransport())
