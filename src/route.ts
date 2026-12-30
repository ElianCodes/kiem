import { decodePathname, isPathSegment } from './path-segments.js'
import type { MotionTrace } from './motion.js'
import type { RedirectConfig } from './redirects.js'
import type { ClientFeature } from './client.js'
import { isRead, methodNotAllowed, runEndpoint, type Handlers } from './endpoint.js'
import { contextualize, DiagnosticError, issue } from './diagnostic.js'
import { isDocument, type GeneratorReport } from './generator.js'
import { escape } from './markup.js'
import { logServerError } from './server-error.js'
import { render, validate, type ClientTrace, type Template } from './template.js'

export type { MarkdownDocument } from './document.js'
export type { Diagnostic, Phase as DiagnosticPhase } from './diagnostic.js'
export type { DiagnosticReport } from './reporter.js'

export interface CloudflareBindings {
  kv_namespaces?: { binding: string; id: string }[]
  d1_databases?: { binding: string; database_name: string; database_id: string }[]
  r2_buckets?: { binding: string; bucket_name: string }[]
}

export interface ProjectConfig extends RedirectConfig {
  /** Maximum simultaneous static page renders per build or analysis. Integer 1–16, default 1. */
  renderConcurrency?: number
  generator?: boolean | 'name'
  experimental?: { motion?: boolean }
  node?: boolean
  cloudflare?: boolean
  netlify?: boolean
  vercel?: boolean
  cloudflareDomain?: string
  cloudflareBindings?: CloudflareBindings
  i18n?: import('./locales.js').I18nConfig
  data?: import('./data.js').DataConfig
  blog?: boolean | (Record<string, unknown> & {
    headingIds?: 'github'
    rss?: boolean | string | {
      path?: string
      link?: string
      title?: string
      description?: string
      language?: string
      author?: string
      categories?: boolean
    }
    markdown?: boolean | { preamble: boolean }
    metadata?: boolean | import('./blog-metadata.js').BlogMetadata
  })
  docs?: boolean | Record<string, unknown>
  markdown?: boolean
  markdownHeadingIds?: boolean
  tailwind?: boolean
  site?: string
  /** Exact same-origin POST paths delegated to the host during static link checks. */
  hostActions?: string[]
}

/** Each named parameter is one decoded segment, including any inter-word spaces. */
export type Params = Record<string, string>
export type Data = Record<string, unknown>
export type MarkdownRenderer = Awaited<ReturnType<typeof import('./markdown.js').loadMarkdown>>['markdown']
/** The part of the Workers execution context Kiem supports without vendor types. */
export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}
export interface LoadContext<Env = Record<string, unknown>> {
  /** Available in static loaders when Markdown is enabled. Use trusted author content only. */
  markdown?: MarkdownRenderer
  /** Static public path including the configured slash policy. Absent for requests. */
  readonly path?: string
  /** Configured origin, never inferred from the dev server. */
  readonly site?: string
  params: Params
  request?: Request
  headers?: Headers
  env?: Env
  /** Present only when a Worker receives an execution context. */
  executionContext?: WorkerExecutionContext
}
export interface RequestContext<Env = Record<string, unknown>> extends LoadContext<Env> {
  env: Env
  request: Request
  headers: Headers
}
export type RequestRuntime = Pick<RequestContext, 'env' | 'executionContext'>
export type { Endpoint } from './endpoint.js'
export interface Loader extends Handlers {
  /** Maximum request body in bytes for this action or API route. Defaults to 1 MiB. */
  bodyLimit?: number
  render?: 'static' | 'request'
  paths?: () => Params[] | Promise<Params[]>
  load?: (context: LoadContext) => Data | Response | Promise<Data | Response>
}
export interface ApiRoute {
  pattern: string
  loader: string
  methods: string[]
  bodyLimit?: number
  actionPaths?: string[]
}
export interface Page {
  pattern: string
  methods?: string[]
  bodyLimit?: number
  template: Template
  components: Record<string, Template>
  loader?: string
  clientSources: string[]
  clientScript?: string
  generator?: string
  translate?: (node: import('./template.js').TemplateElement, file: string, locale: string) => import('./template.js').TemplateElement
  defaultLocale?: string
  localize?: (html: string, binding: import('./publication.js').Binding) => string
  traceGenerator?: (report: GeneratorReport) => void
  motionHref?: string
  motionTrace?: MotionTrace
  tailwind?: boolean
  tailwindHref?: string
  markdown?: MarkdownRenderer
  sharedData?: Data
  binding?: import('./publication.js').Binding
  site?: string
}

