import { Buffer } from 'node:buffer'
import { agentFiles } from './create-agents.js'
import { validateAdapters, resolveAdapter } from './adapter-packages.js'
import { prepareInstall, prepareRemoval, type Installer } from './install-features.js'
import { featurePlan, featuresList, featureDependencies, isPreset, projectManifest, type Extracted } from './feature-packages.js'
import { contentTemplates } from './content-templates.js'
import { parseLocales } from './locales.js'
import { validateDataConfig } from './data.js'
import { redirectConfig } from './redirects.js'
import type { CloudflareBindings, ProjectConfig } from './route.js'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { issue, suggest } from './diagnostic.js'
import { files as projectFiles, isEndpointFile, isPageFile, routeIdentity, routePattern } from './route-files.js'

const framework = fileURLToPath(new URL('../', import.meta.url))
export { featuresList }
const templates: Record<string, string[]> = {
  minimal: ['src/pages/index.kiem'],
  demo: ['src/pages/index.kiem', 'src/components/Counter.kiem', 'public/style.css'],
}
export const templatesList = Object.keys(templates)
const configFile = 'kiem.config.json'
const json = (object: unknown) => JSON.stringify(object, null, 2) + '\n'
type Files = Record<string, string | Buffer>
type Config = Record<string, unknown> & { renderConcurrency?: number; experimental?: Record<string, unknown>; hostActions?: string[] }

// Inspect the whole path, including dangling links, before creating any directories.
function destination(root: string, file: string): string {
  let path = root
  for (const segment of ['', ...file.split('/')]) {
    path = join(path, segment)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw issue('SYMLINK', 'scaffold', `Refusing to follow symlink: ${relative(root, path) || '.'}`, {
        hint: 'Use a real directory and regular files inside the project.',
      })
    }
  }
  return path
}

function conflict(file: string, kind = 'File') {
  return issue('ALREADY_EXISTS', 'scaffold', `${kind} already exists: ${file}`, {
    file, hint: 'Edit the existing file or choose another name. Kiem will not overwrite it.',
  })
}

function generate(root: string, plan: Files, dryRun: boolean) {
  const files = Object.keys(plan).sort()
  for (const file of files) {
    if (existsSync(destination(root, file))) throw conflict(file)
  }
  if (!dryRun) {
    for (const file of files) {
      const path = destination(root, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, plan[file], { flag: 'wx' })
    }
  }
  return { files, dryRun }
}

function configLocation(text: string, offset: number) {
  const lines = text.slice(0, offset).split(/\r\n?|\n/)
  return { line: lines.length, column: lines.at(-1)!.length + 1 }
}

// Keep the spelling used by the host, including a final slash. Never accept
// a pattern or a path whose segments need decoding or normalization.
function hostActionPath(path: unknown) {
  return typeof path === 'string' && path.startsWith('/') && !path.includes('//') &&
    path.split('/').every(segment => segment !== '.' && segment !== '..' && /^[\w.~-]*$/.test(segment))
}

function config(root: string): Config {
  const path = destination(root, configFile)
  if (!existsSync(path)) return {}
  return parseConfig(readFileSync(path, 'utf8'))
}

