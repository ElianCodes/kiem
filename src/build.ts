import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { html as htmlSpec, parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { build, createServer, type InlineConfig } from './vite.js'
import { contextualize, issue, type Diagnostic } from './diagnostic.js'
import { checkFormButtons } from './lint.js'
import { fixLoaderStack } from './reporter.js'
import { traceLinks, type LocalLink } from './links.js'
import { emptyMotion, type MotionReport, type MotionTrace } from './motion.js'
import type { SeoAudit } from './seo.js'
import { discover, files, serverRoutes, type Route } from './project.js'
import { assetRedirects, pageURL, planRedirects, redirectHandler, type RedirectPlan } from './redirects.js'
import { match, needsClient, renderPage } from './route.js'
import { clientFeatures, type ClientFeature } from './client.js'
import { possibleFeatures } from './template.js'
import { readConfig, readSite } from './scaffold.js'
import { createApp, serve, type Handler } from './http.js'

type Resource = { source: string; bytes: number | null }

// Shared by the build manifest and CLI, including failed budget checks.
export const jsMeasurement = {
  scope: 'direct', unit: 'bytes', compression: 'none', followsImports: false, executesScripts: false,
} as const

export interface Report {
  errorStatus?: 404 | 500
  path: string
  mode: 'static' | 'request'
  file: string
  loader?: string
  methods?: string[]
  components: string[]
  clientSources: string[]
  clientPaths?: string[][]
  clientFeatures?: ClientFeature[]
  scripts: Resource[]
  dataBlocks?: Array<{ type: 'application/json' | 'application/ld+json'; bytes: number }>
  motion?: MotionReport
  stylesheets: Resource[]
  jsBytes: number
  unmeasuredScripts: boolean
  links?: LocalLink[]
}

type Assets = Map<string, Buffer>
const tailwindPath = '/_kiem/tailwind.css'
const here = (file: string) => fileURLToPath(new URL(file, import.meta.url))
const viteOptions = (root: string): InlineConfig => ({
  root,
  mode: 'production',
  publicDir: false,
  configFile: false,
  envDir: false,
  logLevel: 'silent',
})

// Let Rolldown and Oxc remove disabled branches, their helpers and selectors.
export async function bundleClient(root: string, features: Set<ClientFeature> = new Set(clientFeatures)) {
  const result = await build({
    ...viteOptions(root),
    define: Object.fromEntries(clientFeatures.map(name => ['import.meta.kiem_' + name, String(features.has(name))])),
    build: {
      write: false,
      minify: 'oxc',
      modulePreload: false,
      target: 'es2022',
      rolldownOptions: { input: here('client.js') },
    },
  }).catch(error => {
    throw contextualize(error, 'CLIENT_BUILD', 'build', {
      hint: 'Check the Kiem installation and Vite build output. Run kiem doctor to inspect installed versions.',
    })
  })
  const output = Array.isArray(result) ? result[0] : result
  if (!('output' in output)) throw new Error('Expected a Vite build')
  const entry = output.output.find((c) => c.type === 'chunk' && c.isEntry)
  if (!entry || entry.type !== 'chunk' || output.output.length !== 1)
    throw new Error('Expected a single Kiem client chunk')
  const hash = createHash('sha256').update(entry.code).digest('hex').slice(0, 12)
  return { path: `/_kiem/client-${hash}.js`, bytes: Buffer.from(entry.code) }
}

// Include only request loaders in the Node artifact. Build-time data never crosses the boundary.
async function bundleServer(root: string, routes: Route[], files: string[], errorPage?: string, redirects?: RedirectPlan) {
  const entry = 'virtual:kiem-server'
  const { imports, entries } = serverRoutes(root, routes)
  const source = redirects && !routes.length ? `
    import { redirectHandler } from ${JSON.stringify(here('redirects.js'))}
    export { createApp, serve } from ${JSON.stringify(here('http.js'))}
    export const handler = redirectHandler(${JSON.stringify(redirects)})
  ` : `
    import { requestHandler } from ${JSON.stringify(here('route.js'))}
    export { createApp, serve } from ${JSON.stringify(here('http.js'))}
    ${imports}
    ${redirects ? `import { withRedirects } from ${JSON.stringify(here('redirects.js'))}` : ''}
    const dispatch = requestHandler(
      [${entries}], ${JSON.stringify(files)}, ${JSON.stringify(errorPage)}
    )
    export const handler = ${redirects ? `withRedirects(${JSON.stringify(redirects)}, dispatch)` : 'dispatch'}
  `
  const result = await build({
    ...viteOptions(root),
    ssr: { noExternal: true },
    plugins: [
      {
        name: 'kiem:server',
        resolveId(id) {
          if (id === entry) return '\0' + entry
        },
        load(id) {
          if (id === '\0' + entry) return source
        },
      },
    ],
    build: {
      ssr: true,
      write: false,
      target: 'node22',
      minify: false,
      rolldownOptions: {
        input: entry,
        output: { format: 'es', entryFileNames: 'entry.mjs', chunkFileNames: '[name]-[hash].mjs' },
      },
    },
  }).catch(error => {
    throw contextualize(error, 'SERVER_BUILD', 'build', {
      hint: 'Check request loader imports and confirm their dependencies are installed.',
    })
  })
  const out = Array.isArray(result) ? result[0] : result
  if (!('output' in out)) throw new Error('Cannot build the server entry')
  const server: Assets = new Map()
  for (const chunk of out.output) {
    server.set('server/' + chunk.fileName, Buffer.from(chunk.type === 'chunk' ? chunk.code : chunk.source))
  }
  server.set(
    'server.mjs',
    Buffer.from(`import { handler, serve } from './server/entry.mjs'
import { fileURLToPath } from 'node:url'
const directory = fileURLToPath(new URL('./client/', import.meta.url))
const host = process.env.HOST || '127.0.0.1'
const timeout = Number(process.env.KIEM_SHUTDOWN_TIMEOUT_MS ?? 10000)
if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647)
  throw new Error('KIEM_SHUTDOWN_TIMEOUT_MS must be an integer from 1 to 2147483647')
const origin = process.env.KIEM_ORIGIN ?? ${JSON.stringify(readSite(root))}
const app = await serve(directory, handler, Number(process.env.PORT ?? 3000), host, origin)
function shutdown() {
  if (!app.listening) return
  app.close(() => process.exit(0))
  // close() reaps idle sockets once. Active requests can become idle afterwards.
  setInterval(() => app.closeIdleConnections(), Math.min(50, Math.ceil(timeout / 10))).unref()
  setTimeout(() => {
    console.error('Kiem shutdown timed out after ' + timeout + ' ms')
    process.exit(1)
  }, timeout).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
console.log('Kiem running at http://' + host + ':' + app.address().port)
`),
  )
  return server
}

// Only skip known inline data blocks in rendered HTML. A request loader
// could still change the script type, so request templates stay unmeasured.
function jsonDataType(el: DOM.Element) {
  if (el.tagName !== 'script' || el.namespaceURI !== htmlSpec.NS.HTML) return
  const type = el.attrs.find(attr => attr.name === 'type')?.value.split(';', 1)[0].trim().toLowerCase()
  if (type === 'application/json' || type === 'application/ld+json') return type
}

// Only account for direct references in the emitted HTML. Never fetch remote assets.
function resources(html: string, documentPath: string, assets: Assets, doc: DOM.Document) {
  const scripts: Resource[] = []
  const dataBlocks: NonNullable<Report['dataBlocks']> = []
  const stylesheets: Resource[] = []
  const seen = new Set<string>()
  const origin = 'https://kiem.invalid'
  const documentUrl = origin + documentPath
  let base: URL | undefined
  function linked(kind: 'script' | 'style', href: string) {
    const list = kind === 'script' ? scripts : stylesheets
    const url = URL.parse(href, base ?? documentUrl)
    if (!url) {
      list.push({ source: 'Invalid URL', bytes: null })
      return
    }
    url.hash = ''
    const key = kind + url.href
    if (seen.has(key)) return
    seen.add(key)
    // Keep credentials, query strings and data URLs out of reports.
    if (url.origin !== origin) {
      const source = /^https?:$/.test(url.protocol) ? url.origin + url.pathname : url.protocol
      list.push({ source, bytes: null })
      return
    }
    let file: Buffer | undefined
    try {
      file = assets.get(decodeURIComponent(url.pathname))
    } catch {
      // Broken percent encoding cannot name a local asset.
    }
    list.push({ source: url.pathname, bytes: file?.byteLength ?? null })
  }
  function visit(parent: DOM.ParentNode) {
    for (const el of parent.childNodes) {
      if (!('tagName' in el)) continue
      for (const attr of el.attrs) {
        if (/^on[a-z]+$/i.test(attr.name))
          scripts.push({ source: attr.name, bytes: Buffer.byteLength(attr.value) || 1 })
        if (/^\s*javascript:/i.test(attr.value)) scripts.push({ source: 'javascript:', bytes: null })
      }
      if (el.tagName === 'base' && !base) {
        const href = el.attrs.find((attr) => attr.name === 'href')
        if (href) base = URL.parse(href.value, documentUrl) ?? new URL(documentUrl)
      } else if (el.tagName === 'link') {
        const rel = el.attrs.find((attr) => attr.name === 'rel')?.value
        const href = el.attrs.find((attr) => attr.name === 'href')
        if (href && rel?.toLowerCase().split(/\s+/).includes('stylesheet')) linked('style', href.value)
      } else if (el.tagName === 'script' || el.tagName === 'style') {
        const src = el.attrs.find((attr) => attr.name === 'src')
        if (el.tagName === 'script' && src) linked('script', src.value)
        else {
          let bytes = 0
          for (const text of el.childNodes) {
            if (text.nodeName !== '#text' || !('value' in text)) continue
            const loc = text.sourceCodeLocation
            bytes += Buffer.byteLength(loc ? html.slice(loc.startOffset, loc.endOffset) : text.value)
          }
          const type = jsonDataType(el)
          if (type) dataBlocks.push({ type, bytes })
          else {
            const list = el.tagName === 'script' ? scripts : stylesheets
            list.push({ source: 'inline <' + el.tagName + '>', bytes })
          }
        }
      }
      visit(el)
    }
  }
  visit(doc)
  return {
    scripts,
    ...(dataBlocks.length && { dataBlocks }),
    stylesheets,
    jsBytes: scripts.reduce((sum, script) => sum + (script.bytes ?? 0), 0),
    unmeasuredScripts: scripts.some((script) => script.bytes === null),
  }
}

interface AnalysisOptions { links?: boolean; seo?: SeoAudit; warnings?: Map<string, Diagnostic[]> }

async function prepare(root: string, { links, seo, warnings }: AnalysisOptions = {}) {
  const pub = join(root, 'public')
  if (lstatSync(pub, { throwIfNoEntry: false })?.isSymbolicLink())
    throw issue('PUBLIC_SYMLINK', 'build', 'public cannot be a symlink', { hint: 'Use a regular public directory inside your project.' })
  const publicFiles = [...files(pub, '', true)]
  const vite = await createServer({
    ...viteOptions(root),
    // Vite reads its publicDir while preparing loaders. Deno rejects the empty
    // path produced by false. Only Kiem copies assets into the final build.
    publicDir: 'public',
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', middlewareMode: true, watch: null, hmr: false, ws: false },
  })
  try {
    const routes = await discover(root, (file) => vite.ssrLoadModule(file))
    const assets: Assets = new Map()
    for (const file of publicFiles) {
      if (file.startsWith('_kiem/')) throw issue('RESERVED_ASSET_PATH', 'build', 'public/_kiem is reserved for Kiem', { file: 'public/' + file, hint: 'Move the asset outside public/_kiem/ and update its URL.' })
      assets.set('/' + file, readFileSync(join(pub, file)))
    }
    const config = readConfig(root)
    const site = readSite(root)
    const redirects = planRedirects(config, routes, publicFiles, site)
    if (redirects?.executor === 'cloudflare-assets' && redirects.rules.length)
      assets.set('/_redirects', Buffer.from(assetRedirects(redirects)))
    if (config.tailwind) {
      const { tailwind } = await import('./tailwind.js')
      try {
        assets.set(tailwindPath, Buffer.from(await tailwind(root)))
      } catch (error) {
        throw contextualize(error, 'TAILWIND_FAILED', 'build', {
          file: 'src/styles/tailwind.css', hint: 'Check the stylesheet and its imports, then run kiem check again.',
        })
      }
    }
    // Cache per build. Paths with the same capabilities share one immutable
    // asset, independent of template identity or the order of the bindings.
    const clients = new Map<string, string>()
    async function clientFor(features: Set<ClientFeature>) {
      const key = [...features].sort().join(',')
      const cached = clients.get(key)
      if (cached) return cached
      const { path, bytes } = await bundleClient(root, features)
      assets.set(path, bytes)
      clients.set(key, path)
      return path
    }
    function emitMotion(trace?: MotionTrace) {
      const sheet = trace?.finish()
      if (sheet) assets.set(sheet.report.source, Buffer.from(sheet.css))
      return sheet?.report ?? (config.experimental?.motion ? emptyMotion() : undefined)
    }
    const reports: Report[] = []
    const requests: Route[] = []
    for (const route of routes) {
      if (route.mode === 'request' || route.methods) requests.push(route)
      if (!('template' in route)) {
        reports.push({
          path: route.pattern, mode: 'request', file: route.loader, loader: route.loader, methods: route.methods,
          components: [], clientSources: [], scripts: [], stylesheets: [], jsBytes: 0, unmeasuredScripts: false,
        })
        continue
      }
      for (const path of route.paths) {
        const meta = {
          path,
          mode: route.mode,
          file: route.template.file,
          loader: route.loader,
          ...(route.methods && { methods: route.methods }),
          components: Object.keys(route.components),
          clientSources: route.clientSources,
        }
        const motionTrace = route.motionPlan?.(route.mode)
        if (route.mode === 'request') {
          const motion = emitMotion(motionTrace)
          route.motionHref = motion?.source
          // No fake request at build time. Report the possible client code for this template.
          const features = possibleFeatures([route.template, ...Object.values(route.components)])
          const script = needsClient(features) ? await clientFor(features) : undefined
          route.clientScript = script
          const custom = [route.template, ...Object.values(route.components)].some((t) =>
            /<script\b|\son[a-z]+\s*=|javascript:/i.test(readFileSync(join(root, t.file), 'utf8')),
          )
          const jsBytes = script ? assets.get(script)!.byteLength : 0
          const sheet = assets.get(tailwindPath)
          reports.push({
            ...meta,
            ...(script && { clientFeatures: [...features].sort() }),
            scripts: script ? [{ source: script, bytes: jsBytes }] : [],
            ...(motion && { motion }),
            stylesheets: [
              ...(sheet ? [{ source: tailwindPath, bytes: sheet.byteLength }] : []),
              ...(motion?.source ? [{ source: motion.source, bytes: motion.bytes }] : []),
            ],
            jsBytes,
            unmeasuredScripts: custom,
          })
          continue
        }
        const trace = new Map<string, string[]>()
        let selected: ClientFeature[] | undefined
        const html = await renderPage(motionTrace ? { ...route, motionTrace } : route, route.mod, match(route.pattern, path)!, features => {
          selected = [...features].sort()
          return clientFor(features)
        }, undefined, trace)
        if (typeof html !== 'string') throw new Error(`${route.loader}: static pages must render HTML`)
        // A numeric slug produced by paths() is still an ordinary page.
        const errorStatus = route.pattern === '/404' ? 404 : route.pattern === '/500' ? 500 : undefined
        const target = errorStatus ? path + '.html' : path === '/' ? '/index.html' : path + '/index.html'
        if (assets.has(target)) throw issue('ASSET_CONFLICT', 'build', `Public file conflicts with route: ${target}`, {
          route: path, file: meta.file, related: [{ file: 'public' + target, message: 'Conflicting file' }],
          hint: 'Rename either the page or the public file so they have different output paths.',
        })
        assets.set(target, Buffer.from(html))
        // Locations let checks point into the generated HTML and preserve
        // original byte counts when the parser normalizes CRLF to LF.
        const checkButtons = warnings && selected?.some(f => f === 'step' || f === 'toggle' || f === 'assign')
        const doc = parse(html, { sourceCodeLocationInfo: !!seo || !!checkButtons || html.includes('\r\n') })
        if (checkButtons) warnings.set(path, checkFormButtons(doc, meta.file, path))
        const motion = emitMotion(motionTrace)
        if (!errorStatus) seo?.add(meta, doc)
        // A trusted Markdown fragment can supply all bindings from its loader.
        if (selected && !trace.size && route.loader) trace.set(route.loader, [meta.file, route.loader])
        reports.push({
          ...meta,
          ...(motion && { motion }),
          ...(errorStatus && { errorStatus }),
          ...(selected && { clientFeatures: selected }),
          clientSources: selected ? [...trace.keys()] : [],
          clientPaths: selected ? [...trace.values()] : [],
          ...resources(html, errorStatus ? target : pageURL(path, config.trailingSlash), assets, doc),
        })
      }
    }
    if (site) {
      // Only include concrete, successful static routes. Preserve explicit public files.
      const urls = reports.filter((r) => r.mode === 'static' && !r.errorStatus).map(({ path }) => {
        const url = new URL(pageURL(path, config.trailingSlash), site)
        return '  <url><loc>' + url.href + '</loc></url>'
      })
      if (!assets.has('/sitemap.xml') && urls.length)
        assets.set('/sitemap.xml', Buffer.from([
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          ...urls.sort(), '</urlset>', '',
        ].join('\n')))
      if (!assets.has('/robots.txt') && assets.has('/sitemap.xml'))
        assets.set('/robots.txt', Buffer.from(`User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`))
    }
    if (links) traceLinks(reports, assets, site, config)
    return { reports, assets, requests, config, redirects }
  } catch (error) {
    fixLoaderStack(error, vite)
    throw error
  } finally {
    await vite.close()
  }
}

export async function analyzeProject(root: string, options: AnalysisOptions = {}) {
  const { reports, redirects } = await prepare(root, options)
  return { reports, redirectExecutor: redirects?.executor }
}

export async function analyze(root: string, options: AnalysisOptions = {}): Promise<Report[]> {
  return (await analyzeProject(root, options)).reports
}

export async function buildSite(root: string): Promise<Report[]> {
  const { reports, assets, requests, config, redirects } = await prepare(root)
  const output = join(root, 'dist')
  const marker = 'kiem-manifest.json'
  const existing = lstatSync(output, { throwIfNoEntry: false })
  if (
    existing &&
    (!existing.isDirectory() || (!existsSync(join(output, marker)) && (await readdir(output)).length))
  )
    throw issue('DIST_NOT_OWNED', 'build', 'Refusing to overwrite an unrelated dist directory', {
      file: 'dist', hint: 'Check --root. Move any files you need to keep out of dist before rebuilding.',
    })
  const paths = reports.filter((r) => r.mode === 'static').map((r) => r.path)
  // Only the rendered document travels with the server, never its loader.
  const errorPage = reports.some(r => r.errorStatus === 500) && requests.some(r => r.mode === 'request' && 'template' in r)
    ? assets.get('/500.html')!.toString()
    : undefined
  const server: Assets =
    (requests.length || redirects) && config.node ? await bundleServer(root, requests, paths, errorPage, redirects) : new Map()
  if (config.cloudflare) {
    const { cloudflare } = await import('./cloudflare.js')
    const notFound = reports.some(r => r.errorStatus === 404)
    for (const [file, bytes] of await cloudflare(root, requests, paths, { notFound, errorPage, slash: config.trailingSlash, redirects })) server.set(file, bytes)
  }
  const temp = await mkdtemp(join(root, '.kiem-build-'))
  const next = join(temp, 'new')
  const old = join(temp, 'old')
  async function emit(name: string, bytes: string | Buffer) {
    if (name.split('/').includes('..') || name.includes('\\')) throw new Error('Invalid output path')
    const file = join(next, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, bytes, { flag: 'wx' })
  }
  try {
    await mkdir(join(next, 'client'), { recursive: true })
    for (const [file, bytes] of assets) await emit('client' + file, bytes)
    for (const [file, bytes] of server) await emit(file, bytes)
    await emit(marker, JSON.stringify({ routes: reports, jsMeasurement, redirects }, null, 2) + '\n')
    if (existing) await rename(output, old)
    try {
      await rename(next, output)
    } catch (error) {
      if (existing) await rename(old, output)
      throw error
    }
    await rm(old, { recursive: true, force: true })
  } finally {
    if (!existsSync(old)) await rm(temp, { recursive: true, force: true })
  }
  return reports
}

export async function preview(root: string, port: number) {
  const dir = join(root, 'dist')
  if (!existsSync(join(dir, 'kiem-manifest.json'))) throw issue('BUILD_MISSING', 'server', 'Run kiem build before preview', {
    file: 'dist/kiem-manifest.json', hint: 'Build this project first or select its directory with --root.',
  })
  const entry = join(dir, 'server/entry.mjs')
  const workerEntry = join(dir, 'worker.mjs')
  let handler: Handler = async () => undefined
  if (existsSync(entry)) handler = (await import(pathToFileURL(entry).href)).handler
  else if (existsSync(workerEntry)) {
    const worker = (await import(pathToFileURL(workerEntry).href)).default
    const assets = createApp(join(dir, 'client'), handler)
    handler = Object.assign((req: Request) => worker.fetch(req, { ASSETS: { fetch: assets } }), { acceptsWrites: true })
  } else {
    const { redirects } = JSON.parse(readFileSync(join(dir, 'kiem-manifest.json'), 'utf8'))
    if (redirects) handler = redirectHandler(redirects)
  }
  const app = await serve(join(dir, 'client'), handler, port)
  const address = app.address()
  console.log(
    `Kiem preview  http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}/`,
  )
}
