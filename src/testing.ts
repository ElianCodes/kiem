// Test fixtures are trusted source, just like local .kiem files. No directory
// scan, implicit loader import, server socket or browser client is started.
import { compileDocument } from './compiler.js'
import { issue, type DiagnosticError } from './diagnostic.js'
import { allowedMethods, isRead, requestBodyLimit, runEndpoint } from './endpoint.js'
import { decodePathname } from './path-segments.js'
import { failIfAny, graph, routeName, validatePageModule } from './project.js'
import { match, renderPage, type Data, type Loader, type RequestRuntime } from './route.js'
import { render, validate, type Template } from './template.js'

export interface TestSources {
  /** PascalCase file stems mapped to trusted Kiem template source. */
  components?: Record<string, string>
  layouts?: Record<string, string>
}

const componentName = /^[A-Z]\w*$/
function pageFor(source: string, file: string, pattern: string, sources: TestSources) {
  const layouts = Object.keys(sources.layouts ?? {})
  const all = new Map<string, Template>()
  for (const kind of ['component', 'layout'] as const) {
    for (const [name, text] of Object.entries(sources[kind === 'component' ? 'components' : 'layouts'] ?? {})) {
      const path = 'src/' + kind + 's/' + name + '.kiem'
      if (!componentName.test(name)) throw issue('INVALID_COMPONENT_NAME', 'project', 'Expected a PascalCase file stem.', { file: path })
      const prior = all.get(name)
      if (prior) throw issue('DUPLICATE_COMPONENT', 'project', '<' + name + '> already defined in ' + prior.file, {
        file: path, related: [{ file: prior.file, message: 'First definition.' }],
      })
      all.set(name, compileDocument({ version: 1, source: text, file: path, kind, layouts }))
    }
  }
  const template = compileDocument({ version: 1, kind: 'page', source, file, layouts })
  const errors = new Map<string, DiagnosticError>()
  const resolved = graph(template, all, pattern, errors)
  failIfAny([...errors.values()])
  return { template, pattern, ...resolved }
}

export interface ComponentFixture extends TestSources {
  props?: Data
  /** Trusted caller templates. Use "default" for the unnamed slot. */
  slots?: Record<string, string>
  /** Values visible to the caller's slot expressions. */
  data?: Data
}

/** Render a component call with bound props. Only the fixture supplies markup. */
export function renderComponent(name: string, fixture: ComponentFixture): string {
  if (!componentName.test(name)) throw new TypeError('Expected a PascalCase component name.')
  const locals: Data = { ...fixture.data }
  const seen = new Set<string>()
  const callerSource = Object.values(fixture.slots ?? {}).join('\n')
  let attributes = ''
  for (const [key, value] of Object.entries(fixture.props ?? {})) {
    if (!/^[a-zA-Z_][\w:.-]*$/.test(key) || seen.has(key.toLowerCase())) throw new TypeError('Invalid or duplicate prop name.')
    seen.add(key.toLowerCase())
    let variable = '_prop' + seen.size
    while (Object.hasOwn(locals, variable) || callerSource.includes(variable)) variable += '_'
    locals[variable] = value
    attributes += ' data-bind-' + key + '="' + variable + '"'
  }
  let children = ''
  for (const [slot, text] of Object.entries(fixture.slots ?? {})) {
    if (!/^[\w-]+$/.test(slot)) throw new TypeError('Invalid slot name.')
    children += slot === 'default' ? text : '<template slot="' + slot + '">' + text + '</template>'
  }
  const source = '<' + name + attributes + '>' + children + '</' + name + '>'
  const file = 'src/pages/test.kiem'
  const page = pageFor(source, file, '/test', fixture)
  return validate(render(page.template, locals, page.components), file, page)
}

export interface RouteFixture extends TestSources, Partial<RequestRuntime> {
  /** File stem relative to src/pages, such as notes/[slug]. */
  page: string
  template: string
  loader?: Loader
}

/** Exercise one request page or form action. Surface diagnostics instead of an adapter's generic 500. */
export async function renderRoute(request: Request, fixture: RouteFixture): Promise<Response> {
  const { page: stem, loader: mod = {}, env = {}, executionContext } = fixture
  const file = 'src/pages/' + stem + '.kiem'
  const loader = 'src/pages/' + stem + '.page.ts'
  const pattern = routeName(stem, file)
  const path = decodePathname(new URL(request.url).pathname)
  if (path === undefined) return new Response(null, { status: 400 })
  const params = match(pattern, path.replace(/\/$/, '') || '/')
  if (!params) return new Response(null, { status: 404 })
  const page = pageFor(fixture.template, file, pattern, fixture)
  const methods = allowedMethods(mod, loader, pattern, false)
  const bodyLimit = methods ? requestBodyLimit(mod, loader, pattern) : undefined
  const route = { ...page, loader }
  const mode = validatePageModule(route, mod, true, 'request')
  const runtime = { env, executionContext }
  if (!isRead(request.method)) return runEndpoint({ loader, pattern, methods, bodyLimit }, mod, params, request, runtime)
  if (mode === 'static') throw new TypeError('Use a site build for a static page. renderRoute tests request pages and form actions.')
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' })
  const result = await renderPage(route, mod, params, '/_kiem/test-client.js', request, undefined, headers, runtime)
  const response = result instanceof Response ? result : new Response(result, { headers })
  return request.method === 'HEAD' ? new Response(null, response) : response
}