function parseConfig(text: string): Config {
  let value
  try {
    value = JSON.parse(text)
  } catch (error) {
    // Use the parser's coordinates, but do not echo user-supplied values that
    // some JS runtimes include in the SyntaxError.
    const message = error instanceof Error ? error.message : ''
    const position = /at position (\d+)/.exec(message)
    const coords = /line (\d+) column (\d+)/.exec(message)
    const location = position ? configLocation(text, Number(position[1]))
      : coords ? { line: Number(coords[1]), column: Number(coords[2]) } : {}
    throw issue('INVALID_CONFIG_JSON', 'config', 'Invalid JSON in the project configuration.', {
      file: configFile, ...location,
      hint: 'Check the braces, quote property names with double quotes and remove trailing commas.',
    })
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw issue('INVALID_CONFIG', 'config', 'The configuration must contain a JSON object.', {
      file: configFile, ...configLocation(text, text.search(/\S/)), hint: 'Start with {} for the default settings.',
    })
  }
  const limit = value.renderConcurrency
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 16))
    throw issue('INVALID_CONFIG', 'config', '"renderConcurrency" must be an integer from 1 to 16.', {
      file: configFile, hint: 'Use "renderConcurrency": 1 to render one static path at a time.',
    })
  validateDataConfig(value.data)
  for (const name of ['blog', 'docs']) {
    const item = value[name]
    if (item === undefined || typeof item === 'boolean') continue
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
      (item.source !== undefined && typeof item.source !== 'string') ||
      (item.base !== undefined && (typeof item.base !== 'string' || !/^\/[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*$/u.test(item.base))) ||
      (item.excludeTemplates !== undefined && (!Array.isArray(item.excludeTemplates) || item.excludeTemplates.some((f: unknown) => typeof f !== 'string'))))
      throw issue('CONTENT_CONFIG', 'config', 'Invalid ' + name + ' settings.', {
        file: configFile, hint: 'Use true or an object with a local source and a public base such as "/' + name + '".',
      })
    // Reject overlapping roots before discovery can publish a draft as a standalone page.
    if (item.source) {
      const dir = posix.normalize(item.source).replace(/\/$/, '').toLowerCase()
      if (dir === '.' || dir === 'src' || dir === 'src/pages' || dir.startsWith('src/pages/'))
        throw issue('CONTENT_SOURCE', 'config', name + '.source overlaps the public page directory.', {
          file: configFile, hint: 'Move the collection outside src/pages, for example to src/content/' + name + '.',
        })
    }
  }
  const { experimental, hostActions } = value
  if (hostActions !== undefined && (!Array.isArray(hostActions) || !hostActions.every(hostActionPath)))
    throw issue('INVALID_HOST_ACTIONS', 'config', '"hostActions" must be an array of exact local POST paths.', {
      file: configFile, hint: 'Use "hostActions": ["/api/contact/"]. Remove origins, patterns, encoded characters, queries and fragments.',
    })
  if (experimental !== undefined && (!experimental || typeof experimental !== 'object' || Array.isArray(experimental)))
    throw issue('INVALID_CONFIG', 'config', '"experimental" must be a JSON object.', {
      file: configFile, hint: 'Use "experimental": { "motion": true } to enable Motion.',
    })
  for (const name of [...featuresList, 'generator', 'markdownHeadingIds']) {
    const flags = name === 'motion' ? experimental ?? {} : value
    if (isPreset(name) || !Object.hasOwn(flags, name) || typeof flags[name] === 'boolean') continue
    if (name === 'generator' && value[name] === 'name') continue
    // Avoid pointing at a nested key if a plugin uses the same name.
    const keys = [...text.matchAll(new RegExp(`"${name}"\\s*:`, 'g'))]
    const location = keys.length === 1 ? configLocation(text, keys[0].index!) : undefined
    const where = { file: configFile, ...location, endColumn: location && location.column + name.length + 2 }
    if (name === 'generator')
      throw issue('INVALID_GENERATOR', 'config', 'Invalid "generator" setting.', {
        ...where, hint: 'Use true for Kiem and its version, "name" for Kiem alone, or false to skip automatic metadata.',
      })
    if (name === 'motion')
      throw issue('INVALID_FEATURE_FLAG', 'config', '"experimental.motion" must be a boolean.', {
        ...where, hint: 'Set "motion" to true or false inside "experimental".',
      })
    throw issue('INVALID_FEATURE_FLAG', 'config', `"${name}" must be a boolean.`, {
      ...where, hint: `Use "${name}": true or "${name}": false.`,
    })
  }
  return value
}

export function readConfig(root: string, options: { inspectOnly?: boolean } = {}) {
  const current = config(root)
  const blog = current.blog as ProjectConfig['blog']
  const docs = current.docs as ProjectConfig['docs']
  // Validate for doctor and check, but keep resource IDs out of their reports.
  cloudflareBindings(current)
  const active = validateAdapters(current)
  if (!options.inspectOnly) for (const name of active) resolveAdapter(root, name)
  const generator: NonNullable<ProjectConfig['generator']> = current.generator === 'name' ? 'name' : current.generator !== false
  return {
    ...redirectConfig(current),
    ...(current.renderConcurrency !== undefined && { renderConcurrency: current.renderConcurrency }),
    generator,
    node: current.node === true,
    ...(current.markdownHeadingIds === true && { markdownHeadingIds: true }),
    markdown: current.markdown === true || !!blog || !!docs,
    ...(current.data !== undefined && { data: current.data as ProjectConfig['data'] }),
    ...(current.i18n !== undefined && { i18n: parseLocales(current.i18n) }),
    ...(blog && { blog }),
    ...(docs && { docs }),
    cloudflare: current.cloudflare === true,
    ...(current.netlify === true && { netlify: true }),
    ...(current.vercel === true && { vercel: true }),
    tailwind: current.tailwind === true,
    ...(current.hostActions && { hostActions: current.hostActions }),
    ...(current.experimental?.motion === true && { experimental: { motion: true } }),
  }
}

