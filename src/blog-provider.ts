import { blogTemplates } from './content-bindings.js'
import { articleMetadata, markdownArticle, metadataTitle, type BlogMetadata } from './blog-metadata.js'
import { isPathSegment } from './path-segments.js'
import { readCollection, type Collection } from './content-files.js'
import { issue } from './diagnostic.js'
import { metadataLocation, type MarkdownDocument } from './document.js'
import { escape } from './markup.js'
import { linkFor, type Provider } from './publication.js'
import type { RedirectConfig } from './redirects.js'

const { index, detail, archive } = blogTemplates

const order = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1

function invalid(message: string): never {
  throw issue('BLOG_CONFIG', 'config', message, { file: 'kiem.config.json' })
}

function settings(value: unknown, name: string, fields: string[]) {
  if (value === undefined || value === true) return {}
  if (!value || Array.isArray(value) || typeof value !== 'object') invalid('Expected an object for ' + name + '.')
  for (const key of Object.keys(value)) if (!fields.includes(key)) invalid('Unknown ' + name + '.' + key + '.')
  return value as Record<string, unknown>
}

function number(value: unknown, name: string, fallback: number, min = 1): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min)
    invalid('Use an integer of at least ' + min + ' for ' + name + '.')
  return value
}

function dictionary(value: unknown, name: string) {
  const values = new Map<string, string>()
  if (value === undefined) return values
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Expected an object for ' + name + '.')
  for (const [k, v] of Object.entries(value)) {
    if (!k || typeof v !== 'string' || !v.trim()) invalid('Use nonempty keys and values in ' + name + '.')
    values.set(k.trim().toLowerCase(), v.trim())
  }
  return values
}

function publicationTime(value: unknown, doc: MarkdownDocument, base: string, field: string) {
  const date = typeof value === 'string' ? value : ''
  const valid = /^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/
  const day = date.slice(0, 10)
  const time = Date.parse(date)
  if (!valid.test(date) || !Number.isFinite(time) || new Date(day).toISOString().slice(0, 10) !== day)
    throw issue('BLOG_DATE', 'project', 'Invalid or missing "' + field + '".', {
      ...metadataLocation(doc, field), route: base + '/' + doc.slug,
      edition: { sourceSet: 'blog', id: doc.id, locale: doc.locale, version: null },
      related: [{ file: 'kiem.config.json', message: 'Blog dates are configured here.' }],
      hint: 'Use YYYY-MM-DD or an ISO timestamp with an explicit timezone.',
    })
  return { date, time }
}

function readingTime(doc: MarkdownDocument, rate: number) {
  // Ignore both backtick and tilde fences, including fences containing shorter runs.
  let fence: string | undefined
  let words = 0
  for (const line of doc.content.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined
    } else if (!fence) words += line.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
  }
  return Math.max(1, Math.ceil(words / rate))
}

interface Tag { key: string; label: string; href: string | null; count: number }
interface Summary {
  id: string; title: string; summary: string; slug: string; href: string
  tags: Tag[]; date: string; dateLabel: string; readingTime: number; year: string
}

function years(posts: Summary[]) {
  const groups = new Map<string, Summary[]>()
  for (const post of posts) {
    if (!groups.has(post.year)) groups.set(post.year, [])
    groups.get(post.year)!.push(post)
  }
  return [...groups].map(([year, posts]) => ({ year, posts }))
}

