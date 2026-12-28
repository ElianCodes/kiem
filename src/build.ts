import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { build, createServer, type InlineConfig } from 'vite'
import { discover, files, type Route } from './project.js'
import { match, renderPage } from './route.js'
import { readConfig } from './scaffold.js'
import { createApp, serve, type Handler } from './http.js'

type Resource = { source: string; bytes: number | null }

export interface Report {
  path: string
  mode: 'static' | 'request'
  file: string
  loader?: string
  components: string[]
  clientSources: string[]
  clientPaths?: string[][]
  scripts: Resource[]
  stylesheets: Resource[]
  jsBytes: number
  unmeasuredScripts: boolean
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

// Bundle the framework once per build. No client entry is created for a static-only site.
async function bundleClient(root: string) {
  const result = await build({
    ...viteOptions(root),
    build: {
      write: false,
      minify: 'oxc',
      modulePreload: false,
      target: 'es2022',
      rolldownOptions: { input: here('client.js') },
    },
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
async function bundleServer(root: string, routes: Route[], files: string[], script: string) {
  const entry = 'virtual:kiem-server'
  const imports = routes.map(
    (route, i) => `import * as m${i} from ${JSON.stringify(join(root, route.loader!))}`,
  )
  const pages = routes.map(
    ({ template, components, pattern, clientSources, tailwind }, i) =>
      `[${JSON.stringify({ template, components, pattern, clientSources, tailwind })}, m${i}]`,
  )
  const source = `
    import { requestHandler } from ${JSON.stringify(here('route.js'))}
    export { createApp, serve } from ${JSON.stringify(here('http.js'))}
    ${imports.join('\n')}
    export const handler = requestHandler([${pages.join(',')}], ${JSON.stringify(files)}, ${JSON.stringify(script)})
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
const app = await serve(directory, handler, Number(process.env.PORT ?? 3000), host)
console.log('Kiem running at http://' + host + ':' + app.address().port)
`),
  )
  return server
}

// Only account for direct references in the emitted HTML. Never fetch remote assets.
function resources(html: string, path: string, assets: Assets) {
  const scripts: Resource[] = []
  const stylesheets: Resource[] = []
  const seen = new Set<string>()
  const origin = 'https://kiem.invalid'
  const documentUrl = origin + path + (path === '/' ? '' : '/')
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
          for (const text of el.childNodes)
            if (text.nodeName === '#text' && 'value' in text) bytes += Buffer.byteLength(text.value)
          const list = el.tagName === 'script' ? scripts : stylesheets
          list.push({ source: 'inline <' + el.tagName + '>', bytes })
        }
      }
      visit(el)
    }
  }
  visit(parse(html))
  return {
    scripts,
    stylesheets,
    jsBytes: scripts.reduce((sum, script) => sum + (script.bytes ?? 0), 0),
    unmeasuredScripts: scripts.some((script) => script.bytes === null),
  }
}

async function prepare(root: string) {
  const vite = await createServer({
    ...viteOptions(root),
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  })
  try {
    const routes = await discover(root, (file) => vite.ssrLoadModule(file))
    const assets: Assets = new Map()
    const pub = join(root, 'public')
    if (lstatSync(pub, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('public cannot be a symlink')
    for (const file of files(pub)) {
      if (file.startsWith('_kiem/')) throw new Error('public/_kiem is reserved for Kiem')
      assets.set('/' + file, readFileSync(join(pub, file)))
    }
    const config = readConfig(root)
    if (config.tailwind) {
      const { tailwind } = await import('./tailwind.js')
      assets.set(tailwindPath, Buffer.from(await tailwind(root)))
    }
    const client = routes.some((route) => route.clientSources.length) ? await bundleClient(root) : undefined
    const script = client?.path ?? ''
    if (client) assets.set(script, client.bytes)
    const reports: Report[] = []
    const requests: Route[] = []
    let needsClient = false
    for (const route of routes) {
      if (route.mode === 'request') requests.push(route)
      for (const path of route.paths) {
        const meta = {
          path,
          mode: route.mode,
          file: route.template.file,
          loader: route.loader,
          components: Object.keys(route.components),
          clientSources: route.clientSources,
        }
        if (route.mode === 'request') {
          // No fake request at build time. Report the possible client code for this template.
          const active = route.clientSources.length > 0
          needsClient ||= active
          const custom = [route.template, ...Object.values(route.components)].some((t) =>
            /<script\b|\son[a-z]+\s*=|javascript:/i.test(readFileSync(join(root, t.file), 'utf8')),
          )
          const jsBytes = active ? client!.bytes.length : 0
          const sheet = assets.get(tailwindPath)
          reports.push({
            ...meta,
            scripts: active ? [{ source: script, bytes: jsBytes }] : [],
            stylesheets: sheet ? [{ source: tailwindPath, bytes: sheet.byteLength }] : [],
            jsBytes,
            unmeasuredScripts: custom,
          })
          continue
        }
        const trace = new Map<string, string[]>()
        const html = await renderPage(route, route.mod, match(route.pattern, path)!, script, undefined, trace)
        const target = path === '/' ? '/index.html' : path + '/index.html'
        if (assets.has(target)) throw new Error(`Public file conflicts with route: ${target}`)
        assets.set(target, Buffer.from(html))
        const active = !!script && html.includes(script)
        needsClient ||= active
        reports.push({
          ...meta,
          clientSources: active ? [...trace.keys()] : [],
          clientPaths: active ? [...trace.values()] : [],
          ...resources(html, path, assets),
        })
      }
    }
    if (!needsClient) assets.delete(script)
    return { reports, assets, requests, script, config }
  } finally {
    await vite.close()
  }
}

export async function analyze(root: string): Promise<Report[]> {
  return (await prepare(root)).reports
}

export async function buildSite(root: string): Promise<Report[]> {
  const { reports, assets, requests, script, config } = await prepare(root)
  const output = join(root, 'dist')
  const marker = 'kiem-manifest.json'
  const existing = lstatSync(output, { throwIfNoEntry: false })
  if (
    existing &&
    (!existing.isDirectory() || (!existsSync(join(output, marker)) && (await readdir(output)).length))
  )
    throw new Error('Refusing to overwrite an unrelated dist directory')
  const paths = reports.filter((r) => r.mode === 'static').map((r) => r.path)
  const server: Assets =
    requests.length && config.node ? await bundleServer(root, requests, paths, script) : new Map()
  if (config.cloudflare) {
    const { cloudflare } = await import('./cloudflare.js')
    for (const [file, bytes] of await cloudflare(root, requests, paths, script)) server.set(file, bytes)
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
    await emit(marker, JSON.stringify({ routes: reports }, null, 2) + '\n')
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
  if (!existsSync(join(dir, 'kiem-manifest.json'))) throw new Error('Run kiem build before preview')
  const entry = join(dir, 'server/entry.mjs')
  const workerEntry = join(dir, 'worker.mjs')
  let handler: Handler = async () => undefined
  if (existsSync(entry)) handler = (await import(pathToFileURL(entry).href)).handler
  else if (existsSync(workerEntry)) {
    const worker = (await import(pathToFileURL(workerEntry).href)).default
    const assets = createApp(join(dir, 'client'), handler)
    handler = (req) => worker.fetch(req, { ASSETS: { fetch: assets } })
  }
  const app = await serve(join(dir, 'client'), handler, port)
  const address = app.address()
  console.log(
    `Kiem preview  http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}/`,
  )
}
