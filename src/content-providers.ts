import { posix } from 'node:path'
import { issue } from './diagnostic.js'
import { docsProvider } from './docs-provider.js'
import { blogProvider } from './blog-provider.js'
import type { Artifact, Provider, PublicationEntry } from './publication.js'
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
    const provider = await (name === 'blog' ? blogProvider : docsProvider)(root, settings, site, config.trailingSlash)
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
  return { providers, overrides }
}

export function collectArtifacts(providers: Provider[], publicFiles: Iterable<string>, pages: string[], site?: string) {
  const owners = new Map<string, string>()
  const results = new Map<string, Artifact>()
  for (const file of publicFiles) owners.set('/' + file.toLowerCase(), 'public/' + file)
  for (const file of pages) owners.set(file.toLowerCase(), file)
  for (const file of ['/_redirects', '/_headers', ...(site ? ['/sitemap.xml', '/robots.txt'] : [])])
    owners.set(file, 'kiem.config.json')
  for (const item of providers.flatMap(p => p.artifacts ?? [])) {
    const { path, owner, sources } = item
    const key = path.toLowerCase()
    const source = sources[0] ?? 'kiem.config.json'
    if (key.startsWith('/_kiem/') || !/^\/[^/]+(?:\/[^/]+)*$/.test(path) ||
        /[\\?#%:\x00-\x1f]/.test(path) || path.split('/').some(s => s.startsWith('.')))
      throw issue('CONTENT_ARTIFACT_PATH', 'config', 'Invalid generated output path.', { file: source })
    const conflict = owners.get(key)
    if (conflict) throw issue('CONTENT_ARTIFACT_CONFLICT', 'project', owner + ' cannot write ' + path + '.', {
      file: source, related: [{ file: conflict, message: 'Already owns this output.' }],
      hint: 'Move one output or turn off the duplicate export.',
    })
    owners.set(key, source)
    results.set(path, item)
  }
  return results
}
