import { inspectPublication, type PublicationReport } from './content-inspection.js'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { html as htmlSpec, parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { build, createServer, type InlineConfig } from './vite.js'
import { contextualize, issue, type Diagnostic } from './diagnostic.js'
import { checkFormControls } from './lint.js'
import { fixLoaderStack } from './reporter.js'
import { tailwindAsset } from './tailwind.js'
import { traceLinks, type LocalLink } from './links.js'
import { emptyMotion, type MotionReport, type MotionTrace } from './motion.js'
import { includeInSitemap, type SeoAudit } from './seo.js'
import { discoverProject, files, type Route } from './project.js'
import { planOutput } from './output-plan.js'
import { emitAdapters } from './emit-adapters.js'
import { assetRedirects, pageURL, planRedirects, redirectHandler } from './redirects.js'
import { documentPlugin } from './document.js'
import { fileDirectoryConflicts } from './content-providers.js'
import { decodePathname } from './path-segments.js'
import type { Provider } from './publication.js'
import { needsClient, renderPage } from './route.js'
import { clientFeatures, type ClientFeature } from './client.js'
import { requestGenerator, type GeneratorReport } from './generator.js'
import { possibleFeatures } from './template.js'
import { readConfig, readSite } from './scaffold.js'
import { createApp, serve, type Handler } from './http.js'
import { loopback, serverAddresses } from './local-host.js'

type Resource = { source: string; bytes: number | null }

// Shared by the build manifest and CLI, including failed budget checks.
export const jsMeasurement = {
  scope: 'direct', unit: 'bytes', compression: 'none', followsImports: false, executesScripts: false,
} as const

export interface Report {
  publication?: PublicationReport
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
  generator?: GeneratorReport
  stylesheets: Resource[]
  jsBytes: number
  unmeasuredScripts: boolean
  links?: LocalLink[]
}

type Assets = Map<string, Buffer>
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
    const path = decodePathname(url.pathname)
    const file = path === undefined ? undefined : assets.get(path)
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

// Keep pending and completed bundles local to one build. Concurrent pages
// must share the work, while asset insertion happens in discovery order.
export function clientBundles(bundle: (features: Set<ClientFeature>) => ReturnType<typeof bundleClient>) {
  const clients = new Map<string, ReturnType<typeof bundleClient>>()
  return (features: Set<ClientFeature>) => {
    const key = [...features].sort().join(',')
    let work = clients.get(key)
    if (!work) {
      work = bundle(features)
      clients.set(key, work)
    }
    return work
  }
}

interface AnalysisOptions { inspect?: boolean; providers?: Provider[]; links?: boolean; seo?: SeoAudit; warnings?: Map<string, Diagnostic[]> }

async function prepare(root: string, { links, seo, warnings, providers, inspect }: AnalysisOptions = {}) {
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
    plugins: [documentPlugin(root)],
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', middlewareMode: true, watch: null, hmr: false, ws: false },
  })
  try {
    const { routes, artifacts, aliases } = await discoverProject(root, (file) => vite.ssrLoadModule(file), undefined, providers)
    const assets: Assets = new Map()
    for (const file of publicFiles) {
      if (file.startsWith('_kiem/')) throw issue('RESERVED_ASSET_PATH', 'build', 'public/_kiem is reserved for Kiem', { file: 'public/' + file, hint: 'Move the asset outside public/_kiem/ and update its URL.' })
      assets.set('/' + file, readFileSync(join(pub, file)))
    }
    const config = readConfig(root)
    for (const [path, artifact] of artifacts) {
      assets.set(path, Buffer.from(artifact.content))
      publicFiles.push(path.slice(1))
    }
    const site = readSite(root)
    if (aliases.length) config.redirects = [...config.redirects ?? [], ...aliases]
    const redirects = planRedirects(config, routes, publicFiles, site)
    if (redirects?.executor === 'cloudflare-assets' && redirects.rules.length)
      assets.set('/_redirects', Buffer.from(assetRedirects(redirects)))
    const tailwind = config.tailwind ? await tailwindAsset(root) : undefined
    if (tailwind) assets.set(tailwind.source, tailwind.bytes)
    const clientFor = clientBundles(features => bundleClient(root, features))
    function emitMotion(trace?: MotionTrace) {
      const sheet = trace?.finish()
      if (sheet) assets.set(sheet.report.source, Buffer.from(sheet.css))
      return sheet?.report ?? (config.experimental?.motion ? emptyMotion() : undefined)
    }
    const documents = new Map<string, import('./document.js').MarkdownDocument>()
    const urls: string[] = []
    const reports: Report[] = []
    const requests: Route[] = []
    type PageRoute = Extract<Route, { template: unknown }>
    function pageMeta(route: PageRoute, path: string) {
      return {
        path,
        mode: route.mode,
        file: route.template.file,
        loader: route.loader,
        ...(route.methods && { methods: route.methods }),
        components: Object.keys(route.components),
        clientSources: route.clientSources,
      }
    }
    async function renderStatic(route: PageRoute, path: string) {
      const motionTrace = route.motionPlan?.(route.mode)
      const trace = new Map<string, string[]>()
      let client: Awaited<ReturnType<typeof bundleClient>> | undefined
      let selected: ClientFeature[] | undefined
      const binding = route.bindings!.get(path)!
      const params = Object.assign(Object.create(null), binding.params)
      let generator: GeneratorReport | undefined
      const traceGenerator = (info: GeneratorReport) => { generator = info }
      const html = await renderPage({ ...route, motionTrace, binding, site, traceGenerator }, route.mod, params, async features => {
        selected = [...features].sort()
        client = await clientFor(features)
        return client.path
      }, undefined, trace)
      if (typeof html !== 'string') throw new Error(`${route.loader}: static pages must render HTML`)
      return { route, path, motionTrace, trace, client, selected, binding, generator, html }
    }
    function publish(result: Awaited<ReturnType<typeof renderStatic>>) {
      const { route, path, motionTrace, trace, client, selected, binding, generator, html } = result
      const meta = pageMeta(route, path)
      if (client) assets.set(client.path, client.bytes)
      if (links && binding.document) documents.set(path, binding.document)
      // A numeric slug produced by paths() is still an ordinary page.
      const errorStatus = route.pattern === '/404' ? 404 : route.pattern === '/500' ? 500 : undefined
      const target = binding.output
      if (assets.has(target)) throw issue('ASSET_CONFLICT', 'build', `Public file conflicts with route: ${target}`, {
        route: path, file: meta.file, related: [{ file: 'public' + target, message: 'Conflicting file' }],
        hint: 'Rename either the page or the public file so they have different output paths.',
      })
      assets.set(target, Buffer.from(html))
      // Locations let checks point into the generated HTML and preserve
      // original byte counts when the parser normalizes CRLF to LF.
      const checkControls = warnings && selected?.some(f => f === 'step' || f === 'toggle' || f === 'assign' || f === 'modelSelect')
      const doc = parse(html, { sourceCodeLocationInfo: !!seo || !!checkControls || html.includes('\r\n') })
      if (checkControls) warnings.set(path, checkFormControls(doc, meta.file, path))
      const motion = emitMotion(motionTrace)
      if (!errorStatus) {
        seo?.add(meta, doc)
        if (site) {
          const url = new URL(pageURL(path, config.trailingSlash, redirects), site)
          if (includeInSitemap(doc, url.href)) urls.push('  <url><loc>' + url.href + '</loc></url>')
        }
      }
      // A trusted Markdown fragment can supply all bindings from its loader.
      if (selected && !trace.size && route.loader) trace.set(route.loader, [meta.file, route.loader])
      reports.push({
        ...meta, generator,
        ...(motion && { motion }),
        ...(errorStatus && { errorStatus }),
        ...(selected && { clientFeatures: selected }),
        clientSources: selected ? [...trace.keys()] : [],
        clientPaths: selected ? [...trace.values()] : [],
        ...resources(html, errorStatus ? target : pageURL(path, config.trailingSlash, redirects), assets, doc),
      })
    }

    // Bound both active renders and completed HTML waiting for publication.
    // Drain every started loader before closing Vite, including on failure.
    const limit = config.renderConcurrency ?? 1
    const batch: { route: PageRoute; path: string }[] = []
    async function flush() {
      const results = await Promise.allSettled(batch.map(({ route, path }) => renderStatic(route, path)))
      batch.length = 0
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason
        publish(result.value)
      }
    }
    for (const route of routes) {
      if (route.mode === 'request' && batch.length) await flush()
      if (route.mode === 'request' || route.methods) requests.push(route)
      if (!('template' in route)) {
        reports.push({
          path: route.pattern, mode: 'request', file: route.loader, loader: route.loader, methods: route.methods,
          components: [], clientSources: [], scripts: [], stylesheets: [], jsBytes: 0, unmeasuredScripts: false,
        })
        continue
      }
      route.tailwindHref = tailwind?.source
      for (const path of route.paths) {
        if (route.mode === 'static') {
          if (limit === 1) publish(await renderStatic(route, path))
          else {
            batch.push({ route, path })
            if (batch.length === limit) await flush()
          }
          continue
        }
        const meta = pageMeta(route, path)
        const motionTrace = route.motionPlan?.(route.mode)
        const motion = emitMotion(motionTrace)
        route.motionHref = motion?.source
        // No fake request at build time. Report the possible client code for this template.
        const features = possibleFeatures([route.template, ...Object.values(route.components)])
        const client = needsClient(features) ? await clientFor(features) : undefined
        if (client) assets.set(client.path, client.bytes)
        const script = client?.path
        route.clientScript = script
        const custom = [route.template, ...Object.values(route.components)].some((t) =>
          /<script\b|\son[a-z]+\s*=|javascript:/i.test(readFileSync(join(root, t.file), 'utf8')),
        )
        const jsBytes = client?.bytes.byteLength ?? 0
        reports.push({
          ...meta, generator: requestGenerator(route),
          ...(script && { clientFeatures: [...features].sort() }),
          scripts: script ? [{ source: script, bytes: jsBytes }] : [],
          ...(motion && { motion }),
          stylesheets: [
            ...(tailwind ? [{ source: tailwind.source, bytes: tailwind.bytes.byteLength }] : []),
            ...(motion?.source ? [{ source: motion.source, bytes: motion.bytes }] : []),
          ],
          jsBytes,
          unmeasuredScripts: custom,
        })
      }
    }
    if (batch.length) await flush()
    if (site) {
      // Only include concrete, successful static routes. Preserve explicit public files.
      if (!assets.has('/sitemap.xml') && urls.length)
        assets.set('/sitemap.xml', Buffer.from([
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          ...urls.sort(), '</urlset>', '',
        ].join('\n')))
      if (!assets.has('/robots.txt') && assets.has('/sitemap.xml'))
        assets.set('/robots.txt', Buffer.from(`User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`))
    }
    // Include ordinary pages, paths() and generated assets in the same check
    // before either a dry run succeeds or a build creates staging directories.
    for (const { path, directory } of fileDirectoryConflicts(assets))
      throw issue('ASSET_CONFLICT', 'build', `Cannot write ${path} because ${directory} is a file.`, {
        hint: 'Rename one output so no file also needs to be a directory.',
      })
    if (links) traceLinks(reports, assets, site, config, redirects, documents)
    const inspection = inspect ? inspectPublication(config, routes, artifacts, reports) : undefined
    return { reports, assets, requests, config, redirects, site, inspection }
  } catch (error) {
    fixLoaderStack(error, vite)
    throw error
  } finally {
    await vite.close()
  }
}

export async function analyzeProject(root: string, options: AnalysisOptions = {}) {
  const { reports, redirects, inspection } = await prepare(root, options)
  return { reports, redirectExecutor: redirects?.executor, inspection }
}

export async function analyze(root: string, options: AnalysisOptions = {}): Promise<Report[]> {
  return (await analyzeProject(root, options)).reports
}

export async function buildSite(root: string, providers?: Provider[]): Promise<Report[]> {
  const { reports, assets, requests, config, redirects, site } = await prepare(root, { providers })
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
  const plan = planOutput({ root, site, reports, assets, requests, slash: config.trailingSlash, redirects })
  const server = await emitAdapters(plan, config, assets)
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

export async function preview(root: string, port: number, host = loopback) {
  const dir = join(root, 'dist')
  if (!existsSync(join(dir, 'kiem-manifest.json'))) throw issue('BUILD_MISSING', 'server', 'Run kiem build before preview', {
    file: 'dist/kiem-manifest.json', hint: 'Build this project first or select its directory with --root.',
  })
  const addresses = serverAddresses('preview', host)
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
  const app = await serve(join(dir, 'client'), handler, port, host, undefined, true)
  const address = app.address()
  addresses.print(address && typeof address === 'object' ? address.port : port)
}