export async function blogProvider(
  root: string, config: true | Record<string, unknown>, site?: string, slash?: RedirectConfig['trailingSlash'], collection?: Collection,
): Promise<Provider> {
  const options = settings(config, 'blog', ['source', 'base', 'title', 'dateField', 'tags', 'rss', 'markdown',
    'readingTime', 'related', 'pageSize', 'excludeTemplates', 'socialImage', 'headingIds', 'metadata'])
  const local = collection?.local
  const { base = '/blog', source = 'src/content/blog', title: fallbackTitle = 'Blog', dateField = 'date' } = options
  if (typeof base !== 'string' || typeof source !== 'string' || typeof fallbackTitle !== 'string' || !fallbackTitle.trim() ||
      typeof dateField !== 'string' || !dateField) invalid('Use strings for blog.base, source, title and dateField.')
  const title = local?.title ?? fallbackTitle
  const tags = settings(options.tags === false ? undefined : options.tags, 'blog.tags', ['aliases', 'labels', 'indexFrom'])
  const aliases = dictionary(tags.aliases, 'blog.tags.aliases')
  const labels = dictionary(tags.labels, 'blog.tags.labels')
  const threshold = number(tags.indexFrom, 'blog.tags.indexFrom', 1)
  const rate = number(settings(options.readingTime, 'blog.readingTime', ['wordsPerMinute']).wordsPerMinute, 'wordsPerMinute', 230)
  const limit = number(settings(options.related, 'blog.related', ['limit']).limit, 'related.limit', 3, 0)
  const pageSize = number(options.pageSize, 'blog.pageSize', Number.MAX_SAFE_INTEGER)
  if (options.headingIds !== undefined && options.headingIds !== 'github')
    invalid('Use "github" for blog.headingIds or omit it to use Kiem headings.')
  const feed = options.rss !== null && typeof options.rss === 'object'
    ? settings(options.rss, 'blog.rss', ['path', 'title', 'description', 'language', 'author', 'categories', 'link'])
    : undefined
  for (const [field, value] of Object.entries(feed ?? {})) {
    if (field === 'categories' ? typeof value !== 'boolean' : typeof value !== 'string' || !value.trim())
      invalid('Invalid blog.rss.' + field + '.')
  }
  if (feed?.link !== undefined && feed.link !== '/' && feed.link !== base && !local)
    invalid('Use the site root "/" or the blog base for blog.rss.link.')
  const requested = feed ? feed.path ?? base + '.xml'
    : options.rss === true ? base + '.xml' : options.rss === false ? undefined : options.rss
  const rss = local && typeof requested === 'string'
    ? local.output('rss', (feed?.path || typeof options.rss === 'string' ? local.prefix : '') + requested)
    : requested
  if (rss !== undefined && (typeof rss !== 'string' || !/^\/(?:[\w-]+\/)*[\w-]+\.xml$/.test(rss) || !site))
    invalid('RSS requires a site origin and a local XML path such as "/blog.xml".')
  const markdown = settings(options.markdown === false ? undefined : options.markdown, 'blog.markdown', ['preamble'])
  if (options.markdown !== undefined && typeof options.markdown !== 'boolean' && typeof markdown.preamble !== 'boolean')
    invalid('Use a boolean or { "preamble": true } for blog.markdown.')
  const fields = settings(options.metadata === false ? undefined : options.metadata, 'blog.metadata',
    ['siteName', 'language', 'homeLabel', 'authorId', 'updatedField', 'plainTitle'])
  for (const [key, value] of Object.entries(fields))
    if (key === 'plainTitle' ? typeof value !== 'boolean' : typeof value !== 'string' || !value.trim())
      invalid('Invalid blog.metadata.' + key + '.')
  const details = (local ? { ...fields, language: local.locale } : fields) as BlogMetadata
  if (details.authorId && (!details.authorId.startsWith('/') || details.authorId.startsWith('//') ||
      /[\\?\s]/.test(details.authorId))) invalid('Use a local path such as "/#person" for blog.metadata.authorId.')
  if ((options.metadata || markdown.preamble) && !site)
    invalid('Set a site origin to publish article metadata or a Markdown preamble.')
  const { updatedField = 'updatedDate' } = details
  const href = (path: string) => linkFor(path, slash)
  const canonical = (path: string) => site ? new URL(href(path), site).href : null
  const tagPath = (key: string) => base + '/tags/' + key
  const metadata = (doc: MarkdownDocument) => {
    const published = publicationTime(doc.metadata[dateField], doc, base, dateField)
    const raw = doc.metadata.tags ?? []
    const names = new Map<string, string>()
    if (!Array.isArray(raw)) throw issue('BLOG_TAG', 'project', 'Expected a list of tags.', { file: doc.source })
    for (const tag of raw) {
      const label = typeof tag === 'string' ? tag.trim().replace(/\s+/g, ' ') : ''
      const key = (aliases.get(label.toLowerCase()) ?? label).toLowerCase()
      if (!label || !key || (options.tags && !isPathSegment(key)))
        throw issue('BLOG_TAG', 'project', 'Invalid tag. Define a tag alias with a safe URL segment.', { file: doc.source })
      if (!names.has(key)) names.set(key, label)
    }
    const guid = doc.metadata.guid
    if (guid !== undefined && (typeof guid !== 'string' || !guid.trim()))
      throw issue('BLOG_GUID', 'project', 'Use a nonempty string for guid.', { file: doc.source })
    const update = options.metadata || markdown.preamble ? doc.metadata[updatedField] : undefined
    const updated = update === undefined ? null : new Date(publicationTime(update, doc, base, updatedField).time).toISOString()
    return { ...published, names, guid, updated }
  }
  function socialImage(doc: MarkdownDocument) {
    const pattern = doc.metadata.socialImage ?? options.socialImage
    if (pattern === undefined) return null
    if (!site || typeof pattern !== 'string' || !pattern.startsWith('/') || pattern.startsWith('//') ||
        /[\\%?#\s]/.test(pattern) || pattern.split('/').some(s => s === '.' || s === '..'))
      throw issue('BLOG_SOCIAL_IMAGE', 'project', 'Use a local social image path and configure the site origin.', { file: doc.source })
    const path = pattern.replaceAll('{slug}', doc.slug)
    if (/[{}]/.test(path)) throw issue('BLOG_SOCIAL_IMAGE', 'project', 'Only {slug} is supported in image paths.', { file: doc.source })
    return new URL(linkFor(path, 'never'), site).href
  }
  const records = new Map<string, ReturnType<typeof metadata>>()
  const items = await readCollection(root, source, base, 'article', slash, {
    collection, headingIds: options.headingIds, validate: doc => records.set(doc.id, metadata(doc)),
  })
  items.sort((a, b) => records.get(b.doc.id)!.time - records.get(a.doc.id)!.time || order(a.doc.id, b.doc.id))
  const sources = [...new Set(items.flatMap(item => item.sources))]
  const frequencies = new Map<string, Map<string, number>>()
  for (const { doc } of items) {
    for (const [key, label] of records.get(doc.id)!.names) {
      const counts = frequencies.get(key) ?? new Map<string, number>()
      counts.set(label, (counts.get(label) ?? 0) + 1)
      frequencies.set(key, counts)
    }
  }
  const allTags = new Map<string, Tag>()
  for (const [key, counts] of frequencies) {
    const label = labels.get(key) ?? [...counts].sort(([a, x], [b, y]) => y - x || order(a, b))[0][0]
    allTags.set(key, { key, label, href: options.tags ? href(tagPath(key)) : null,
      count: [...counts.values()].reduce((a, b) => a + b, 0) })
  }
  const format = new Intl.DateTimeFormat(local?.format ?? 'en', { dateStyle: 'long', timeZone: 'UTC' })
  const posts: Summary[] = items.map(({ doc, href }) => {
    const { date, time, names } = records.get(doc.id)!
    return { id: doc.id, title: doc.title, summary: doc.summary, slug: doc.slug, href,
      tags: [...names.keys()].map(k => allTags.get(k)!), date, dateLabel: format.format(time),
      readingTime: readingTime(doc, rate), year: String(new Date(time).getUTCFullYear()) }
  })
  const entries: Provider['entries'] = []
  const artifacts: NonNullable<Provider['artifacts']> = []
  const meta = (path: string, title: string, description = '', noindex = false) =>
    ({ title, description, noindex, canonical: canonical(path), rss: rss ?? null, socialImage: null, graph: null })
  const pagePath = (page: number) => page === 1 ? local?.index ?? base : base + '/page/' + page
  const total = Math.max(1, Math.ceil(posts.length / pageSize))
  for (let page = 1; page <= total; page++) {
    const path = pagePath(page)
    const list = posts.slice((page - 1) * pageSize, page * pageSize)
    const pagination = options.pageSize ? { page, total, previous: page > 1 ? href(pagePath(page - 1)) : null,
      next: page < total ? href(pagePath(page + 1)) : null } : null
    entries.push({ template: index, edition: { sourceSet: 'blog-index', id: String(page), locale: local?.locale ?? null, version: null },
      params: {}, path, sources, data: { meta: meta(path, title), posts: list, years: years(list), empty: !list.length,
        tags: [...allTags.values()], pagination } })
  }
  for (const [i, { doc, path, sources: inputs }] of items.entries()) {
    const post = posts[i]
    const related = limit ? posts.map(other => ({
      other, score: other === post ? 0 : other.tags.filter(tag => post.tags.includes(tag)).length,
    })).filter(r => r.score).sort((a, b) => b.score - a.score).slice(0, limit).map(r => r.other) : []
    const image = socialImage(doc)
    const graph = site ? {
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, datePublished: post.date,
      url: canonical(path), ...(image && { image }),
      ...(typeof doc.metadata.author === 'string' && { author: { '@type': 'Person', name: doc.metadata.author } }),
    } : null
    const { time, updated } = records.get(post.id)!
    const article = {
      doc, url: canonical(path)!, headline: metadataTitle(post.title, details.plainTitle),
      published: new Date(time).toISOString(), updated,
      author: typeof doc.metadata.author === 'string' ? doc.metadata.author : null,
      description: String(doc.metadata.description ?? post.summary),
      keywords: (doc.metadata.tags as string[] | undefined)?.join(', ') ?? '',
    }
    const alternate = options.markdown ? linkFor(path + '.md', 'never') : null
    const extra = options.metadata
      ? articleMetadata(article, details, { title, url: canonical(local?.index ?? base)! }, image, alternate, rate)
      : { graph, properties: [], markdown: markdown.preamble ? alternate : null }
    const edition = { sourceSet: 'blog', id: doc.id, locale: doc.locale, version: null }
    entries.push({ template: detail, document: doc, edition,
      params: { slug: post.slug }, path, sources: inputs,
      data: { meta: { ...meta(path, post.title, post.summary), socialImage: image, ...extra },
        post: { ...post, body: doc.body, headings: doc.headings },
        related, hasRelated: !!related.length, previous: posts[i - 1] ?? null, next: posts[i + 1] ?? null } })
    if (options.markdown) artifacts.push({ edition, owner: 'blog', path: path + '.md', mediaType: 'text/markdown',
      sources: inputs, content: markdown.preamble ? markdownArticle(article) : '# ' + doc.title + '\n\n' + doc.content.trimEnd() + '\n' })
  }
  if (options.tags) for (const tag of allTags.values()) {
    const path = tagPath(tag.key)
    const members = posts.filter(post => post.tags.includes(tag))
    const noindex = members.length < threshold
    entries.push({ template: archive, edition: { sourceSet: 'blog-tags', id: tag.key, locale: local?.locale ?? null, version: null },
      path, sources, params: { tag: tag.key },
      data: { meta: meta(path, tag.label, '', noindex), tag, posts: members, years: years(members), noindex } })
  }
  if (rss && site) {
    const ids = new Set<string>()
    const content = [
      '<?xml version="1.0" encoding="UTF-8"?>', '<rss version="2.0"><channel>',
      '<title>' + escape(local?.title ?? feed?.title ?? fallbackTitle) + '</title><link>' +
        escape(feed?.link === '/' ? new URL(site).origin : canonical(local?.index ?? base)) + '</link>',
      '<description>' + escape(feed?.description ?? title) + '</description>',
      ...(local || feed?.language ? ['<language>' + escape(local?.locale ?? feed?.language) + '</language>'] : []),
      ...posts.map((post, i) => {
        const { time, guid } = records.get(post.id)!
        const link = new URL(post.href, site).href
        // Preserve the usual pre-i18n permalink for existing default posts.
        // Derive it from stable identity, not from a possibly renamed slug.
        const original = local && local.locale === local.config.default && isPathSegment(post.id)
          ? canonical(local.originalBase + '/' + post.id.toLowerCase()) : undefined
        const id = guid ?? original ?? (local
          ? new URL('/#kiem-blog-' + encodeURIComponent(local.locale) + '/' + encodeURIComponent(post.id), site).href
          : link)
        // Syndicate original spellings, independently of archive aliases and labels.
        const categories = feed?.categories ? (items[i].doc.metadata.tags ?? []) as string[] : []
        if (ids.has(id)) throw issue('BLOG_GUID', 'project', 'Duplicate RSS identifier.', { file: items[i].doc.source })
        ids.add(id)
        return '<item><title>' + escape(post.title) + '</title><link>' + escape(link) + '</link>' +
          '<guid isPermaLink="' + String(!guid && id === link) + '">' + escape(id) + '</guid><pubDate>' + new Date(time).toUTCString() +
          '</pubDate><description>' + escape(post.summary) + '</description>' +
          categories.map(tag => '<category>' + escape(tag) + '</category>').join('') +
          (feed?.author ? '<author>' + escape(feed.author) + '</author>' : '') + '</item>'
      }), '</channel></rss>', '',
    ].join('\n')
    if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(content))
      invalid('The feed contains characters that cannot be represented in XML.')
    artifacts.push({ edition: entries[0].edition, path: rss, owner: 'blog', sources, mediaType: 'application/xml', content })
  }
  return { templates: [index, detail, ...(options.tags ? [archive] : [])], entries, artifacts }
}
