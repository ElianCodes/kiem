/// <reference lib="dom.asynciterable" />
import { openAsBlob } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, isAbsolute, join, relative } from 'node:path'
import { Readable } from 'node:stream'
import { isRead, methodNotAllowed, supported } from './endpoint.js'
import { pipeline } from 'node:stream/promises'
import { logServerError } from './server-error.js'

export type Handler = ((req: Request) => Promise<Response | undefined>) & { acceptsWrites?: boolean; flatPages?: ReadonlySet<string> }

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
}

const missing = () => new Response('Not Found', { status: 404 })

function safePath(raw: string): string | undefined {
  try {
    const path = decodeURIComponent(raw)
    if (!path.startsWith('/') || path.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(path)) return
    if (path.split('/').some((s) => s === '.' || s === '..')) return
    return path
  } catch {
    return
  }
}

async function staticFile(directory: string, pathname: string): Promise<Response> {
  try {
    const root = await realpath(directory)
    let file = join(root, pathname)
    // Resolve the directory and its index separately. Either may be a symlink.
    for (let depth = 0; depth < 2; depth++) {
      file = await realpath(file)
      const part = relative(root, file)
      if (isAbsolute(part) || part.split(/[\\/]/).some((s, i) => s.startsWith('.') && (i !== 0 || s !== '.well-known'))) {
        return missing()
      }
      const info = await stat(file)
      if (info.isFile()) {
        if (part === '.well-known') return missing()
        const headers = {
          'Content-Type': part === join('.well-known', 'api-catalog')
            ? 'application/linkset+json'
            : types[extname(file).toLowerCase()] ?? 'application/octet-stream',
          'Content-Length': String(info.size),
          'X-Content-Type-Options': 'nosniff',
        }
        return new Response(await openAsBlob(file), { headers })
      }
      if (!info.isDirectory()) return missing()
      file = join(file, 'index.html')
    }
    return missing()
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code && ['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES', 'ENAMETOOLONG'].includes(code)) return missing()
    throw error
  }
}

export function createApp(directory: string, handler: Handler): (req: Request) => Promise<Response> {
  return async (request) => {
    try {
      if (!isRead(request.method) && (!handler.acceptsWrites || !supported(request.method))) return methodNotAllowed()
      const pathname = safePath(new URL(request.url).pathname)
      let response = pathname === undefined ? missing() : await handler(request)
      if (!response) {
        if (!isRead(request.method)) return methodNotAllowed()
        const file = handler.flatPages?.has(pathname!) ? pathname + '.html' : pathname!
        response = await staticFile(directory, file)
        if (response.status === 404) {
          const fallback = await staticFile(directory, '/404.html')
          if (fallback.ok) response = new Response(fallback.body, { status: 404, headers: fallback.headers })
        }
      }
      if (request.method !== 'HEAD') return response
      await response.body?.cancel()
      return new Response(null, response)
    } catch (error) {
      logServerError(error, request.method)
      return new Response(request.method === 'HEAD' ? null : 'Internal Server Error', { status: 500 })
    }
  }
}

const hopHeaders = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'proxy-connection',
  'te',
  'trailer',
  'upgrade',
])

export async function sendResponse(response: Response, res: ServerResponse, head = false) {
  const outgoing: Record<string, string | string[]> = Object.create(null)
  for (const [name, value] of response.headers) {
    if (!hopHeaders.has(name))
      outgoing[name] = name === 'set-cookie' ? response.headers.getSetCookie() : value
  }
  res.writeHead(response.status, outgoing)
  if (head) {
    await response.body?.cancel()
    res.end()
  } else if (response.body) await pipeline(response.body, res)
  else res.end()
}

// Pin the public origin when configured. Only a direct loopback listener
// accepts the literal localhost alias on its own port.
export function nodeRequest(req: IncomingMessage, origin: string, publicOrigin?: string): Request {
  const url = new URL(publicOrigin ?? origin)
  const { localAddress, localPort } = req.socket
  const host = req.headers.host?.toLowerCase()
  if (!publicOrigin && (localAddress === '127.0.0.1' || localAddress === '::1') &&
      url.protocol === 'http:' && localPort === Number(url.port || 80) &&
      (host === 'localhost:' + localPort || (localPort === 80 && host === 'localhost'))) {
    url.hostname = 'localhost'
  }
  const headers = new Headers({ host: url.host })
  for (const [name, value] of Object.entries(req.headers)) {
    if (!value || hopHeaders.has(name) || ['host', 'forwarded', 'x-forwarded-host'].includes(name)) continue
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item)
  }
  const init: RequestInit & { duplex?: 'half' } = { method: req.method, headers }
  if (!isRead(req.method ?? 'GET') && (req.headers['content-length'] || req.headers['transfer-encoding'])) {
    init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>
    init.duplex = 'half'
  }
  return new Request(url.origin + (req.url ?? '/'), init)
}

export function createNodeServer(directory: string, handler: Handler, publicOrigin?: string): Server {
  if (publicOrigin !== undefined) {
    // Reject paths (even ones normalized away by URL), credentials and empty settings at startup.
    const url = /^https?:\/\/[^\s\\/?#@]+\/?$/i.test(publicOrigin) && URL.parse(publicOrigin)
    if (!url) throw new Error('KIEM_ORIGIN must be an HTTP(S) origin, for example https://example.com')
    publicOrigin = url.origin
  }
  const app = createApp(directory, handler)
  return createServer(async (req, res) => {
    try {
      if (!supported(req.method ?? '') || (!handler.acceptsWrites && !isRead(req.method!))) {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method Not Allowed')
        return
      }
      const target = req.url ?? '/'
      // Keep the request target relative to the configured origin or socket.
      const ip = req.socket.localAddress ?? '127.0.0.1'
      const authority = (ip.includes(':') ? '[' + ip + ']' : ip) + ':' + req.socket.localPort
      if (safePath(target.split('?', 1)[0]) === undefined) {
        res.writeHead(400).end('Bad Request')
        return
      }
      const response = await app(nodeRequest(req, 'http://' + authority, publicOrigin))
      await sendResponse(response, res)
    } catch (error) {
      logServerError(error, req.method ?? 'GET')
      if (res.headersSent) res.destroy()
      else res.writeHead(500).end('Internal Server Error')
    }
  })
}

export async function serve(
  directory: string,
  handler: Handler,
  port: number,
  host = '127.0.0.1',
  publicOrigin?: string,
): Promise<Server> {
  const server = createNodeServer(directory, handler, publicOrigin)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}
