import { localEdition } from './locales.js'
import { connectEditions, editionAliases } from './localized-content.js'
import { posix } from 'node:path'
import { issue } from './diagnostic.js'
import { docsProvider } from './docs-provider.js'
import { blogProvider } from './blog-provider.js'
import { editionKey, type Artifact, type Provider, type PublicationEntry } from './publication.js'
import type { ProjectConfig } from './route.js'

type Preset = 'blog' | 'docs'
function invalid(message: string): never {
  throw issue('CONTENT_CONFIG', 'config', message, { file: 'kiem.config.json' })
}

export function sourceRoots(config: ProjectConfig) {
  const sources: string[] = []
  for (const name of ['blog', 'docs'] as const) {
    const settings = config[name]
    if (!settings) continue
    const raw = typeof settings === 'object' && typeof settings.source === 'string' ? settings.source : 'src/content/' + name
    const source = posix.normalize(raw).replace(/\/$/, '')
    if (sources.some(p => p === source || p.startsWith(source + '/') || source.startsWith(p + '/')))
      invalid('Blog and docs sources overlap. Give each directory one owner.')
    sources.push(source)
  }
  return sources
}

export async function contentProviders(root: string, config: ProjectConfig, site?: string) {
  sourceRoots(config)
  const providers: Provider[] = []
  const overrides: PublicationEntry[] = []
  for (const name of ['blog', 'docs'] as Preset[]) {
    const settings = config[name]
    if (!settings) continue
    const build = name === 'blog' ? blogProvider : docsProvider
    const options = settings === true ? {} : settings
    let provider: Provider
    if (config.i18n) {
      const cache = new Map<string, import('./document.js').MarkdownDocument>()
      provider = { templates: [], entries: [], artifacts: [] }
      for (const locale of config.i18n.locales) {
        const local = localEdition(config.i18n, locale, name, String(options.base ?? '/' + name))
        const localized = await build(root, { ...options, base: local.base }, site, config.trailingSlash, { local, cache })
        provider.templates = localized.templates
        // Keep ownership even when the last published edition is withdrawn,
        // but do not advertise empty indexes, switches, feeds or search files.
        if (!localized.entries.some(e => e.document && !e.draft)) continue
        provider.entries.push(...localized.entries)
        provider.artifacts!.push(...localized.artifacts ?? [])
      }
      connectEditions(config.i18n, name, options, provider, config.trailingSlash)
    } else provider = await build(root, settings, site, config.trailingSlash)
    const excluded = new Set(settings === true ? [] : settings.excludeTemplates as string[] | undefined)
    for (const template of excluded)
      if (!provider.templates.includes(template)) invalid('Unknown ' + name + ' template ' + template + '.')
    overrides.push(...provider.entries.filter(entry => excluded.has(entry.template)))
    providers.push({
      templates: provider.templates.filter(t => !excluded.has(t)),
      entries: provider.entries.filter(entry => !excluded.has(entry.template)),
      artifacts: provider.artifacts,
    })
  }
  const aliases = config.i18n ? editionAliases(providers, config.trailingSlash) : []
  return { providers, overrides, aliases }
}

// A file cannot also contain another output. Only inspect complete path
// segments, so /feed and /feeds remain independent.
export function* fileDirectoryConflicts(files: ReadonlyMap<string, unknown>) {
  for (const path of files.keys()) {
    for (let i = path.indexOf('/', 1); i >= 0; i = path.indexOf('/', i + 1)) {
      const directory = path.slice(0, i)
      if (files.has(directory)) yield { path, directory }
    }
  }
}

export function collectArtifacts(providers: Provider[], publicFiles: Iterable<string>, pages: string[], site?: string,
  replacements: PublicationEntry[] = []) {
  const owners = new Map<string, string>()
  const results = new Map<string, Artifact>()
  const generated = new Map<string, Artifact>()
  if (!providers.some(p => p.artifacts?.length)) return results
  function conflict(item: Artifact, existing: string): never {
    throw issue('CONTENT_ARTIFACT_CONFLICT', 'project', item.owner + ' cannot write ' + item.path + '.', {
      file: item.sources[0] ?? 'kiem.config.json', related: [{ file: existing, message: 'Conflicting output.' }],
      hint: 'Move one output or turn off the duplicate export.',
    })
  }
  for (const file of publicFiles) owners.set('/' + file.toLowerCase(), 'public/' + file)
  for (const file of pages) owners.set(file.toLowerCase(), file)
  for (const file of ['/_redirects', '/_headers', ...(site ? ['/sitemap.xml', '/robots.txt'] : [])])
    owners.set(file, 'kiem.config.json')
  // Check the whole identity, not just the logical ID. A live translation
  // or pinned release must never authorize a draft or withdrawn sibling.
  const editions = new Set([...providers.flatMap(p => p.entries), ...replacements]
    .filter(entry => !entry.draft).map(entry => editionKey(entry.edition)))
  for (const item of providers.flatMap(p => p.artifacts ?? [])) {
    if (!editions.has(editionKey(item.edition)))
      throw issue('CONTENT_ARTIFACT_EDITION', 'project', 'Output has no published owner for this locale and version.', {
        file: item.sources[0] ?? 'kiem.config.json', hint: 'Remove the export or publish its exact edition.',
      })
    const { path, sources } = item
    const key = path.toLowerCase()
    const source = sources[0] ?? 'kiem.config.json'
    if (key.startsWith('/_kiem/') || !/^\/[^/]+(?:\/[^/]+)*$/.test(path) ||
        /[\\?#%:\x00-\x1f]/.test(path) || path.split('/').some(s => s.startsWith('.')))
      throw issue('CONTENT_ARTIFACT_PATH', 'config', 'Invalid generated output path.', { file: source })
    const existing = owners.get(key)
    if (existing) conflict(item, existing)
    owners.set(key, source)
    generated.set(key, item)
    results.set(path, item)
  }
  for (const { path, directory } of fileDirectoryConflicts(owners)) {
    const child = generated.get(path)
    if (child) conflict(child, owners.get(directory)!)
    const parent = generated.get(directory)
    if (parent) conflict(parent, owners.get(path)!)
  }
  return results
}
