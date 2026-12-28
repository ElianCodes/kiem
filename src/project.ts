import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { markdown, markdownPage } from './markdown.js'
import { compile, componentLocation, unknownComponent, type Template } from './template.js'
import { contextualize, DiagnosticError, DiagnosticGroup, issue } from './diagnostic.js'
import { readConfig } from './scaffold.js'
import { allowedMethods } from './endpoint.js'
import { pathnameFor, type ApiRoute, type Loader, type Page } from './route.js'

export type Route = (Page | ApiRoute) & {
  mod: Loader
  mode: 'static' | 'request'
  paths: string[]
}

export function* files(dir: string, prefix = ''): Generator<string> {
  if (!existsSync(dir)) return
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const name = prefix + entry.name
    if (entry.isDirectory()) yield* files(join(dir, entry.name), name + '/')
    else if (entry.isFile()) yield name
    else throw issue('UNSUPPORTED_FILE', 'project', `${name}: expected a regular file or directory`, {
      hint: 'Use a regular file inside the project. Kiem skips hidden entries and rejects symlinks.',
    })
  }
}

function graph(template: Template, all: Map<string, Template>, route: string, errors: Map<string, DiagnosticError>) {
  const components: Record<string, Template> = Object.create(null)
  const clientSources: string[] = []
  function collect(t: Template, stack: string[]) {
    if (t.interactive) clientSources.push(t.file)
    for (const name of t.components) {
      const component = all.get(name)
      if (!component || stack.includes(name)) {
        // A shared component can be reached from many pages. Diagnose each
        // broken edge once, keeping the route where it was first encountered.
        const edge = t.file + '\0' + name
        if (errors.has(edge)) continue
        if (!component) {
          const candidates = new Map([...all].filter(([key]) => !stack.includes(key)).map(([key, value]) => [key, value.file]))
          errors.set(edge, unknownComponent(t, name, candidates, route))
        } else {
          const location = { file: t.file, route, ...componentLocation(t, name) }
          const cycle = [...stack.slice(stack.indexOf(name)), name]
          errors.set(edge, issue('COMPONENT_CYCLE', 'compile', `Circular component reference: ${cycle.join(' → ')}`, {
            ...location,
            hint: `Remove the nested <${name}> or extract the shared markup into a separate component.`,
            related: cycle.slice(0, -2).map((current, i) => {
              const from = all.get(current)!
              return { file: from.file, ...componentLocation(from, cycle[i + 1]), message: `<${current}> uses <${cycle[i + 1]}>.` }
            }),
          }))
        }
        continue
      }
      if (components[name]) continue
      components[name] = component
      collect(component, [...stack, name])
    }
  }
  collect(template, [])
  return { components, clientSources }
}

function routeName(stem: string, file: string) {
  const pieces = stem.split('/')
  if (pieces.at(-1) === 'index') pieces.pop()
  const keys = new Set<string>()
  for (const segment of pieces) {
    if (/^[\p{L}\p{N}_-]+$/u.test(segment)) continue
    const key = /^\[([a-zA-Z]\w*)\]$/.exec(segment)?.[1]
    if (!key || keys.has(key) || key === 'constructor' || key === 'prototype')
      throw issue('INVALID_ROUTE', 'project', `Invalid route segment "${segment}".`, {
        file,
        hint: 'Use letters, numbers, underscores, hyphens or a unique parameter like [slug].',
      })
    keys.add(key)
  }
  return '/' + pieces.join('/')
}

function failIfAny(errors: DiagnosticError[]) {
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new DiagnosticGroup(errors)
}

