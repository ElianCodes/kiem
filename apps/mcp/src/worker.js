import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { catalog } from './catalog.js'
import indexes from './indexes.json' with { type: 'json' }

const lookup = catalog(indexes)
const selection = {
  version: z.string().trim().min(1).max(64).optional().describe('Exact release with optional v, or main. Defaults to the latest indexed release.'),
  revision: z.string().regex(/^[0-9a-f]{40}$/).optional().describe('Pass the revision and version returned by search_docs to pin the lookup.'),
}
const annotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: false }
function result(tool, args) {
  const data = lookup(tool, args)
  const text = JSON.stringify(data)
  if (new TextEncoder().encode(text).length > 65536)
    return { isError: true, content: [{ type: 'text', text: '{"error":"request_a_section"}' }] }
  return { isError: !!data.error, content: [{ type: 'text', text }] }
}

const revision = indexes.find(index => index.version === 'main').revision

export default {
  async fetch(request, env) {
    const headers = { 'X-Kiem-Revision': revision, 'Cache-Control': 'no-store' }
    const reject = (status, other = {}) => new Response(null, { status, headers: { ...headers, ...other } })
    const url = new URL(request.url)
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if ((!local && url.origin !== 'https://mcp.kiem.build') || url.pathname !== '/mcp') return reject(404)
    if (request.method !== 'POST') return reject(405, { Allow: 'POST' })
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin && origin !== 'https://kiem.build') return reject(403)
    try {
      // Only trust the edge-provided address. Never retain or log the request.
      const key = request.headers.get('CF-Connecting-IP') || 'unknown'
      if (!(await env.DOCS_LIMIT.limit({ key })).success) return reject(429, { 'Retry-After': '60' })
      const response = await handle(request)
      const out = new Headers(response.headers)
      for (const [name, value] of Object.entries(headers)) out.set(name, value)
      if (!response.body) return new Response(null, { status: response.status, headers: out })
      const body = await response.arrayBuffer()
      if (body.byteLength > 128 * 1024) return reject(413)
      return new Response(body, { status: response.status, headers: out })
    } catch {
      return reject(503, { 'Retry-After': '60' })
    }
  },
}

async function handle(request) {
  const server = new McpServer({ name: 'kiem-docs', version: '0.1.0' })
  server.registerTool('search_docs', {
    description: 'Find public Kiem guide and reference sections. No match means no documentation was found. Check scope for partial answers.',
    annotations, inputSchema: z.strictObject({
      query: z.string().trim().min(1).max(200), limit: z.number().int().min(1).max(10).optional(), ...selection,
    }),
  }, args => result('search_docs', args))
  server.registerTool('get_docs', {
    description: 'Read one Kiem topic or a section by returned ID (for example state#visibility). Related IDs identify prerequisites.',
    annotations, inputSchema: z.strictObject({
      topic: z.string().max(120).regex(/^[a-z][a-z0-9-]*(#[a-z][a-z0-9-]*)?$/),
      section: z.string().max(64).regex(/^[a-z][a-z0-9-]*$/).optional(), ...selection,
    }),
  }, args => result('get_docs', args))
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 16384,
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request)
  } finally {
    await server.close()
  }
}
