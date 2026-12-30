import { docsTemplates } from './content-bindings.js'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readCollection, type Collection } from './content-files.js'
import { issue } from './diagnostic.js'
import { linkFor, type Provider } from './publication.js'

type Topic = Awaited<ReturnType<typeof readCollection>>[number]
const { index, detail } = docsTemplates

function invalid(message: string): never {
  throw issue('INVALID_DOCS_CONFIG', 'config', message, { file: 'kiem.config.json' })
}

function record(input: unknown, key: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid(`Expected docs.${key} to be an object.`)
  return input as Record<string, unknown>
}

// A fence can only name a declared snippet. Check each segment before reading
// the file so even a symlinked ancestor cannot expose an out-of-project file.
function readSnippets(root: string, input: unknown = {}) {
  const snippets: Record<string, string> = Object.create(null)
  const files: Record<string, string> = Object.create(null)
  for (const [name, file] of Object.entries(record(input, 'snippets'))) {
    if (!name.trim() || typeof file !== 'string' || /[\\:\x00-\x1f]|^(?:dist|node_modules)\//i.test(file))
      invalid(`Use a project-relative file for docs.snippets.${name}.`)
    let path = root
    const parts = file.split('/')
    for (const [i, part] of parts.entries()) {
      if (!part || part.startsWith('.')) invalid(`Invalid snippet path "${file}" for @${name}.`)
      path = join(path, part)
      const stat = lstatSync(path, { throwIfNoEntry: false })
      if (i === parts.length - 1 ? !stat?.isFile() : !stat?.isDirectory())
        invalid(`Expected a regular file inside the project at "${file}" for @${name}.`)
    }
    snippets[name] = readFileSync(path, 'utf8')
    files[name] = file
  }
  return { snippets, files }
}

// Navigation contains stable document IDs. An explicitly placed draft does
// not produce an empty group or change a published neighbour's pager.
function groupsFor(topics: Topic[], known: Set<string>, input: unknown, title: string) {
  if (input === undefined) return topics.length ? [{ title, topics }] : []
  const byId = new Map(topics.map(topic => [topic.doc.id, topic]))
  const placed = new Map<string, string>()
  const groups = []
  for (const [name, ids] of Object.entries(record(input, 'navigation'))) {
    if (!name.trim() || !Array.isArray(ids)) invalid(`Expected an array of IDs in docs.navigation.${name}.`)
    const selected = []
    for (const [i, id] of ids.entries()) {
      const field = `docs.navigation.${name}[${i}]`
      if (typeof id !== 'string') invalid(`Expected a document ID at ${field}.`)
      if (!known.has(id)) invalid(`Unknown document "${id}" at ${field}.`)
      if (placed.has(id)) invalid(`Duplicate document "${id}" at ${field} and ${placed.get(id)}.`)
      placed.set(id, field)
      const topic = byId.get(id)
      if (topic) selected.push(topic)
    }
    if (selected.length) groups.push({ title: name, topics: selected })
  }
  for (const { doc } of topics) {
    if (!placed.has(doc.id)) throw issue('DOCS_UNPLACED_TOPIC', 'project', `Add "${doc.id}" to docs.navigation.`, {
      file: doc.source, related: [{ file: 'kiem.config.json', message: 'Navigation declared here.' }],
    })
  }
  return groups
}

export async function docsProvider(
  root: string, config: true | Record<string, unknown>, site?: string, slash?: 'always' | 'never' | 'ignore', collection?: Collection,
): Promise<Provider> {
  const local = collection?.local
  const options = config === true ? {} : config
  const { base = '/docs', source = 'src/content/docs', title: fallbackTitle = 'Documentation' } = options
  const version = options.version ?? null
  if (version !== null && (typeof version !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(version)))
    invalid('Use one fixed documentation version for this source directory.')
  const fields = options.fields ?? []
  if (!Array.isArray(fields) || fields.some(field => typeof field !== 'string' || !/^[a-zA-Z][\w-]*$/.test(field) ||
      ['constructor', 'prototype'].includes(field))) invalid('List public metadata keys under docs.fields.')
  const allowed = ['fields', 'version', 'base', 'source', 'title', 'navigation', 'snippets', 'search', 'llms', 'excludeTemplates']
  for (const key of Object.keys(options)) if (!allowed.includes(key)) invalid(`Unknown option docs.${key}.`)
  if (typeof fallbackTitle !== 'string' || !fallbackTitle.trim() || typeof source !== 'string' || typeof base !== 'string')
    invalid('Use strings for docs.title, docs.source and docs.base.')
  const title = local?.title ?? fallbackTitle
  for (const key of ['search', 'llms']) {
    if (options[key] !== undefined && typeof options[key] !== 'boolean') invalid(`Use true or false for docs.${key}.`)
  }
  const { snippets, files } = readSnippets(root, options.snippets)
  const known = new Set<string>()
  const topics = await readCollection(root, source, base, 'docs', slash, { collection, snippets, knownIds: known })
  const groups = groupsFor(topics, known, options.navigation, title)
  const ordered = groups.flatMap(group => group.topics)
  const sources = [...new Set([...ordered.flatMap(topic => topic.sources), ...Object.values(files)])]
  const summaries = groups.flatMap(group => group.topics.map(({ doc, href }) => ({
    id: doc.id, slug: doc.slug, title: doc.title, summary: doc.summary, href, group: group.title, current: null,
    ...(fields.length && { metadata: Object.fromEntries(fields.map(key => [key, doc.metadata[key] ?? null])) }),
  })))
  const pages = new Map(summaries.map(summary => [summary.id, summary]))
  const navigation = (active?: string) => groups.map(group => ({
    title: group.title,
    pages: group.topics.map(({ doc }) => {
      const summary = pages.get(doc.id)!
      return doc.id === active ? { ...summary, current: 'page' } : summary
    }),
  }))
  const meta = (title: string, href: string, description = '') =>
    ({ title, description, socialImage: null, graph: null, noindex: false, rss: null, canonical: site ? new URL(href, site).href : null })
  const defaultSearch = base.replace(/\/$/, '') + '/search.json'
  const searchPath = local?.output('search', defaultSearch) ?? defaultSearch
  const search = options.search ? { href: linkFor(searchPath, 'never') } : null
  const entries: Provider['entries'] = [{
    template: index, edition: { sourceSet: 'docs-index', id: 'index', locale: local?.locale ?? null, version },
    path: local?.index ?? base, params: {}, sources,
    data: { meta: meta(title, linkFor(local?.index ?? base, slash)), navigation: navigation(), pages: summaries, search },
  }]
  const records = []
  for (const [i, { doc, path, href }] of ordered.entries()) {
    const edition = { sourceSet: 'docs', id: doc.id, locale: doc.locale, version }
    const headings = doc.headings.filter(heading => heading.depth > 1)
    // A subsection belongs to its containing H2 in the versioned docs index.
    // Keep the entire outline for templates that link to deeper headings.
    const sections = headings.filter(heading => heading.depth === 2).map(({ id, title, anchor, start }, j, all) => {
      const end = all[j + 1]?.start ?? doc.raw.length
      const inside = (item: { start: number }) => item.start >= start && item.start < end
      const examples = doc.snippets.filter(inside).map(({ name }) => name)
      const dependencies = [doc.source, ...examples.map(name => files[name])]
      return {
        id, title, anchor, edition, start, end, links: doc.links.filter(inside).map(link => link.href),
        dependencies, examples, search: { title, topic: doc.title, href: href + anchor },
      }
    })
    const page = { ...summaries[i], headings, sections, body: doc.body }
    entries.push({
      template: detail, document: doc, edition, params: { topic: doc.slug }, path,
      sources: [doc.source, ...sources.filter(file => file !== doc.source)],
      data: {
        meta: meta(doc.title, href, doc.summary), page, navigation: navigation(doc.id),
        previous: summaries[i - 1] ?? null, next: summaries[i + 1] ?? null,
      },
    })
    if (search) records.push({ title: doc.title, summary: doc.summary, href, sections: sections.map(s => s.search) })
  }
  // Serialize only explicitly public fields, never internal dependencies or
  // raw frontmatter. The text body already has resolved links and examples.
  const artifacts: NonNullable<Provider['artifacts']> = []
  if (search) artifacts.push({
    path: searchPath, mediaType: 'application/json', content: JSON.stringify(records) + '\n', sources, owner: 'docs', edition: entries[0].edition,
  })
  if (options.llms) {
    const link = (href: string) => site ? new URL(href, site).href : href
    const list = summaries.map(page => `- [${page.title}](${link(page.href)}): ${page.summary}`)
    const full = ordered.map(({ doc }) => `# ${doc.title}\n\n${doc.content.trimEnd()}`)
    artifacts.push(
      { path: local?.output('llms', local.prefix + '/llms.txt') ?? '/llms.txt', mediaType: 'text/plain', content: `# ${title}\n\n${list.join('\n')}\n`, sources, owner: 'docs', edition: entries[0].edition },
      { path: local?.output('llmsFull', local.prefix + '/llms-full.txt') ?? '/llms-full.txt', mediaType: 'text/plain', content: full.join('\n\n') + '\n', sources, owner: 'docs', edition: entries[0].edition },
    )
  }
  return { templates: [index, detail], entries, artifacts }
}