// Only copy resource declarations. Never merge arbitrary Wrangler options such as
// build commands, remote access, routes or the generated ASSETS configuration.
const bindingFields = {
  kv_namespaces: ['binding', 'id'],
  d1_databases: ['binding', 'database_name', 'database_id'],
  r2_buckets: ['binding', 'bucket_name'],
} satisfies Record<keyof CloudflareBindings, string[]>

function cloudflareBindings(current: Config): CloudflareBindings | undefined {
  const input = current.cloudflareBindings
  if (input === undefined) return
  function invalid(message: string, hint: string): never {
    throw issue('INVALID_CLOUDFLARE_BINDINGS', 'config', message, { file: configFile, hint })
  }
  if (current.cloudflare !== true)
    invalid('cloudflareBindings requires the Cloudflare adapter.', 'Run "kiem add cloudflare".')
  if (!input || typeof input !== 'object' || Array.isArray(input))
    invalid('cloudflareBindings must be an object.', 'Declare Worker resources in kv_namespaces, d1_databases or r2_buckets.')
  const names = new Set(['ASSETS'])
  for (const [kind, entries] of Object.entries(input)) {
    if (!Object.hasOwn(bindingFields, kind) || !Array.isArray(entries))
      invalid('Unsupported cloudflareBindings setting.', 'Use only kv_namespaces, d1_databases or r2_buckets arrays. Kiem owns the Worker entry, routes and assets.')
    const keys = bindingFields[kind as keyof CloudflareBindings]
    for (const [i, entry] of entries.entries()) {
      const path = `cloudflareBindings.${kind}[${i}]`
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== keys.length ||
          keys.some(key => typeof entry[key] !== 'string' || !entry[key].trim()))
        invalid(`Invalid resource at ${path}.`, 'Provide exactly these nonempty string fields: ' + keys.join(', ') + '.')
      if (!/^[A-Za-z_$][\w$]*$/.test(entry.binding) || names.has(entry.binding))
        invalid(`Invalid or duplicate binding at ${path}.`, 'Use a distinct identifier for each resource. Kiem reserves ASSETS.')
      names.add(entry.binding)
    }
  }
  return input as CloudflareBindings
}

export function readCloudflareBindings(root: string, hasWorker?: boolean) {
  const bindings = cloudflareBindings(config(root))
  if (hasWorker === false && bindings && Object.values(bindings).some(list => list.length))
    throw issue('INVALID_CLOUDFLARE_BINDINGS', 'config', 'A static site has no Worker to receive cloudflareBindings.', {
      file: configFile, hint: 'Remove the bindings or add a request page, form action or API route.',
    })
  return bindings
}

export function readCloudflareDomain(root: string) {
  const domain = config(root).cloudflareDomain
  if (domain === undefined) return
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
  if (
    typeof domain !== 'string' ||
    domain.length > 253 ||
    !/\.[a-z][^.]*$/i.test(domain) ||
    !domain.split('.').every((part) => label.test(part))
  ) {
    throw issue('INVALID_DOMAIN', 'config', '"cloudflareDomain" must be a bare hostname such as kiem.build', {
      file: 'kiem.config.json', hint: 'Remove the protocol, port, path and trailing slash.',
    })
  }
  return domain.toLowerCase()
}

function uniqueFeatures(features: string[], command: string) {
  for (const name of features) {
    if (!featuresList.includes(name)) {
      const suggestion = suggest(name, featuresList)
      throw issue('UNKNOWN_FEATURE', 'scaffold', `Unknown feature "${name}".`, {
        suggestion,
        hint: suggestion ? `Did you mean "${command} ${suggestion}"?` : 'Choose node, cloudflare, netlify, vercel, markdown, blog, docs, tailwind or motion.',
      })
    }
  }
  return [...new Set(features)]
}

function enable(current: Config, features: string[]) {
  const added: string[] = []
  for (const name of features) {
    const flags = name === 'motion' ? (current.experimental ??= {}) : current
    // Migrate the prototype's boolean only on explicit opt-in. Preserve unrelated plugin data.
    if (name === 'motion' && typeof current.motion === 'boolean') delete current.motion
    else if (flags[name] === true || (isPreset(name) && flags[name])) continue
    flags[name] = true
    added.push(name)
  }
  validateAdapters(current)
  return added
}

export function initLocales(root: string, i18n: import('./locales.js').I18nConfig) {
  const current = config(root)
  if (current.i18n !== undefined) throw issue('I18N_CONFIG', 'config', 'The project already has i18n settings.', { file: configFile })
  commitConfig(root, { ...current, i18n })
}

