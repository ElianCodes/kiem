/// <reference lib="dom.asynciterable" />
import { openAsBlob } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { extname, isAbsolute, join, relative } from 'node:path'
import { pipeline } from 'node:stream/promises'

export type Handler = (req: Request) => Promise<Response | undefined>

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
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
      if (isAbsolute(part) || part.split(/[\\/]/).some((s) => s.startsWith('.') && s !== '.well-known')) {
        return missing()
      }
      const info = await stat(file)
      if (info.isFile()) {
        const headers = {
          'Content-Type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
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
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
      }
      const pathname = safePath(new URL(request.url).pathname)
      const response =
        pathname === undefined
          ? missing()
          : ((await handler(request)) ?? (await staticFile(directory, pathname)))
      if (request.method === 'GET') return response
      await response.body?.cancel()
      return new Response(null, response)
    } catch {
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

export function createNodeServer(directory: string, handler: Handler): Server {
  const app = createApp(directory, handler)
  return createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method Not Allowed')
        return
      }
      const target = req.url ?? '/'
      // Build the origin from the socket. Never let Host or a network-path reference select it.
      const ip = req.socket.localAddress ?? '127.0.0.1'
      const authority = (ip.includes(':') ? '[' + ip + ']' : ip) + ':' + req.socket.localPort
      if (safePath(target.split('?', 1)[0]) === undefined) {
        res.writeHead(400).end('Bad Request')
        return
      }
      const headers = new Headers({ host: authority })
      for (const [name, value] of Object.entries(req.headers)) {
        if (!value || hopHeaders.has(name) || ['host', 'forwarded', 'x-forwarded-host'].includes(name))
          continue
        for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item)
      }
      const response = await app(new Request('http://' + authority + target, { method: req.method, headers }))
      const outgoing: Record<string, string | string[]> = Object.create(null)
      for (const [name, value] of response.headers) {
        if (!hopHeaders.has(name))
          outgoing[name] = name === 'set-cookie' ? response.headers.getSetCookie() : value
      }
      res.writeHead(response.status, outgoing)
      if (response.body) await pipeline(response.body, res)
      else res.end()
    } catch {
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
): Promise<Server> {
  const server = createNodeServer(directory, handler)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}