export function match(pattern: string, pathname: string): Params | undefined {
  const values = pathname.replace(/\/$/, '').split('/')
  const keys = pattern.replace(/\/$/, '').split('/')
  if (keys.length !== values.length) return
  const params: Params = Object.create(null)
  for (const [index, segment] of keys.entries()) {
    if (segment.startsWith('[')) {
      if (!isPathSegment(values[index])) return
      params[segment.slice(1, -1)] = values[index]
    } else if (values[index] !== segment) return
  }
  return params
}

export function pathnameFor(pattern: string, params: Params) {
  return pattern.replace(/\[(\w+)\]/g, (_, key) => {
    const value = params?.[key]
    if (!isPathSegment(value))
      throw new Error(`${pattern}: invalid or missing path parameter "${key}"`)
    return value
  })
}

type ClientScript = string | ((features: Set<ClientFeature>) => Promise<string>)

// data-state alone is inert. validate() already sets initial visibility,
// so a page with only data-show has nothing left to do in the browser.
export function needsClient(features: Set<ClientFeature>) {
  return [...features].some(feature => feature !== 'show' && feature !== 'compare')
}

type OnOmission = (error: DiagnosticError) => void

export async function documentFor(
  page: Page, data: Data, script: ClientScript, trace?: ClientTrace, onOmission?: OnOmission,
) {
  // Only link a request route's prebuilt sheet if this response uses it.
  // Keep the flag local, since concurrent requests share the same Page.
  let motionHref: string | undefined
  const visit = page.motionHref ? () => { motionHref = page.motionHref } : page.motionTrace?.visit
  const translate = page.translate
  const locale = page.binding?.edition?.locale ?? page.defaultLocale
  let html = render(page.template, data, page.components, trace, visit, onOmission,
    translate && locale ? (node, file) => translate(node, file, locale) : undefined)
  if (!isDocument(html)) {
    const meta = page.binding?.data?.meta as Data | undefined
    const title = escape(meta?.title ?? (page.pattern.replace(/^\//, '') || 'Home'))
    const head = [
      meta?.description && '<meta name="description" content="' + escape(meta.description) + '">',
      meta?.canonical && '<link rel="canonical" href="' + escape(meta.canonical) + '">',
      meta?.noindex && '<meta name="robots" content="noindex">',
      meta?.rss && '<link rel="alternate" type="application/rss+xml" href="' + escape(meta.rss) + '">',
    ].filter(Boolean).join('')
    html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>${head}</head><body>${html}</body></html>`
  }
  if (page.localize && page.binding) html = page.localize(html, page.binding)
  const tailwindHref = page.tailwindHref ?? (page.tailwind ? '/_kiem/tailwind.css' : undefined)
  if (tailwindHref) {
    const link = `<link rel="stylesheet" href="${tailwindHref}">`
    const head = /<head(?:\s[^>]*)?>/i
    if (head.test(html)) html = html.replace(head, (tag) => tag + link)
    else html = html.replace(/<html(?:\s[^>]*)?>/i, (tag) => tag + '<head>' + link + '</head>')
  }
  const features = new Set<ClientFeature>()
  html = validate(html, page.template.file, page, features, motionHref ?? page.motionTrace?.finish()?.report.source)
  if (needsClient(features)) {
    const src = typeof script === 'string' ? script : await script(features)
    const tag = `<script type="module" src="${src}"></script>`
    const end = html.toLowerCase().lastIndexOf('</body>')
    html = end < 0 ? html + tag : html.slice(0, end) + tag + html.slice(end)
  }
  return html
}

export async function renderPage(
  page: Page,
  mod: Loader,
  params: Params,
  script: ClientScript,
  request?: Request,
  trace?: ClientTrace,
  headers?: Headers,
  runtime?: RequestRuntime,
  onOmission?: OnOmission,
) {
  const { binding, site } = page
  let data
  try {
    const context: LoadContext = { params, request, headers }
    if (binding) Object.assign(context, { path: binding.href, ...(site && { site }) })
    if (page.markdown) context.markdown = page.markdown
    if (request) Object.assign(context, runtime ?? { env: {} })
    data = binding?.data ?? (mod.load ? await mod.load(context) : {})
  } catch (error) {
    throw contextualize(error, 'LOADER_FAILED', 'loader', {
      file: page.loader, route: binding?.path ?? pathnameFor(page.pattern, params),
      hint: 'Check load() and its dependencies. Return a data object or a Response for a request route.',
    })
  }
  if (data instanceof Response && request) return data
  if (data instanceof Response || !data || Array.isArray(data) || typeof data !== 'object') {
    const response = data instanceof Response
    throw issue(response ? 'STATIC_RESPONSE' : 'INVALID_LOADER_RESULT', 'loader',
      response ? 'returning a Response requires render = "request"' : 'load() must return an object', {
        file: page.loader, route: binding?.path ?? pathnameFor(page.pattern, params),
        hint: response ? 'Return an object for static HTML, or enable a server adapter and export const render = "request".'
          : 'Return an object such as { posts } from every branch of load().',
      })
  }
  try {
    if (page.sharedData) {
      if (Object.hasOwn(data, 'data')) throw issue('CONTENT_DATA_CONFLICT', 'loader', 'The data namespace already belongs to configured sources.', {
        file: page.loader ?? page.template.file, hint: 'Rename the loader key or remove the data configuration.',
      })
      data = { ...data, data: page.sharedData }
    }
    return await documentFor(page, data, script, trace, onOmission)
  } catch (error) {
    const context = { file: page.template.file, route: binding?.path ?? pathnameFor(page.pattern, params) }
    const failure = contextualize(error, 'RENDER_FAILED', 'render', context)
    const d = failure.diagnostic
    if (d.file?.endsWith('.md') && d.line) d.origin = 'generated'
    if (error instanceof DiagnosticError && page.loader && d.phase === 'render')
      d.related = [...d.related ?? [], { file: page.loader, message: 'Page data' }]
    throw failure
  }
}

export function requestHandler(
  routes: [Page | ApiRoute, Loader][], staticPaths: string[], errorPage?: string,
) {
  const files = new Set(staticPaths)
  const handle = async (
    request: Request, env: Record<string, unknown> = {}, executionContext?: WorkerExecutionContext,
  ): Promise<Response | undefined> => {
    const decoded = decodePathname(new URL(request.url).pathname)
    if (decoded === undefined) return new Response(null, { status: 400 })
    const path = decoded.replace(/\/$/, '') || '/'
    const file = files.has(path)
    if (file && isRead(request.method)) return
    for (const [page, mod] of routes) {
      // Only a matching page action may handle a write to a prerendered URL.
      const actions = !('template' in page) && page.actionPaths
      if (actions ? !actions.includes(path) : file) continue
      const params = match(page.pattern, path)
      if (!params) continue
      const render = 'template' in page && isRead(request.method)
      const runtime = { env, executionContext }
      try {
        if (!render) return await runEndpoint(page, mod, params, request, runtime)
        const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' })
        // Report a bad binding once, even if a feed repeats it in every row.
        const reported = new Set<string>()
        const omit = (error: DiagnosticError) => {
          const { code, file, line, column } = error.diagnostic
          const key = [code, file, line, column].join(':')
          if (reported.has(key)) return
          reported.add(key)
          logServerError(error, request.method, page.pattern, 'omitted')
        }
        const result = await renderPage(page, mod, params, page.clientScript ?? '', request, undefined, headers, runtime, omit)
        return result instanceof Response ? result : new Response(result, { headers })
      } catch (error) {
        logServerError(error, request.method, page.pattern)
        const head = request.method === 'HEAD'
        if (!render || errorPage === undefined)
          return new Response(head ? null : 'Internal Server Error', { status: 500 })
        // Discard any cookies or cache policy set by the failed loader.
        return new Response(head ? null : errorPage, {
          status: 500,
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
        })
      }
    }
    if (!isRead(request.method)) return methodNotAllowed()
  }
  return Object.assign(handle, { acceptsWrites: true })
}
