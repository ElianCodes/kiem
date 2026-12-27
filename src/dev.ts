import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { readConfig } from './scaffold.js'
import { discover } from './project.js'
import { match, renderPage } from './route.js'

const clientPath = '/_kiem/client.js'
const host = '127.0.0.1'

export async function createDevServer(
  root: string,
  port: number,
  middlewareMode = false,
): Promise<ViteDevServer> {
  const client = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
  return createServer({
    root,
    appType: 'custom',
    configFile: false,
    envDir: false,
    publicDir: 'public',
    cacheDir: resolve(root, '.kiem/vite'),
    optimizeDeps: { noDiscovery: true },
    server: {
      host,
      port,
      strictPort: true,
      middlewareMode,
      preTransformRequests: false,
      fs: { allow: [resolve(root)] },
      ...(middlewareMode ? { watch: null, hmr: false, ws: false } : {}),
    },
    plugins: [
      {
        name: 'kiem:pages',
        hotUpdate({ file }) {
          if (this.environment.name !== 'client') return
          if (/\.(kiem|md|html|css|page\.[cm]?[jt]s)$|[/\\]kiem\.config\.json$/.test(file)) {
            this.environment.hot.send({ type: 'full-reload', path: '*' })
            return []
          }
        },
        configureServer(vite) {
          vite.middlewares.use(async (req, res, next) => {
            if (req.headers.accept === 'text/x-vite-ping') return next()
            const target = req.url ?? '/'
            const origin = 'http://' + host + ':' + (req.socket?.localPort ?? port)
            let path: string
            try {
              path = decodeURIComponent(new URL(origin + target).pathname).replace(/\/$/, '') || '/'
            } catch {
              res.writeHead(400).end('Bad Request')
              return
            }
            // A loader is server code even during development. Do not serve its source as a JS asset.
            if (/\.page\.[cm]?[jt]s$/i.test(path) || path === '/kiem.config.json') {
              res.writeHead(404).end('Not Found')
              return
            }
            if (path === '/_kiem/tailwind.css' && (req.method === 'GET' || req.method === 'HEAD')) {
              try {
                if (!readConfig(root).tailwind) return next()
                const { tailwind } = await import('./tailwind.js')
                const css = await tailwind(root)
                res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' })
                res.end(req.method === 'HEAD' ? undefined : css)
              } catch (error) {
                next(error)
              }
              return
            }
            if (path === clientPath && (req.method === 'GET' || req.method === 'HEAD')) {
              res.writeHead(200, {
                'Content-Type': 'text/javascript; charset=utf-8',
                'Cache-Control': 'no-cache',
              })
              res.end(req.method === 'HEAD' ? undefined : client)
              return
            }
            // Leave Vite's own modules and public assets to its standard middleware.
            if (
              path !== '/' &&
              !path
                .slice(1)
                .split('/')
                .every((part) => /^[\p{L}\p{N}_-]+$/u.test(part))
            )
              return next()
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method Not Allowed')
              return
            }

            try {
              // Discover on demand so new pages, components and config changes appear without restart.
              const routes = await discover(root, (file) => vite.ssrLoadModule(file))
              for (const route of routes) {
                if (route.mode === 'static' && !route.paths.includes(path)) continue
                const params = match(route.pattern, path)
                if (!params) continue
                let request: Request | undefined
                if (route.mode === 'request') {
                  const headers = new Headers()
                  for (const [name, value] of Object.entries(req.headers)) {
                    if (!value || ['host', 'forwarded', 'x-forwarded-host'].includes(name)) continue
                    for (const part of Array.isArray(value) ? value : [value]) headers.append(name, part)
                  }
                  headers.set('host', new URL(origin).host)
                  request = new Request(origin + target, { method: req.method, headers })
                }
                const html = await renderPage(route, route.mod, params, clientPath, request)
                const body = await vite.transformIndexHtml(path, html, target)
                res.writeHead(200, {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'no-store',
                })
                res.end(req.method === 'HEAD' ? undefined : body)
                return
              }
              next()
            } catch (error) {
              next(error)
            }
          })
        },
      },
    ],
  })
}

export async function dev(root: string, port: number): Promise<void> {
  const vite = await createDevServer(root, port)
  try {
    await vite.listen()
    vite.printUrls()
  } catch (error) {
    await vite.close()
    throw error
  }
}
