// The hosted MCP endpoint: the same tools as the local server, over HTTP, with
// nothing to install.
//
//   claude mcp add --transport http blueprintbin https://<site>/api/mcp
//
// Reading needs no account. Voting, saving and commenting need the person's
// agent token, sent as `Authorization: Bearer pb_...`. Each request is served
// on its own, by a server made for it, so nothing is kept between calls. Both
// protocol eras are answered: the per-request one (2026-07-28) and the older
// one that opens with `initialize`.
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  createMcpHandler,
  isLegacyRequest,
} from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { register, instructions } from '../lib/mcp-tools.mjs'
import pkg from '../package.json' with { type: 'json' }
// Agents call from anywhere, a browser-based one included. The endpoint never
// reads a browser's cookies, so any origin may ask.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Max-Age': '86400',
}
// The tool list and the cards are the same for everyone until the next deploy.
const cacheHints = {
  'server/discover': { ttlMs: 300000, cacheScope: 'public' },
  'tools/list': { ttlMs: 300000, cacheScope: 'public' },
  'resources/list': { ttlMs: 300000, cacheScope: 'public' },
}
const limit = { maxRequestBodySize: 65536 }
export async function serve(request, api) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: cors })
  const factory = () => {
    const server = new McpServer(
      { name: 'blueprintbin', title: 'Blueprint Bin', version: pkg.version },
      { instructions, cacheHints },
    )
    register(server, z, api)
    return server
  }
  let r
  // There is no session to listen on or to end, and a GET left open would
  // hold a connection that never says anything.
  if (request.method !== 'POST')
    r = Response.json(
      {
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed. POST only.' },
        id: null,
      },
      { status: 405, headers: { Allow: 'POST, OPTIONS' } },
    )
  else if (await isLegacyRequest(request, undefined, limit)) {
    // A client that opens with `initialize`: one plain JSON answer per request.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await factory().connect(transport)
    r = await transport.handleRequest(request)
  } else
    r = await createMcpHandler(factory, { legacy: 'reject', ...limit }).fetch(
      request,
    )
  const headers = new Headers(r.headers)
  for (const [k, v] of Object.entries(cors)) headers.set(k, v)
  return new Response(r.body, { status: r.status, headers })
}
