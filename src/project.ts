import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bindingDiagnostics, contentBindings } from './content-bindings.js'
import { readData } from './data.js'
import { prepareMessages } from './messages.js'
import { localeMarkup } from './localized-content.js'
import { collectArtifacts, contentProviders } from './content-providers.js'
import { loadMarkdown } from './markdown.js'
import { resolveFeature } from './feature-packages.js'
import { compileDocument, type Compiler } from './compiler.js'
import { componentLocation, unknownComponent, type Template } from './template.js'
import { contextualize, DiagnosticError, DiagnosticGroup, issue } from './diagnostic.js'
import { motionAttributes, planMotion } from './motion.js'
import { readCloudflareBindings, readConfig, readSite } from './scaffold.js'
import { allowedMethods, requestBodyLimit } from './endpoint.js'
import { bind, planPublication, type Binding, type Provider } from './publication.js'
import { pathnameFor, type ApiRoute, type Loader, type Page } from './route.js'
import { files, isEndpointFile, isPageFile, requireEndpointAdapter, requireMarkdown, routeIdentity, routePattern } from './route-files.js'

export { files }

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

export type Route = (Page | ApiRoute) & {
  mod: Loader
  mode: 'static' | 'request'
  paths: string[]
  bindings?: ReadonlyMap<string, Binding>
  motionPlan?: ReturnType<typeof planMotion>
}

