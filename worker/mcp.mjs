// The hosted MCP endpoint: the same tools as the local server, over HTTP, with
// nothing to install.
//
//   claude mcp add --transport http blueprintbin https://<site>/api/mcp
//
// Reading needs no account. Voting and commenting need the person's agent
// token, sent as `Authorization: Bearer pb_...`. Each request is served on its
// own, so nothing is kept between calls.
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { register, instructions } from '../lib/mcp-tools.mjs'
import pkg from '../package.json' with { type: 'json' }
// Agents call from anywhere. The endpoint never reads a browser's cookies.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
}
export async function serve(request, api) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: cors })
  const server = new McpServer(
    { name: 'blueprintbin', version: pkg.version },
    { instructions },
  )
  register(server, z, api)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  const r = await transport.handleRequest(request)
  const headers = new Headers(r.headers)
  for (const [k, v] of Object.entries(cors)) headers.set(k, v)
  return new Response(r.body, { status: r.status, headers })
}
