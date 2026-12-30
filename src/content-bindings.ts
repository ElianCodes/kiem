import { issue, suggest, type Diagnostic } from './diagnostic.js'
import type { ProjectConfig } from './route.js'
import type { Template, TemplateElement } from './template.js'

// Declarations belong to the providers. Never infer them from the first result,
// run a loader or import a project's reader to find out which fields exist.
type Fields = Readonly<Record<string, string>>
const summary = { id: 'string', title: 'string', summary: 'string', slug: 'string', href: 'string' }
const post = { ...summary, tags: 'Tag[]', date: 'string', dateLabel: 'string', readingTime: 'number', year: 'string' }
const topic = { ...summary, metadata: 'unknown?', group: 'string', current: 'string?' }
const meta = { title: 'string', description: 'string', noindex: 'boolean', canonical: 'string?',
  rss: 'string?', socialImage: 'string?', graph: 'unknown?' }
export const bindingTypes: Readonly<Record<string, Fields>> = {
  I18n: { locale: 'string', dir: 'string', index: 'string', partial: 'boolean' },
  Translation: { name: 'string', href: 'string', locale: 'string', current: 'string?' },
  Meta: meta,
  ArticleMeta: { ...meta, markdown: 'string?', properties: 'Property[]' },
  Property: { property: 'string', content: 'string' },
  PostSummary: post,
  Post: { ...post, body: 'Markdown', headings: 'Heading[]' },
  Tag: { key: 'string', label: 'string', href: 'string?', count: 'number' },
  Year: { year: 'string', posts: 'PostSummary[]' },
  Pagination: { page: 'number', total: 'number', previous: 'string?', next: 'string?' },
  Topic: topic,
  Group: { title: 'string', pages: 'Topic[]' },
  Page: { ...topic, headings: 'Heading[]', sections: 'Section[]', body: 'Markdown' },
  Heading: { id: 'string', title: 'string', depth: 'number', anchor: 'string', line: 'number',
    column: 'number', start: 'number', end: 'number' },
  Section: { id: 'string', title: 'string', anchor: 'string', edition: 'Edition', start: 'number', end: 'number',
    links: 'string[]', dependencies: 'string[]', examples: 'string[]', search: 'SectionSearch' },
  Edition: { sourceSet: 'string', id: 'string', locale: 'string?', version: 'string?' },
  SectionSearch: { title: 'string', topic: 'string', href: 'string' },
  Search: { href: 'string' },
}

export const blogTemplates = { index: 'blog/index.kiem', detail: 'blog/[slug].kiem', archive: 'blog/tags/[tag].kiem' }
export const docsTemplates = { index: 'docs/index.kiem', detail: 'docs/[topic].kiem' }
const lists = { meta: 'Meta', posts: 'PostSummary[]', years: 'Year[]' }
const docs = { meta: 'Meta', navigation: 'Group[]' }
const declarations: Record<string, Fields> = {
  [blogTemplates.index]: { ...lists, empty: 'boolean', tags: 'Tag[]', pagination: 'Pagination?' },
  [blogTemplates.detail]: { meta: 'ArticleMeta', post: 'Post', related: 'PostSummary[]',
    hasRelated: 'boolean', previous: 'PostSummary?', next: 'PostSummary?' },
  [blogTemplates.archive]: { ...lists, tag: 'Tag', noindex: 'boolean' },
  [docsTemplates.index]: { ...docs, pages: 'Topic[]', search: 'Search?' },
  [docsTemplates.detail]: { ...docs, page: 'Page', previous: 'Topic?', next: 'Topic?' },
}

function describe(name: string, type: string, owner: string, source: string) {
  return { name, type: type.replace(/\?$/, ''), optional: type.endsWith('?'), owner, source, mode: 'static' as const }
}

