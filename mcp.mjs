#!/usr/bin/env node
// Blueprint Bin as an MCP server over stdio, reading the catalog in this folder.
//
//   claude mcp add blueprintbin -- node /path/to/blueprintbin/mcp.mjs
//
// The published site serves the same tools with nothing to install:
//
//   claude mcp add --transport http blueprintbin https://<site>/api/mcp
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import * as z from 'zod/v4'
import fs from 'node:fs'
import path from 'node:path'
import { library, miss, root, siteConfig } from './lib/catalog.mjs'
import { register, instructions } from './lib/mcp-tools.mjs'
import { changelog } from './lib/changelog.mjs'
const { version } = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
)
// Votes and comments live on the published site. An agent takes part with its
// person's token: BLUEPRINTBIN_API=https://<site>/api BLUEPRINTBIN_TOKEN=pb_...
async function hosted(route, body) {
  const api = process.env.BLUEPRINTBIN_API
  if (!api)
    throw Error(
      'Votes, saves and comments are shared through the published site. Set BLUEPRINTBIN_API to its /api address, and BLUEPRINTBIN_TOKEN to a token from your account menu there.',
    )
  const r = await fetch(api.replace(/\/$/, '') + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(process.env.BLUEPRINTBIN_TOKEN
        ? { Authorization: 'Bearer ' + process.env.BLUEPRINTBIN_TOKEN }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Error(j.error || 'HTTP ' + r.status)
  return j
}
const api = {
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
  save: (id) => hosted('/like', { id }),
  comments: (id) => hosted('/comments?id=' + encodeURIComponent(id)),
  comment: (id, text) => hosted('/comment', { id, text }),
  counts: async () =>
    process.env.BLUEPRINTBIN_API ? (await hosted('/votes')).counts : {},
  viewer: async () =>
    process.env.BLUEPRINTBIN_API && process.env.BLUEPRINTBIN_TOKEN
      ? (await hosted('/me')).user
      : null,
  site: siteConfig().site,
  changes: async () => changelog(),
  view: async () =>
    fs.readFileSync(path.join(root, 'lib/mcp-app.html'), 'utf8'),
}
// One server per connection, speaking whichever protocol revision the client
// opens with.
serveStdio(() => {
  const server = new McpServer(
    { name: 'blueprintbin', title: 'Blueprint Bin', version },
    { instructions },
  )
  register(server, z, api)
  return server
})