export function graph(template: Template, all: Map<string, Template>, route: string, errors: Map<string, DiagnosticError>) {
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

export function routeName(stem: string, file: string) {
  const pattern = routePattern(stem)
  if (pattern === '/') return pattern
  const keys = new Set<string>()
  for (const segment of pattern.slice(1).split('/')) {
    if (/^[\p{L}\p{N}_-]+$/u.test(segment)) continue
    const key = /^\[([a-zA-Z]\w*)\]$/.exec(segment)?.[1]
    if (!key || keys.has(key) || key === 'constructor' || key === 'prototype')
      throw issue('INVALID_ROUTE', 'project', `Invalid route segment "${segment}".`, {
        file,
        hint: 'Use letters, numbers, underscores, hyphens or a unique parameter like [slug].',
      })
    keys.add(key)
  }
  return pattern
}

export function failIfAny(errors: DiagnosticError[]) {
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new DiagnosticGroup(errors)
}

export function validatePageModule(
  page: Pick<Page, 'template' | 'components' | 'pattern' | 'loader'>, mod: Loader,
  markdown: boolean, fallback: 'static' | 'request' = 'static',
) {
  const { pattern, template } = page
  const where = { file: page.loader ?? template.file, route: pattern }
  const mode = mod.render ?? fallback
  if (mode !== 'static' && mode !== 'request')
    throw issue('INVALID_RENDER_MODE', 'loader', 'render must be "static" or "request"', {
      ...where, hint: 'Remove the render export to use static rendering.',
    })
  if (pattern === '/500' && mode === 'request')
    throw issue('STATIC_ERROR_PAGE', 'loader', 'The 500 error page must render at build time.', {
      ...where, hint: 'Remove render = "request" from the 500 loader. Keep the error page independent of the failing request.',
    })
  const target = [template, ...Object.values(page.components)].find(t => t.markdown)
  if (target && (!markdown || mode !== 'static')) {
    const location = { file: target.file, route: pattern, ...target.markdown }
    if (!markdown) throw issue('MARKDOWN_DISABLED', 'config', 'Markdown is disabled. Run "kiem add markdown" first.', {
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
  return mode
}

function motionPath(css: string) {
  const hash = createHash('sha256').update(css).digest('hex').slice(0, 12)
  return `/_kiem/motion-${hash}.css`
}

export async function discover(root: string, loadModule: (file: string) => Promise<Loader>, backend?: Compiler, providers?: Provider[]) {
  return (await discoverProject(root, loadModule, backend, providers)).routes
}

export async function discoverProject(root: string, loadModule: (file: string) => Promise<Loader>, backend?: Compiler, providers: Provider[] = []) {
  const config = readConfig(root)
  const content = config.markdown ? await loadMarkdown(root, config.markdownHeadingIds) : undefined
  // CSS is built later, but every route needs its provider before any loader runs.
  if (config.tailwind) resolveFeature(root, 'tailwind')
  const messages = config.i18n && prepareMessages(root, config.i18n)
  const motion = config.experimental?.motion ? motionAttributes : undefined
  const preserve = messages ? [...motion ?? [], 'data-i18n'] : motion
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

  const names = [...layouts]
  // Parse each file independently. Only resolve references after every source
  // has compiled, so a syntax error cannot cause a list of "unknown" components.
  for (const [name, path] of sources) {
    const kind = layouts.has(name) ? 'layout' : 'component'
    try {
      all.set(name, compileDocument({
        version: 1, source: source(path), file: path, kind, layouts: names, preserve,
      }, backend))
    } catch (error) {
      errors.push(contextualize(error, 'TEMPLATE_ERROR', 'compile', { file: path }))
    }
  }
  const pages: Array<Pick<Page, 'pattern' | 'template' | 'loader'>> = []
  const endpoints: Omit<ApiRoute, 'methods'>[] = []
  const patterns = new Map<string, string>()
  for (const file of files(join(root, 'src/pages'))) {
    const api = isEndpointFile(file)
    if (!api && !isPageFile(file)) continue
    const stem = file.slice(0, file.lastIndexOf('.'))
    const path = 'src/pages/' + file
    let pattern: string | undefined
    try {
      pattern = routeName(stem, path)
      const identity = routeIdentity(pattern)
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
        requireMarkdown(config, path)
        input = content!.page(input, path)
      }
      const template = compileDocument({
        version: 1, source: input, file: path, kind: 'page', layouts: names, preserve,
      }, backend)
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
  const pending = pages.map(page => {
    const resolved = graph(page.template, all, page.pattern, references)
    const motionPlan = motion ? planMotion([page.template, ...Object.values(resolved.components)], motionPath) : undefined
    return { ...page, ...resolved, motionPlan }
  })
  failIfAny([...references.values()])

  const site = readSite(root)
  const shared = await readData(root, config.data)
  const generated = await contentProviders(root, config, site)
  const allProviders = [...providers, ...generated.providers]
  const publication = planPublication(allProviders, config.trailingSlash)
  const outputsToCheck = [...publication.templates.values()].flatMap(list => list.map(item => item.output))
  const artifacts = collectArtifacts(allProviders, files(join(root, 'public'), '', true), outputsToCheck, site, generated.overrides)
  for (const name of ['blog', 'docs'] as const) {
    const settings = config[name]
    if (!settings || settings === true) continue
    for (const file of (settings.excludeTemplates ?? []) as string[]) {
      if (!pending.find(page => page.template.file === 'src/pages/' + file)?.loader)
        throw issue('CONTENT_OWNER', 'config', 'An excluded template requires its own loader.', {
          file: 'src/pages/' + file, hint: 'Provide a .page.ts loader or remove this template from excludeTemplates.',
        })
    }
  }
  const models = contentBindings(config).templates
  for (const file of publication.templates.keys()) {
    const page = pending.find(p => p.template.file === file)
    if (!page) throw issue('CONTENT_TEMPLATE', 'project', 'Missing required content template.', {
      file, hint: 'Create the template or disable its provider.',
    })
    const model = models.find(m => m.template === file)
    if (page.loader) throw issue('CONTENT_OWNER', 'project', 'A provider and page loader claim the same template.', {
      file, route: model?.route ?? page.pattern, related: [{ file: page.loader, message: 'Existing loader.' }],
      hint: 'Exclude this template from the provider or remove the extra loader.',
    })
    if (model) failIfAny(bindingDiagnostics(page.template, model).map(d => new DiagnosticError(d)))
  }

  // Only execute application code once structural checks pass.
  const routes: Route[] = []
  const outputs = new Map<string, string>()
  function claimOutput(output: string, file: string) {
    const key = output.toLowerCase()
    const previous = outputs.get(key)
    if (previous) throw issue('DUPLICATE_OUTPUT', 'project', `Duplicate output ${output}.`, {
      file, route: output,
      related: [{ file: previous, message: 'First output for this URL.' }],
      hint: 'Check whether paths() returns the same URL twice or overlaps another page or API endpoint.',
    })
    outputs.set(key, file)
  }
  for (const page of [...pending, ...endpoints]) {
    const { pattern, loader } = page
    const where = { file: 'template' in page ? loader ?? page.template.file : page.loader, route: pattern }
    if (!('template' in page)) requireEndpointAdapter(config, page.loader, pattern)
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
    const bodyLimit = methods ? requestBodyLimit(mod, where.file, pattern) : undefined
    if (!('template' in page)) {
      claimOutput(pattern, where.file)
      routes.push({ ...page, mod, mode: 'request', methods: methods!, bodyLimit, paths: [pattern] })
      continue
    }
    const { template } = page
    const mode = validatePageModule(page, mod, !!config.markdown)
    if ((mode === 'request' || methods) && !config.node && !config.cloudflare)
      throw issue('MISSING_ADAPTER', 'config', (methods ? 'A POST action' : 'Request rendering') + ' requires "kiem add node" or "kiem add cloudflare".', {
        ...where, hint: methods ? 'Enable an adapter to serve POST even when GET is static.' : 'Enable an adapter for your host or use static rendering.',
      })
    const planned = publication.templates.get(template.file)
    const bindings = new Map<string, Binding>()
    let paths = [pattern]
    if (planned) {
      paths = planned.map(binding => {
        bindings.set(binding.path, binding)
        return binding.path
      })
    } else if (mode === 'static' && pattern.includes('[')) {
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
          const path = pathnameFor(pattern, params)
          // paths() may carry unrelated fields. Only named parameters belong to load().
          const named = Object.fromEntries([...pattern.matchAll(/\[(\w+)\]/g)].map(([, key]) => [key, params[key]]))
          bindings.set(path, bind(template.file, path, named, config.trailingSlash))
          return path
        } catch (error) {
          throw contextualize(error, 'INVALID_PATH_PARAMS', 'loader', {
            ...where, hint: `Check paths()[${index}]. Use one decoded segment per parameter with letters, numbers, underscores, hyphens or single spaces between words.`,
          })
        }
      })
    }
    if (mode === 'static' && !planned && !pattern.includes('['))
      bindings.set(pattern, bind(template.file, pattern, {}, config.trailingSlash, undefined, ['/404', '/500'].includes(pattern)))
    for (const output of paths) claimOutput(output, planned ? bindings.get(output)?.sources[0] ?? where.file : where.file)
    const locales = config.i18n
    routes.push({ ...page, bindings, methods, bodyLimit,
      ...(messages && locales && { translate: messages.element, defaultLocale: locales.default }),
      ...(planned && locales && { localize: (html: string, binding: Binding) =>
        binding.data?.i18n ? localeMarkup(html, binding, locales, site) : html }),
      ...(mode === 'static' && config.data && { sharedData: shared.data }), tailwind: config.tailwind, mod, mode, paths,
      generator: config.generator === true ? `Kiem v${version}` : config.generator === 'name' ? 'Kiem' : undefined,
      ...(mode === 'static' && content ? { markdown: content.markdown } : {}) })
  }
  if (config.cloudflare && !routes.some(route => route.mode === 'request' || route.methods))
    readCloudflareBindings(root, false)
  // Never publish links or exports for an excluded view unless its
  // replacement loader supplies the same public route.
  for (const entry of generated.overrides) {
    const file = 'src/pages/' + entry.template
    const owner = routes.find(route => 'template' in route && route.template.file === file)
    if (!owner || owner.mode !== 'static' || !owner.bindings?.has(entry.path))
      throw issue('CONTENT_OWNER', 'project', 'The replacement loader does not publish ' + entry.path + '.', {
        file, hint: 'Return the required static paths or let the preset own this template.',
      })
  }
  for (const provider of allProviders) {
    for (const item of provider.artifacts ?? []) claimOutput(item.path, item.sources[0] ?? 'kiem.config.json')
  }
  routes.sort((a, b) => a.pattern.split('[').length - b.pattern.split('[').length)
  return { routes, artifacts, aliases: generated.aliases }
}

// Both adapters consume an identical dispatch table. A static page action
// needs only the POST export and its concrete paths, never the build data.
export function serverRoutes(root: string, routes: Route[]) {
  const imports: string[] = []
  const entries = routes.map((route, i) => {
    const { loader, pattern, methods, bodyLimit } = route
    const action = route.mode === 'static'
    const spec = action ? `{ POST as m${i} }` : `* as m${i}`
    imports.push(`import ${spec} from ${JSON.stringify(join(root, loader!))}`)
    const endpoint = { pattern, loader, methods, bodyLimit }
    const data = action ? { ...endpoint, actionPaths: route.paths } :
      'template' in route ? {
        ...endpoint, template: route.template, components: route.components,
        clientSources: route.clientSources, clientScript: route.clientScript, tailwindHref: route.tailwindHref,
        generator: route.generator, motionHref: route.motionHref,
      } : endpoint
    return `[${JSON.stringify(data)}, ${action ? '{ POST: m' + i + ' }' : 'm' + i}]`
  })
  return { imports: imports.join('\n'), entries: entries.join(',') }
}
