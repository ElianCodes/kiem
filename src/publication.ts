import { isPathSegment } from './path-segments.js'
import { issue } from './diagnostic.js'
import { pageURL, type RedirectConfig } from './redirects.js'
import type { Data, Params } from './route.js'

export interface EditionKey {
  sourceSet: string
  id: string
  locale: string | null
  version: string | null
}

export interface PublicationEntry {
  template: string
  edition: EditionKey
  params: Params
  /** Decoded, project-absolute path with no trailing slash. */
  path: string
  sources: string[]
  data: Data
  draft?: boolean
  document?: import('./document.js').MarkdownDocument
}

export function editionKey(edition: EditionKey) {
  return JSON.stringify([edition.sourceSet, edition.id, edition.locale, edition.version])
}

// Only the locale varies inside a translation group.
export function translationGroup(template: string, edition: EditionKey) {
  return JSON.stringify([template, edition.sourceSet, edition.id, edition.version])
}

export interface Artifact {
  /** Exact page or aggregate edition that owns this public output. */
  edition: EditionKey
  owner: string
  path: string
  sources: string[]
  mediaType: string
  content: string
}

export interface Provider {
  templates: string[]
  entries: PublicationEntry[]
  artifacts?: Artifact[]
}

export interface Binding {
  readonly routeId: string
  readonly edition?: Readonly<EditionKey>
  readonly params: Readonly<Params>
  readonly path: string
  readonly href: string
  readonly output: string
  readonly template: string
  readonly sources: readonly string[]
  readonly data?: Readonly<Data>
  readonly document?: import('./document.js').MarkdownDocument
}

export function linkFor(path: string, slash?: RedirectConfig['trailingSlash']) {
  return pageURL(path.split('/').map(encodeURIComponent).join('/'), slash)
}

export function bind(template: string, path: string, params: Params, slash?: RedirectConfig['trailingSlash'],
  entry?: PublicationEntry, errorPage = false): Binding {
  const sources = entry?.sources ?? [template]
  return Object.freeze({
    routeId: template.replace(/^src\/pages\//, '').replace(/\.[^.]+$/, ''),
    template, path, href: linkFor(path, slash),
    output: errorPage ? path + '.html' : (path === '/' ? '' : path) + '/index.html',
    params: Object.freeze({ ...params }), sources: Object.freeze([...sources]),
    ...(entry && { document: entry.document, edition: Object.freeze({ ...entry.edition }), data: Object.freeze({ ...entry.data }) }),
  })
}

// Build a fresh index for each discovery. This is internal to the static renderer.
// No application loader or mutable global cache participates in planning.
export function planPublication(providers: Provider[], slash?: RedirectConfig['trailingSlash']) {
  const templates = new Map<string, Binding[]>()
  const editions = new Map<string, string>()
  const paths = new Map<string, string>()
  const groups = new Map<string, Binding[]>()
  for (const provider of providers) {
    for (const template of provider.templates) {
      const file = 'src/pages/' + template
      if (templates.has(file))
        throw issue('CONTENT_OWNER', 'config', 'Two providers claim the same template.', { file })
      templates.set(file, [])
    }
    for (const entry of provider.entries) {
      const { edition, params, path, draft } = entry
      const file = 'src/pages/' + entry.template
      const source = entry.sources[0] ?? file
      if (!provider.templates.includes(entry.template))
        throw issue('CONTENT_OWNER', 'project', 'No provider owns this template.', { file })
      const key = editionKey(edition)
      const first = editions.get(key)
      if (first) throw issue('CONTENT_DUPLICATE_EDITION', 'project', 'Duplicate edition ' + key, {
        file: source, edition, route: path, related: [{ file: first, message: 'First edition.' }],
        hint: 'Use one source per document ID, locale and version.',
      })
      editions.set(key, source)
      if (draft) continue
      if (path !== '/' && (!path.startsWith('/') || !path.slice(1).split('/').every(isPathSegment)))
        throw issue('CONTENT_PATH', 'project', 'Invalid public path ' + path, { file: source })
      const canonical = path.toLowerCase()
      const previous = paths.get(canonical)
      if (previous) throw issue('DUPLICATE_OUTPUT', 'project', 'Duplicate output ' + path, {
        file: source, route: path, related: [{ file: previous, message: 'First output.' }],
      })
      paths.set(canonical, source)
      const binding = bind(file, path, params, slash, entry)
      templates.get(file)!.push(binding)
      const groupKey = translationGroup(file, edition)
      const siblings = groups.get(groupKey) ?? []
      siblings.push(binding)
      groups.set(groupKey, siblings)
    }
  }
  for (const bindings of templates.values()) Object.freeze(bindings)
  for (const siblings of groups.values()) Object.freeze(siblings)
  return {
    templates,
    translations(binding: Binding): readonly Binding[] {
      return binding.edition ? groups.get(translationGroup(binding.template, binding.edition)) ?? [] : []
    },
  }
}
