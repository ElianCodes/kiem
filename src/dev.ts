import { decodePathname } from './path-segments.js'
import { existsSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { createServer, type ViteDevServer } from './vite.js'
import { documentPlugin } from './document.js'
import { dataSources } from './data.js'
import { readConfig, readSite } from './scaffold.js'
import { planRedirects, redirectHandler } from './redirects.js'
import { sourceRoots } from './content-providers.js'
import { discoverProject, files } from './project.js'
import { isRead, methodNotAllowed, runEndpoint, supported } from './endpoint.js'
import { matchesSocket, nodeRequest, sendResponse, socketOrigin } from './http.js'
import { loopback, serverAddresses } from './local-host.js'
import { match, renderPage } from './route.js'
import { devError } from './dev-error.js'
import { tailwind, tailwindPath } from './tailwind.js'
import { fixLoaderStack } from './reporter.js'

const clientPath = '/_kiem/client.js'
const apiModule = /[/\\]src[/\\]pages[/\\]api[/\\].*\.[cm]?[jt]s$/i

export async function createDevServer(
  root: string,
  port: number,
  middlewareMode = false,
  providers?: import('./publication.js').Provider[],
  host = loopback,
): Promise<ViteDevServer> {
  const client = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
  const motionSheets = new Map<string, string>()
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
      watch: { ignored: ['**/.kiem-build-*/**', '**/dist/**', '**/.kiem/**'] },
      ...(middlewareMode ? { watch: null, hmr: false, ws: false } : {}),
    },
    plugins: [
      documentPlugin(root),
      {
        name: 'kiem:pages',
        hotUpdate({ file }) {
          if (this.environment.name !== 'client' || /[/\\](?:\.kiem-build-[^/\\]+|dist|\.kiem)[/\\]/.test(file)) return
          if (apiModule.test(file) || /\.(kiem|md|json|ya?ml|html|css|page\.[cm]?[jt]s)$|[/\\]kiem\.config\.json$/.test(file)) {
            this.environment.hot.send({ type: 'full-reload', path: '*' })
            return []
          }
        },
        configureServer(vite) {
          // ssrLoadModule logs an unfiltered copy of every evaluation error before
          // rethrowing it. Only report that failure through Kiem's dev diagnostics.
          const logger = vite.environments.ssr.logger
          const emit = logger.error.bind(logger)
          logger.error = (message, options) => {
            if (options?.error && message.includes('Error when evaluating SSR module')) return
            emit(message, options)
          }
          vite.middlewares.use(async (req, res, next) => {
            // Our middleware runs before Vite's host checks. Use the actual
            // interface and port even when listening on 0.0.0.0 or port 0.
            const origin = socketOrigin(req, port)
            if ((!middlewareMode || req.headers.host) && !matchesSocket(req, origin)) {
              res.writeHead(403).end('Forbidden')
              return
            }
            if (req.headers.accept === 'text/x-vite-ping') return next()
            const target = req.url ?? '/'
            const decoded = decodePathname(target.split('?', 1)[0])
            if (decoded === undefined) {
              res.writeHead(400).end('Bad Request')
              return
            }
            const path = decoded.replace(/\/$/, '') || '/'
            const report = (error: unknown) => {
              if (res.headersSent) return res.destroy()
              fixLoaderStack(error, vite)
              const response = devError(error, root, path, req.headers.accept, (message) => vite.config.logger.error(message))
              return sendResponse(response, res, req.method === 'HEAD')
            }
            // A loader is server code even during development. Do not serve its source as a JS asset.
            if (apiModule.test(path) || /\.page\.[cm]?[jt]s$/i.test(path) || path === '/kiem.config.json') {
              res.writeHead(404).end('Not Found')
              return
            }
            if (motionSheets.has(path) && (req.method === 'GET' || req.method === 'HEAD')) {
              res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' })
              res.end(req.method === 'HEAD' ? undefined : motionSheets.get(path))
              return
            }
            if (path === tailwindPath && (req.method === 'GET' || req.method === 'HEAD')) {
              try {
                if (!readConfig(root).tailwind) return next()
                const css = await tailwind(root)
                res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' })
                res.end(req.method === 'HEAD' ? undefined : css)
              } catch (error) {
                return report(error)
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
            let discovered: Awaited<ReturnType<typeof discoverProject>> | undefined
            let privateSource = false
            try {
              const config = readConfig(root)
              // Keep whole author directories private, including notes and
              // sidecars. A public URL can share a path with its source file.
              // Serve the selected publication before considering Vite's disk fallback.
              const file = path.startsWith('/@fs/') ? resolve('/', path.slice(5)) : resolve(root, '.' + path)
              if (!file.startsWith(resolve(root, 'public') + sep)) {
                privateSource = !!config.i18n && file.startsWith(resolve(root, 'src/locales') + sep) ||
                  sourceRoots(config).some(p => file.startsWith(resolve(root, p) + sep) && existsSync(file)) ||
                  dataSources(config.data).some(p => file === resolve(root, p)) ||
                  (config.markdown && (/\.md$/i.test(file) && existsSync(file) ||
                    /\.json$/i.test(file) && existsSync(file.slice(0, -5) + '.md')))
              }
              // Avoid loading every page for Vite's modules and unrelated public assets.
              const alias = config.redirects?.some(rule =>
                (decodeURIComponent(rule.from).replace(/\/$/, '') || '/') === path ||
                (config.netlify && decodeURIComponent(rule.to).replace(/\/$/, '') === path))
              const page = (config.i18n || config.trailingSlash) && /^\/[\p{L}\p{N}_/ -]*$/u.test(path)
              const artifact = providers?.some(p => p.artifacts?.some(item => item.path === path)) ||
                (config.docs || config.blog) && /\.(?:md|xml|json|txt)$/i.test(path)
              if (alias || page || artifact) {
                discovered = await discoverProject(root, file => vite.ssrLoadModule(file), undefined, providers)
                const output = discovered.artifacts.get(path)
                if (output && isRead(req.method ?? 'GET')) {
                  res.writeHead(200, { 'Content-Type': output.mediaType + '; charset=utf-8', 'Cache-Control': 'no-store' })
                  res.end(req.method === 'HEAD' ? undefined : output.content)
                  return
                }
                const paths = [...files(resolve(root, 'public'), '', true), ...[...discovered.artifacts.keys()].map(p => p.slice(1))]
                if (discovered.aliases.length) config.redirects = [...config.redirects ?? [], ...discovered.aliases]
                const plan = planRedirects(config, discovered.routes, paths, readSite(root))
                if (plan) {
                  const response = await redirectHandler(plan)(new Request(origin + target, { method: req.method }))
                  if (response) {
                    response.headers.set('Cache-Control', 'no-store')
                    return await sendResponse(response, res, req.method === 'HEAD')
                  }
                }
              }
            } catch (error) {
              return report(error)
            }
            // Only Vite's own modules and public assets may fall through.
            function serveAsset() {
              if (privateSource) return res.writeHead(404).end('Not Found')
              next()
            }
            if (
              path !== '/' &&
              !path
                .slice(1)
                .split('/')
                .every((part) => /^[\p{L}\p{N}_ -]+$/u.test(part))
            )
              return serveAsset()
            const method = req.method ?? 'GET'
            if (!supported(method)) return sendResponse(methodNotAllowed(), res)

            try {
              // Discover on demand so new pages, components and config changes appear without restart.
              const { routes } = discovered ?? await discoverProject(root, (file) => vite.ssrLoadModule(file), undefined, providers)
              const exact = routes.find((r) => r.mode === 'static' && r.paths.includes(path))
              const fallback = routes.find((r) => r.mode === 'static' && r.pattern === '/404')
              const candidates = exact ? [exact] : routes.filter((r) => r.mode === 'request')
              if (isRead(method) && !exact && fallback) candidates.push(fallback)
              for (const route of candidates) {
                const notFound = route === fallback
                const binding = route.bindings?.get(notFound ? '/404' : path)
                const params = binding ? Object.assign(Object.create(null), binding.params) : match(route.pattern, path)
                if (!params) continue
                if (!('template' in route) || !isRead(method)) {
                  const response = await runEndpoint(route, route.mod, params, nodeRequest(req, origin))
                  return await sendResponse(response, res, method === 'HEAD')
                }
                const request = route.mode === 'request' ? nodeRequest(req, origin) : undefined
                const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
                const motionTrace = route.motionPlan?.(route.mode)
                const page = !motionTrace ? route : motionTrace.visit ? { ...route, motionTrace }
                  : { ...route, motionHref: motionTrace.finish()?.report.source }
                const selected = binding ? { ...page, binding, site: readSite(root) } : page
                const html = await renderPage(selected, route.mod, params, clientPath, request, undefined, request ? headers : undefined)
                const sheet = motionTrace?.finish()
                if (sheet) motionSheets.set(sheet.report.source, sheet.css)
                const response = html instanceof Response ? html : new Response(
                  await vite.transformIndexHtml(path, html, target), { status: notFound ? 404 : 200, headers },
                )
                return await sendResponse(response, res, req.method === 'HEAD')
              }
              if (!isRead(method)) return await sendResponse(methodNotAllowed(), res)
              serveAsset()
            } catch (error) {
              return report(error)
            }
          })
        },
      },
    ],
  })
}

export async function dev(root: string, port: number, host = loopback): Promise<void> {
  const addresses = serverAddresses('dev', host)
  const vite = await createDevServer(root, port, false, undefined, host)
  try {
    await vite.listen()
    const address = vite.httpServer?.address()
    if (host === loopback) vite.printUrls()
    else addresses.print(address && typeof address === 'object' ? address.port : port)
  } catch (error) {
    await vite.close()
    throw error
  }
}
