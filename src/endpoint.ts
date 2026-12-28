import { contextualize, issue } from './diagnostic.js'
import type { Params, RequestContext } from './route.js'

const methods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const
type Method = typeof methods[number]
export type Endpoint = (context: RequestContext) => Response | Promise<Response>
export type Handlers = Partial<Record<Method, Endpoint>>

export function allowedMethods(mod: Handlers, file: string, route: string, api: boolean) {
  const found: Method[] = []
  for (const method of api ? methods : ['POST'] as const) {
    if (!(method in mod)) continue
    if (typeof mod[method] !== 'function')
      throw issue('INVALID_HANDLER', 'loader', `${method} must be a function.`, {
        file, route, hint: `Export function ${method}({ request }) and return a Response.`,
      })
    found.push(method)
  }
  if (!api) return found.length ? ['GET', 'HEAD', 'POST'] : undefined
  if (!found.length) throw issue('MISSING_HANDLER', 'loader', 'An API endpoint needs an HTTP method export.', {
    file, route, hint: 'Use export function GET() { return Response.json({ ok: true }) } or export a POST function.',
  })
  if (found.includes('GET') && !found.includes('HEAD')) found.splice(1, 0, 'HEAD')
  return found
}

export function methodNotAllowed(allow = ['GET', 'HEAD']) {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: allow.join(', ') } })
}

export const isRead = (method: string) => method === 'GET' || method === 'HEAD'
export const supported = (method: string) => methods.includes(method as Method)

// Apply the same cap to chunked and fixed-length bodies before handing them
// to application code, including handlers calling request.formData() or json().
const limit = 1024 * 1024
async function bounded(request: Request) {
  if (!request.body) return request
  const tooLarge = () => new Response('Payload Too Large', { status: 413 })
  if (Number(request.headers.get('content-length')) > limit) return tooLarge()
  const chunks: Uint8Array[] = []
  let length = 0
  const reader = request.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > limit) return tooLarge()
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new Request(request.url, { method: request.method, headers: request.headers, signal: request.signal, body: bytes })
}

export async function runEndpoint(
  route: { loader?: string; pattern: string; methods?: string[] },
  mod: Handlers,
  params: Params,
  request: Request,
  site?: string,
  env: Record<string, unknown> = {},
): Promise<Response> {
  const method = request.method
  if (!supported(method) || !route.methods?.includes(method)) return methodNotAllowed(route.methods)
  const handler = method === 'HEAD' ? mod.HEAD ?? mod.GET : mod[method as Method]
  if (!handler) return methodNotAllowed(route.methods)
  if (!isRead(method) && method !== 'OPTIONS') {
    const origin = request.headers.get('origin')
    if ((origin !== null && origin !== new URL(request.url).origin && origin !== site)
      || request.headers.get('sec-fetch-site') === 'cross-site')
      return new Response('Forbidden', { status: 403 })
  }
  const input = await bounded(request)
  if (input instanceof Response) return input
  const headers = new Headers({ 'cache-control': 'private, no-store' })
  const where = { file: route.loader, route: new URL(request.url).pathname }
  let result
  try {
    result = await handler({ request: input, params, headers, env })
  } catch (error) {
    throw contextualize(error, 'HANDLER_FAILED', 'loader', {
      ...where, hint: `Check ${method}() in ${route.loader} and its dependencies.`,
    })
  }
  if (!(result instanceof Response))
    throw issue('INVALID_HANDLER_RESULT', 'loader', `${method}() must return a Response.`, {
      ...where, hint: 'Return a Response on every code path, for example Response.json({ ok: true }).',
    })
  // Response.redirect() can have immutable headers. Keep repeated Set-Cookie
  // values separate while giving explicit response headers precedence.
  const response = new Response(result.body, result)
  for (const [name, value] of headers) {
    if (name !== 'set-cookie' && !response.headers.has(name)) response.headers.set(name, value)
  }
  if (!response.headers.has('set-cookie')) {
    for (const cookie of headers.getSetCookie()) response.headers.append('set-cookie', cookie)
  }
  return response
}