function commitConfig(root: string, current: Config) {
  // Replace the config atomically. Keep settings unrelated to this invocation.
  const path = destination(root, configFile)
  const temp = path + '.' + randomUUID()
  writeFileSync(temp, json(current), { flag: 'wx' })
  try {
    renameSync(temp, path)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

// Keep the package plan explicit without inventing separate blog/docs packages.
function withReader(names: string[]) {
  return names.some(isPreset) && !names.includes('markdown') ? [...names, 'markdown'] : names
}

function presetFiles(root: string, names: string[], settings: Config, remote?: Map<string, Uint8Array>): Files {
  const planned: Files = {}
  const remotePages = remote && [...remote.keys()].filter(file => file.startsWith('src/pages/')).map(file => file.slice(10))
  const exists = (file: string) => {
    if (remote) return remote.has(file)
    const stat = lstatSync(destination(root, file), { throwIfNoEntry: false })
    if (stat && !stat.isFile()) throw conflict(file)
    return !!stat
  }
  for (const name of names.filter(isPreset)) {
    const value = settings[name] as true | Record<string, unknown>
    const options = value === true ? {} : value
    const excluded = new Set(options.excludeTemplates as string[] | undefined)
    for (const [template, markup] of Object.entries(contentTemplates)) {
      if (!template.startsWith(name + '/') || (template.startsWith('blog/tags/') && !options.tags)) continue
      const file = 'src/pages/' + template
      const stem = template.slice(0, -5)
      const loader = ['ts', 'js', 'mjs'].map(ext => 'src/pages/' + stem + '.page.' + ext)
        .find(exists)
      const existing = exists(file)
      if (excluded.delete(template)) {
        if (existing && loader) continue
        throw issue('CONTENT_OWNER', 'scaffold', 'An excluded template requires its own page and loader.', { file })
      }
      if (loader) throw issue('CONTENT_OWNER', 'scaffold', `Cannot give ${name} ownership of a page with a loader.`, {
        file, related: [{ file: loader, message: 'Existing loader.' }],
        hint: `Keep the loader by including "${template}" in ${name}.excludeTemplates.`,
      })
      if (existing) continue
      checkRoute(root, stem, file, remotePages)
      planned[file] = markup
    }
    if (excluded.size) throw issue('CONTENT_CONFIG', 'config', `Unknown ${name} template ${[...excluded][0]}.`, { file: configFile })
    // Only seed missing default folders. A custom root always belongs to the project.
    const source = 'src/content/' + name
    if (options.source !== undefined && options.source !== source) continue
    if (remote?.has(source)) throw conflict(source)
    const dir = remote ? undefined : lstatSync(destination(root, source), { throwIfNoEntry: false })
    if (dir && !dir.isDirectory()) throw conflict(source)
    if (!dir && !(remote && [...remote.keys()].some(path => path.startsWith(source + '/')))) {
      if (name === 'blog' || options.navigation) planned[source + '/.gitkeep'] = ''
      else planned[source + '/getting-started.md'] = '# Getting started\n\nEdit this page to introduce your project.\n\n## Next steps\n\nAdd another Markdown file beside this one.\n'
    }
  }
  return planned
}

export function add(root: string, features: string[], dryRun = false, registry?: Extracted, installer?: Installer) {
  if (!features.length) throw issue('USAGE', 'scaffold', 'Usage: kiem add node | cloudflare | netlify | vercel | markdown | blog | docs | tailwind | motion')
  const current = config(root)
  const requested = uniqueFeatures(features, 'kiem add')
  const added = enable(current, requested)
  const templates = presetFiles(root, requested, current)
  const plan = featurePlan(root, withReader(requested), registry)
  const pending = plan.packageManager && prepareInstall(root, plan, registry)
  const files = [...(pending?.files ?? []), ...(added.length ? [configFile] : []), ...Object.keys(templates).sort()]
  const commit = () => {
    generate(root, templates, false)
    if (added.length) commitConfig(root, current)
  }
  if (!dryRun) {
    if (pending) pending.apply(commit, installer)
    else commit()
  }
  return { files, added, dryRun, ...plan, ...(pending && { installPackages: pending.requested }) }
}

export async function manageFeatures(
  root: string, command: 'update' | 'remove', features: string[], dryRun = false,
  registry?: Extracted, installer?: Installer,
) {
  const names = uniqueFeatures(features, 'kiem ' + command)
  if (!names.length) throw issue('USAGE', 'scaffold', 'Select one or more features.')
  const current = config(root)
  const before = json(current)
  const manifest = projectManifest(root)
  const selected = names.filter(name => {
    if (name === 'motion') return current.experimental?.motion === true
    if (isPreset(name)) return !!current[name]
    if (name === 'markdown' && (current.blog || current.docs)) return true
    const pkg = '@kiemlabs/' + name
    return current[name] === true || (command === 'update' &&
      (manifest.devDependencies?.[pkg] || manifest.dependencies?.[pkg]))
  })
  const requested = command === 'update' ? withReader(selected) : selected
  const plan = featurePlan(root, requested, registry)
  const removed = command === 'remove' ? selected : []
  const retained: string[] = []
  let pending: ReturnType<typeof prepareInstall>
  let blockers: import('./feature-use.js').Use[] = []
  if (removed.length) {
    for (const name of removed) {
      if (name === 'motion') delete current.experimental!.motion
      else delete current[name]
    }
    validateAdapters(current)
    const { inspectUses, removalBlockers } = await import('./feature-use.js')
    const usage = await inspectUses(root)
    // A replacement loader can keep using Markdown after the last implicit
    // provider is gone. Make that dependency explicit in the remaining config.
    if (removed.some(isPreset) && !removed.includes('markdown') && !current.blog && !current.docs && usage.uses.markdown.length)
      current.markdown = true
    blockers = removalBlockers(usage, removed, current)
    if (blockers.length && !dryRun) {
      const first = blockers[0]
      throw issue('INTEGRATION_IN_USE', 'scaffold', 'Cannot remove a feature still in use (' + first.reason + ').', {
        file: first.file, route: first.route, line: first.line,
        hint: 'Migrate the affected sources or settings first. Run the same command with --dry-run for all blockers.',
        related: blockers.slice(1).map(({ file, line, reason }) => ({ file, line, message: reason })),
      })
    }
    if (json(config(root)) !== before)
      throw issue('CONFIG_CHANGED', 'scaffold', 'Configuration changed during inspection.', { file: configFile })
    const removal = prepareRemoval(root, plan, usage.shared)
    pending = removal.pending
    retained.push(...removal.retained)
  } else if (command === 'update' && plan.packageManager) {
    pending = prepareInstall(root, plan, registry, true)
  }
  const files = [...(pending?.files ?? []), ...(removed.length ? [configFile] : [])]
  const changes = [...new Set([...names, ...requested])].map(feature => {
    const spec = '@kiemlabs/' + feature
    const install = command === 'update' && pending?.requested.find(p => p.startsWith(spec + '@'))
    const steps: string[] = []
    if (install) steps.push('Install ' + install + '.')
    if (removed.includes(feature)) {
      steps.push('Disable ' + (feature === 'motion' ? 'experimental.motion' : feature) + ' in kiem.config.json.')
      if (isPreset(feature)) steps.push(removed.includes('markdown') ? 'Keep the source files.' : 'Keep the source files and shared Markdown package.')
      if (feature === 'tailwind') steps.push('Check utility classes after removing the generated stylesheet.')
      if (feature === 'node' || feature === 'cloudflare') steps.push('Check request routes and actions.')
      if (pending?.requested.includes(spec)) steps.push('Remove ' + spec + ' from devDependencies.')
      if (retained.includes(spec)) steps.push('Keep the shared or custom dependency ' + spec + '.')
    }
    return { feature, steps }
  })
  if (!dryRun) {
    const commit = () => { if (removed.length) commitConfig(root, current) }
    if (pending) pending.apply(commit, installer)
    else commit()
  }
  return {
    dryRun, changes, files, blockers, retained, packageManager: plan.packageManager,
    ...(command === 'remove' ? { removed } : { updated: changes.filter(c => c.steps.length).map(c => c.feature) }),
  }
}

function loader(param?: string) {
  if (!param) return 'export function load() {\n  return {}\n}\n'
  return `export function paths() {
  return [{ ${param}: 'hello' }]
}

export function load({ params }: { params: { ${param}: string } }) {
  return { title: params.${param} }
}
`
}

function checkRoute(root: string, name: string, file: string, pages?: string[]) {
  const route = routePattern(name)
  const identity = routeIdentity(route)
  for (const existing of pages ?? projectFiles(destination(root, 'src/pages'))) {
    if (!isPageFile(existing) && !isEndpointFile(existing)) continue
    const stem = existing.slice(0, existing.lastIndexOf('.'))
    if (routeIdentity(routePattern(stem)) !== identity) continue
    throw issue('DUPLICATE_ROUTE', 'scaffold', `Duplicate route ${route}.`, {
      file, route, related: [{ file: 'src/pages/' + existing, message: 'This file already handles the same route.' }],
      hint: 'Choose a different URL. A trailing index, letter case or a different parameter name cannot distinguish routes.',
    })
  }
}

export function make(root: string, kind: string, name: string, dryRun = false) {
  if (!name) throw issue('USAGE', 'scaffold', 'Usage: kiem make <page|loader|component|layout|api|action> <name>')
  if (kind === 'component' || kind === 'layout') {
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name))
      throw issue('INVALID_COMPONENT_NAME', 'scaffold', `Use a PascalCase ${kind} name.`, {
        hint: `Try "kiem make ${kind} ${kind === 'layout' ? 'Shell' : 'Card'}".`,
      })
    const file = `src/${kind}s/${name}.kiem`
    const other = `src/${kind === 'layout' ? 'components' : 'layouts'}/${name}.kiem`
    if (existsSync(destination(root, other))) throw issue('DUPLICATE_COMPONENT', 'scaffold', `${name} is already defined by ${other}`, {
      file: other, hint: 'Choose a unique name. Components and layouts share names.',
    })
    const markup = kind === 'component' ? '<div>\n  <slot />\n</div>\n' : `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ props.title }}</title>
  </head>
  <body>
    <main>
      <slot />
    </main>
  </body>
</html>
`
    return generate(root, { [file]: markup }, dryRun)
  }
  if (kind !== 'page' && kind !== 'loader' && kind !== 'api' && kind !== 'action') {
    const suggestion = suggest(kind, ['page', 'loader', 'component', 'layout', 'api', 'action'])
    throw issue('UNKNOWN_GENERATOR', 'scaffold', `Unknown generator "${kind}".`, {
      suggestion,
      hint: suggestion ? `Did you mean "kiem make ${suggestion}"?` : 'Choose page, loader, component, layout, api or action.',
    })
  }
  const segments = name.split('/')
  const leaf = segments.pop()!
  const param = /^\[([a-zA-Z][a-zA-Z0-9_]*)\]$/.exec(leaf)?.[1]
  const valid = (segment: string) => /^[\p{L}\p{N}_-]+$/u.test(segment)
  if (
    !segments.every(valid) ||
    (!valid(leaf) && !param) ||
    param === 'constructor' ||
    param === 'prototype'
  ) {
    throw issue('INVALID_ROUTE', 'scaffold', 'Use a relative route name.', {
      hint: `Try "kiem make ${kind} hello" or "kiem make ${kind} 'blog/[slug]'".`,
    })
  }
  if (kind === 'api' && !name.startsWith('api/')) name = 'api/' + name
  const prefix = 'src/pages/' + name
  const sidecar = prefix + '.page.ts'
  const existing = (suffix: string) => existsSync(destination(root, prefix + suffix))
  const existingLoader = ['.page.ts', '.page.js', '.page.mjs'].find(existing)
  if (kind === 'api') {
    const other = ['.ts', '.js', '.mjs', '.kiem', '.html', '.md'].find(existing)
    if (other) throw conflict(prefix + other, 'Route')
    checkRoute(root, name, prefix + '.ts')
    return generate(root, { [prefix + '.ts']: `export function GET() {
  return Response.json({ ok: true })
}
` }, dryRun)
  }
  if (kind === 'action') {
    if (existingLoader) throw conflict(prefix + existingLoader, 'Loader')
    if (!['.kiem', '.html'].some(existing))
      throw issue('MISSING_PAGE', 'scaffold', 'A form action needs a matching page.', {
        file: prefix + '.kiem', hint: `Run "kiem make page ${name}" first.`,
      })
    return generate(root, { [sidecar]: `import type { RequestContext } from 'kiem/types'

${param ? loader(param) + '\n' : ''}export async function POST({ request }: RequestContext) {
  const data = await request.formData()
  const email = data.get('email')
  if (typeof email !== 'string' || !email.trim()) return new Response('Email required', { status: 422 })
  // Add your application logic here before returning a response.
  return new Response('Form received')
}
` }, dryRun)
  }
  if (kind === 'loader') {
    if (existingLoader) throw conflict(prefix + existingLoader, 'Loader')
    return generate(root, { [sidecar]: loader(param) }, dryRun)
  }
  const existingPage = ['.kiem', '.html', '.md'].find(existing)
  if (existingPage) throw conflict(prefix + existingPage, 'Page')
  checkRoute(root, name, prefix + '.kiem')
  const title = param ? '{{ title }}' : leaf[0].toUpperCase() + leaf.slice(1).replace(/[-_]/g, ' ')
  const files: Files = {
    [prefix + '.kiem']: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
    </main>
  </body>
</html>
`,
  }
  if (param && !existingLoader) files[sidecar] = loader(param)
  return generate(root, files, dryRun)
}

export function validateProjectName(root: string, name: string) {
  if (!name || !/^[a-z0-9][a-z0-9_-]*$/.test(name))
    throw issue('INVALID_PROJECT_NAME', 'scaffold', 'Choose a directory name like my-site.', {
      hint: 'Start with a lowercase letter or digit and use only lowercase letters, digits, hyphens and underscores.',
    })
  const project = destination(root, name)
  if (existsSync(project)) throw issue('ALREADY_EXISTS', 'scaffold', `Directory already exists: ${name}`, {
    file: name, hint: 'Choose a new directory name so the existing project stays intact.',
  })
  return name
}

type TemplateOptions = { template?: string; features?: string[]; agents?: string[] }

// Apply the same plan to built-in and GitHub starters before any writes.
// Preserve existing instructions and client settings byte for byte. Never
// parse and reserialize unrelated entries, comments, credentials or user TOML.
export function addAgentFiles(files: Files, name: string, selected: string[] = []) {
  if (!selected.length) return {}
  const agents = agentFiles(name, selected)
  const normalize = (path: string) => path.normalize('NFKC').toLowerCase()
  for (const { file, content } of agents) {
    const target = normalize(file)
    for (const path of Object.keys(files)) {
      const current = normalize(path)
      if (path === file && files[path].toString() === content) continue
      if (current === target && target.endsWith('.json')) {
        try {
          JSON.parse(files[path].toString())
        } catch {
          throw issue('INVALID_CONFIG_JSON', 'config', 'Existing MCP settings are not plain JSON.', {
            file, hint: 'Review the file with your client. Kiem leaves malformed settings and JSON with comments untouched.',
          })
        }
      }
      if (current === target || current.startsWith(target + '/') || target.startsWith(current + '/'))
        throw issue('ALREADY_EXISTS', 'scaffold', 'Agent setup conflicts with a template file.', {
          file, hint: 'Skip this option. Check the existing instructions or configuration for errors and merge by hand.',
        })
    }
  }
  for (const { file, content } of agents) files[file] ??= content
  return { agents }
}

export function templateOptions(options: TemplateOptions) {
  const template = options.template ?? 'minimal'
  if (!templatesList.includes(template)) {
    const suggestion = suggest(template, templatesList)
    throw issue('UNKNOWN_TEMPLATE', 'scaffold', `Unknown template "${template}".`, {
      suggestion,
      hint: suggestion ? `Did you mean "--template ${suggestion}"?` : 'Choose --template minimal or --template demo.',
    })
  }
  const features = uniqueFeatures(options.features ?? [], '--add')
  validateAdapters(Object.fromEntries(features.map(name => [name, true])))
  return { template, features }
}

export function create(root: string, name: string, dryRun = false, options: TemplateOptions = {}, registry?: Extracted) {
  validateProjectName(root, name)
  const { template, features } = templateOptions(options)
  const { files, plan } = projectDefaults(root, name, features, registry)
  if (features.length) {
    const settings: Config = {}
    enable(settings, features)
    files[name + '/' + configFile] = json(settings)
    for (const [file, input] of Object.entries(presetFiles(join(root, name), features, settings)))
      files[name + '/' + file] = input
  }
  for (const file of templates[template]) {
    files[name + '/' + file] = readFileSync(join(framework, 'templates', template, file))
  }
  const setup = addAgentFiles(files, name, options.agents)
  return { ...generate(root, files, dryRun), name, template, features, ...plan, ...setup }
}

function projectDefaults(root: string, name: string, features: string[], registry?: Extracted) {
  const plan = featurePlan(join(root, name), withReader(features), registry)
  const pkg = JSON.parse(readFileSync(join(framework, 'package.json'), 'utf8'))
  const local = existsSync(join(framework, 'src', 'scaffold.ts'))
  // npm resolves relative dependencies against the physical path (e.g. /private/var on macOS).
  const dependency = local
    ? 'file:' +
      relative(join(realpathSync(root), name), framework)
        .split(sep)
        .join('/')
    : 'npm:' + pkg.name + '@' + pkg.version
  const files: Files = {
    [name + '/package.json']: json({
      name,
      private: true,
      type: 'module',
      scripts: {
        dev: 'kiem dev',
        build: 'kiem build',
        check: 'kiem check',
        preview: 'kiem preview',
        kiem: 'kiem',
      },
      devDependencies: { kiem: dependency, ...featureDependencies(plan, dependency) },
    }),
    [name + '/.gitignore']: 'node_modules/\n.kiem/\ndist/\n.env*\n*.log\n',
  }
  if (process.versions.deno) {
    // Deno links local file: dependencies without creating node_modules/.bin/kiem.
    // Invoke Deno explicitly so an installed Node cannot take over a task.
    const run = 'deno run --allow-read --allow-write --allow-env --allow-ffi'
    const bin = './node_modules/kiem/bin/kiem.mjs'
    // Vite probes both wildcard addresses for port conflicts before binding loopback.
    const dev = run + " '--allow-net=127.0.0.1,localhost,0.0.0.0,[::]' --allow-sys " + bin
    files[name + '/deno.json'] = json({
      nodeModulesDir: 'manual',
      tasks: {
        kiem: run + ' ' + bin,
        dev: dev + ' dev',
        build: 'deno task kiem build',
        check: 'deno task kiem check',
        preview: run + ' --allow-net=127.0.0.1,localhost --allow-sys ' + bin + ' preview',
      },
    })
  }
  return { files, plan }
}

// A starter supplies source, never the installer, package manager or task definitions.
// A project with other dependencies needs a full clone and a manual dependency review.
function checkStarterManifest(bytes: Uint8Array) {
  try {
    const pkg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
    const allowed = new Set(['kiem', ...featuresList.filter(f => f !== 'motion' && !isPreset(f)).map(f => '@kiemlabs/' + f)])
    if (record(pkg) && !Object.hasOwn(pkg, 'workspaces') &&
        ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].every(field =>
          pkg[field] === undefined || (record(pkg[field]) && Object.keys(pkg[field]).every(key => allowed.has(key))))) return
  } catch { /* Do not print untrusted manifest contents. */ }
  throw issue('UNSUPPORTED_TEMPLATE', 'scaffold', 'Expected a single project with only official Kiem dependencies.', {
    file: 'package.json', hint: 'Clone this repository separately to review its dependencies and scripts.',
  })
}

export async function createGithubSite(
  root: string, name: string, template: string, additions: string[], dryRun: boolean, request = fetch, agents?: string[],
) {
  validateProjectName(root, name)
  const { fetchGithubTemplate } = await import('./github-template.js')
  const { repository, revision, files: source } = await fetchGithubTemplate(template, request)
  const manifest = source.get('package.json')
  if (manifest) checkStarterManifest(manifest)
  if (![...source.keys()].some(path => path.startsWith('src/pages/') && isPageFile(path)))
    throw issue('UNSUPPORTED_TEMPLATE', 'scaffold', 'No Kiem pages found in the repository.', {
      hint: 'Choose a repository with a page in src/pages at its root.',
    })

  const configBytes = source.get(configFile)
  const settings = configBytes ? parseConfig(Buffer.from(configBytes).toString('utf8')) : {}
  enable(settings, uniqueFeatures(additions, '--add'))
  cloudflareBindings(settings)
  redirectConfig(settings)
  const features = featuresList.filter(f =>
    isPreset(f) ? !!settings[f] : (f === 'motion' ? settings.experimental : settings)?.[f] === true)
  const { files, plan } = projectDefaults(root, name, features)
  for (const [path, bytes] of source) {
    if (path === 'package.json' || path === '.gitignore' || path === configFile) continue
    files[name + '/' + path] = Buffer.from(bytes)
  }
  for (const [file, input] of Object.entries(presetFiles(join(root, name), features, settings, source)))
    files[name + '/' + file] = input
  if (configBytes || features.length) files[name + '/' + configFile] = json(settings)

  const setup = addAgentFiles(files, name, agents)

  // A slow download or a failed write must never expose a partial project.
  validateProjectName(root, name)
  const result = generate(root, files, true)
  if (!dryRun) {
    const staging = mkdtempSync(join(root, '.kiem-create-'))
    try {
      generate(staging, files, false)
      validateProjectName(root, name)
      renameSync(join(staging, name), join(root, name))
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  }
  return { ...result, dryRun, name, template, features, ...plan, ...setup, source: { repository, revision } }
}

/** An explicit production origin opts a project into static discovery files. */
export function readSite(root: string): string | undefined {
  const value = config(root).site
  if (value === undefined) return
  const url = typeof value === 'string' && URL.parse(value)
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash)
    throw issue('INVALID_SITE', 'config', 'site must be an HTTP(S) origin, e.g. https://example.com', {
      file: configFile, hint: 'Use the origin only. Remove any path, query, fragment and credentials.',
    })
  return url.origin
}