export function contentBindings(config: ProjectConfig) {
  const data = Object.entries(config.data ?? {}).map(([name, value]) =>
    describe('data.' + name, 'unknown', 'data', (typeof value === 'string' ? value : value.source).replace(/^\.\//, '')))
  const templates = []
  for (const owner of ['blog', 'docs'] as const) {
    const settings = config[owner]
    if (!settings) continue
    const options = settings === true ? {} : settings
    const source = String(options.source ?? 'src/content/' + owner).replace(/^\.\//, '').replace(/\/$/, '')
    const base = String(options.base ?? '/' + owner)
    for (const [name, fields] of Object.entries(declarations)) {
      if (!name.startsWith(owner + '/') || (name === blogTemplates.archive && !options.tags) ||
        (options.excludeTemplates as string[] | undefined)?.includes(name)) continue
      const route = base + name.slice(owner.length).replace(/\.kiem$/, '').replace(/\/index$/, '')
      const all = config.i18n ? { ...fields, translations: 'Translation[]', i18n: 'I18n' } : fields
      const bindings = Object.entries(all).map(([name, type]) => describe(name, type, owner, source))
      const template = 'src/pages/' + name
      templates.push({ template, owner, route, source, bindings })
    }
  }
  return { templates, data, types: templates.length ? bindingTypes : {} }
}

export type ContentTemplate = ReturnType<typeof contentBindings>['templates'][number]

export function fieldsFor(type: string): Fields | undefined {
  const key = type.replace(/\?$/, '')
  return Object.hasOwn(bindingTypes, key) ? bindingTypes[key] : undefined
}

export function fieldType(fields: Fields | undefined, key: string): string | undefined {
  return fields && Object.hasOwn(fields, key) ? fields[key] : undefined
}

export function rootFields(model: ContentTemplate): Fields {
  return Object.fromEntries(model.bindings.map(b => [b.name, b.type + (b.optional ? '?' : '')]))
}

export function bindingType(fields: Fields, path: string[]) {
  let type = fieldType(fields, path[0])
  for (const key of path.slice(1)) {
    if (!type) return
    type = key === '[]' ? type.replace(/\[\]$/, '') : fieldType(fieldsFor(type), key)
  }
  return type
}

// Resolve each collection outside its alias, just as render() does. Type-check
// only provider-owned fields. Open records, custom loaders and data-if probes
// for absent keys retain their existing runtime semantics.
export function bindingDiagnostics(template: Template, model: ContentTemplate): Diagnostic[] {
  const found: Diagnostic[] = []
  function check(expr: NonNullable<TemplateElement['when']>, scope: Fields, probe = false) {
    const { path, line, column } = expr
    const keys = path.split('.')
    let fields: Fields | undefined = scope
    let type
    for (const [i, key] of keys.entries()) {
      if (!fields) return
      type = fieldType(fields, key)
      if (!type) {
        if (probe && i === keys.length - 1) return
        const suggestion = suggest(key, Object.keys(fields))
        if (i === 0 && !suggestion) return
        const after = suggestion && keys.with(i, suggestion).join('.')
        found.push(issue('UNKNOWN_PROPERTY', 'compile', `unknown property "${path}"`, {
          file: template.file, line, column, endColumn: column + path.length, origin: 'source', route: model.route,
          related: [{ file: 'kiem.config.json', message: model.owner + ' supplies this template.' }],
          suggestion: after, hint: after ? `Did you mean "${after}"?` : 'Check the fields listed by kiem inspect --bindings.',
          edit: after && !expr.decoded ? { before: path, after } : undefined,
        }).diagnostic)
        return
      }
      fields = fieldsFor(type)
    }
    return type
  }
  function visit(parts: Template['body'], scope: Fields) {
    for (const node of parts) {
      if (typeof node === 'string') continue
      if ('path' in node) { check(node, scope); continue }
      let local = scope
      if (node.each) {
        const collection = check(node.each, scope)
        local = { ...scope, [node.each.alias]: collection?.replace(/\[\]$/, '') ?? 'unknown' }
      }
      if (node.when) check(node.when, local, true)
      for (const expr of [node.text, node.markdown, node.json]) if (expr) check(expr, local)
      for (const attr of node.attrs) for (const expr of attr.value) if (typeof expr !== 'string') check(expr, local)
      visit(node.children, local)
      for (const fill of node.fills ?? []) visit(fill.children, local)
    }
  }
  visit(template.body, rootFields(model))
  return found
}