export async function discover(root: string, loadModule: (file: string) => Promise<Loader>) {
  const config = readConfig(root)
  const source = (file: string) => readFileSync(join(root, file), 'utf8')
  const all = new Map<string, Template>()
  const layouts = new Set<string>()
  const sources = new Map<string, string>()
  const errors: DiagnosticError[] = []
  for (const dir of ['src/components', 'src/layouts']) {
    for (const file of files(join(root, dir))) {
      if (!file.endsWith('.kiem')) continue
      const name = file.slice(0, -5)
      const path = dir + '/' + file
      if (!/^[A-Z]\w*$/.test(name)) {
        errors.push(issue('INVALID_COMPONENT_NAME', 'project', `Use ${dir}/PascalCase.kiem, found ${file}.`, {
          file: path, hint: `Place the file directly in ${dir} and start its name with a capital letter.`,
        }))
        continue
      }
      const previous = sources.get(name)
      if (previous) {
        errors.push(issue('DUPLICATE_COMPONENT', 'project', `<${name}> already defined in ${previous}`, {
          file: path, related: [{ file: previous, message: 'First definition.' }],
          hint: 'Rename one file. Layouts and components share the same names.',
        }))
        continue
      }
      if (dir === 'src/layouts') layouts.add(name)
      sources.set(name, path)
    }
  }

  // Parse each file independently. Only resolve references after every source
  // has compiled, so a syntax error cannot cause a list of "unknown" components.
  for (const [name, path] of sources) {
    const kind = layouts.has(name) ? 'layout' : 'component'
    try {
      all.set(name, compile(source(path), path, { kind, layouts }))
    } catch (error) {
      errors.push(contextualize(error, 'TEMPLATE_ERROR', 'compile', { file: path }))
    }
  }
  const pages: Array<Pick<Page, 'pattern' | 'template' | 'loader'>> = []
  const endpoints: Omit<ApiRoute, 'methods'>[] = []
  const patterns = new Map<string, string>()
  for (const file of files(join(root, 'src/pages'))) {
    const api = file.startsWith('api/') && /\.(ts|js|mjs)$/.test(file) && !/\.(page|d)\.[^.]+$/.test(file)
    if (!api && !/\.(kiem|html|md)$/.test(file)) continue
    const stem = file.slice(0, file.lastIndexOf('.'))
    const path = 'src/pages/' + file
    let pattern: string | undefined
    try {
      pattern = routeName(stem, path)
      const identity = pattern.replace(/\[\w+\]/g, '[]').toLowerCase()
      const previous = patterns.get(identity)
      if (previous) throw issue('DUPLICATE_ROUTE', 'project', `Duplicate route ${pattern}.`, {
        file: path, related: [{ file: previous, message: 'This page already handles the same route.' }],
        hint: 'Give each page its own URL. Parameter names alone do not distinguish routes.',
      })
      patterns.set(identity, path)
      if (api) {
        endpoints.push({ pattern, loader: path })
        continue
      }
      let input = source(path)
      if (file.endsWith('.md')) {
        if (!config.markdown) throw issue('MARKDOWN_DISABLED', 'config', 'Markdown is disabled. Run "kiem add markdown" first.', {
          file: path, hint: 'Enable Markdown for this project or convert the page to .kiem.',
        })
        input = markdownPage(input)
      }
      const template = compile(input, path, { kind: 'page', layouts })
      const modules = ['ts', 'js', 'mjs']
        .map((ext) => `src/pages/${stem}.page.${ext}`)
        .filter((f) => existsSync(join(root, f)))
      if (modules.length > 1) throw issue('MULTIPLE_LOADERS', 'project', 'Multiple loaders for one page.', {
        file: path, related: modules.map((file) => ({ file, message: 'Matching loader.' })),
        hint: 'Keep one .page.ts, .page.js or .page.mjs file for this page.',
      })
      pages.push({ template, pattern, loader: modules[0] })
    } catch (error) {
      const failure = contextualize(error, 'TEMPLATE_ERROR', 'compile', { file: path, route: pattern })
      if (file.endsWith('.md') && failure.diagnostic.line) failure.diagnostic.origin = 'generated'
      errors.push(failure)
    }
  }
  failIfAny(errors)
  if (!pages.length && !endpoints.length) throw issue('NO_PAGES', 'project', 'No pages in src/pages. Run "kiem make page index".', {
    hint: 'Add a .kiem or .html page under src/pages.',
  })
  const references = new Map<string, DiagnosticError>()
  const pending = pages.map((page) => ({ ...page, ...graph(page.template, all, page.pattern, references) }))
  failIfAny([...references.values()])

  // Only execute application code once structural checks pass.
  const routes: Route[] = []
  const outputs = new Map<string, string>()
  for (const page of [...pending, ...endpoints]) {
    const { pattern, loader } = page
    const where = { file: 'template' in page ? loader ?? page.template.file : page.loader, route: pattern }
    if (!('template' in page) && !config.node && !config.cloudflare)
      throw issue('MISSING_ADAPTER', 'config', 'API endpoints require "kiem add node" or "kiem add cloudflare".', {
        ...where, hint: 'Enable a server adapter to handle incoming requests.',
      })
    let mod: Loader = {}
    if (loader) {
      try {
        mod = await loadModule('/' + loader)
      } catch (error) {
        throw contextualize(error, 'LOADER_IMPORT', 'loader', {
          ...where, hint: 'Check the loader syntax, imports and top-level code.',
        })
      }
    }
    const methods = allowedMethods(mod, where.file, pattern, !('template' in page))
    if (!('template' in page)) {
      routes.push({ ...page, mod, mode: 'request', methods: methods!, paths: [pattern] })
      continue
    }
    const { template } = page
    const mode = mod.render ?? 'static'
    if (mode !== 'static' && mode !== 'request')
      throw issue('INVALID_RENDER_MODE', 'loader', 'render must be "static" or "request"', {
        ...where, hint: 'Remove the render export to use static rendering.',
      })
    if (pattern === '/500' && mode === 'request')
      throw issue('STATIC_ERROR_PAGE', 'loader', 'The 500 error page must render at build time.', {
        ...where, hint: 'Remove render = "request" from the 500 loader. Keep the error page independent of the failing request.',
      })
    const target = [template, ...Object.values(page.components)].find(t => t.markdown)
    if (target && (!config.markdown || mode !== 'static')) {
      const location = { file: target.file, route: pattern, ...target.markdown }
      if (!config.markdown) throw issue('MARKDOWN_DISABLED', 'config', 'Markdown is disabled. Run "kiem add markdown" first.', {
        ...location, hint: 'Enable Markdown or use data-text for plain text.',
      })
      throw issue('STATIC_MARKDOWN', 'compile', 'data-markdown requires a static page.', {
        ...location, hint: 'Remove request rendering or use data-text for dynamic text.',
      })
    }
    if (mod.load !== undefined && typeof mod.load !== 'function')
      throw issue('INVALID_LOAD', 'loader', 'load must be a function', {
        ...where, hint: 'Export a function such as export function load() { return {} }.',
      })
    if ((mode === 'request' || methods) && !config.node && !config.cloudflare)
      throw issue('MISSING_ADAPTER', 'config', 'Request rendering requires "kiem add node" or "kiem add cloudflare".', {
        ...where, hint: 'Enable an adapter for your host or use static rendering.',
      })
    let paths = [pattern]
    if (mode === 'static' && pattern.includes('[')) {
      if (typeof mod.paths !== 'function') {
        const file = loader ?? template.file.replace(/\.[^.]+$/, '.page.ts')
        const keys = [...pattern.matchAll(/\[(\w+)\]/g)].map(([, key]) => `${key}: "hello"`)
        throw issue('MISSING_PATHS', 'loader', `Export paths() from ${file} to generate static URLs.`, {
          ...where, hint: `export function paths() { return [{ ${keys.join(', ')} }] }`,
        })
      }
      let entries
      try {
        entries = await mod.paths()
      } catch (error) {
        throw contextualize(error, 'PATHS_FAILED', 'loader', {
          ...where, hint: 'Check the data source and the code inside paths().',
        })
      }
      if (!Array.isArray(entries)) throw issue('INVALID_PATHS', 'loader', 'paths() must return an array.', {
        ...where, hint: 'Return one parameter object per URL.',
      })
      paths = Array.from(entries, (params, index) => {
        try {
          return pathnameFor(pattern, params)
        } catch (error) {
          throw contextualize(error, 'INVALID_PATH_PARAMS', 'loader', {
            ...where, hint: `Check paths()[${index}]. Each parameter must be a nonempty string using letters, numbers, underscores or hyphens.`,
          })
        }
      })
    }
    for (const output of paths) {
      const key = output.toLowerCase()
      const previous = outputs.get(key)
      if (previous) throw issue('DUPLICATE_OUTPUT', 'project', `Duplicate output ${output}.`, {
        file: where.file, route: output,
        related: [{ file: previous, message: 'First output for this URL.' }],
        hint: 'Check for overlapping paths() results or a static page at the same URL.',
      })
      outputs.set(key, where.file)
    }
    routes.push({ ...page, methods, tailwind: config.tailwind, mod, mode, paths,
      ...(mode === 'static' && config.markdown ? { markdown } : {}) })
  }
  return routes.sort((a, b) => a.pattern.split('[').length - b.pattern.split('[').length)
}

// Both adapters consume an identical dispatch table. A static page action
// needs only the POST export and its concrete paths, never the build data.
export function serverRoutes(root: string, routes: Route[]) {
  const imports: string[] = []
  const entries = routes.map((route, i) => {
    const { loader, pattern, methods } = route
    const action = route.mode === 'static'
    const spec = action ? `{ POST as m${i} }` : `* as m${i}`
    imports.push(`import ${spec} from ${JSON.stringify(join(root, loader!))}`)
    const data = action ? { pattern, loader, methods, actionPaths: route.paths } :
      'template' in route ? {
        loader, pattern, methods, template: route.template, components: route.components,
        clientSources: route.clientSources, clientScript: route.clientScript, tailwind: route.tailwind,
      } : { pattern, loader, methods }
    return `[${JSON.stringify(data)}, ${action ? '{ POST: m' + i + ' }' : 'm' + i}]`
  })
  return { imports: imports.join('\n'), entries: entries.join(',') }
}
