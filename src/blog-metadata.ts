import type { MarkdownDocument } from './document.js'

export interface BlogMetadata {
  siteName?: string
  language?: string
  homeLabel?: string
  authorId?: string
  updatedField?: string
  plainTitle?: boolean
}

export function metadataTitle(title: string, plain = false) {
  if (!plain) return title
  return title.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim() || title
}

interface Article {
  doc: MarkdownDocument
  url: string
  published: string
  updated: string | null
  headline: string
  author: string | null
  keywords: string
  description: string
}

// Publish only the fields listed here. The resolved body already excludes
// frontmatter and the opening H1 and contains the public link destinations.
export function markdownArticle(article: Article) {
  const { headline, author, published, updated, keywords, description, url, doc } = article
  return [
    '# ' + headline, '',
    ...(author ? ['**Author:** ' + author] : []),
    '**Published:** ' + published.slice(0, 10),
    ...(updated ? ['**Updated:** ' + updated.slice(0, 10)] : []),
    '**Tags:** ' + keywords,
    '**Description:** ' + description,
    '**URL:** ' + url, '', '---', doc.content.trimEnd(), '',
  ].join('\n')
}

export function articleMetadata(
  article: Article, options: BlogMetadata, index: { title: string; url: string },
  image: string | null, markdown: string | null, rate: number,
) {
  const { doc, url, published, updated, headline, keywords, description } = article
  const site = new URL('/', url).href
  const { siteName, authorId, homeLabel = 'Home' } = options
  const title = siteName ? doc.title + ' · ' + siteName : doc.title
  const snippet = description.length <= 160 ? description : description.slice(0, 157).replace(/\s+\S*$/, '') + '…'
  const author = article.author && {
    '@type': 'Person', name: article.author, ...(authorId && { '@id': new URL(authorId, site).href, url: site }),
  }
  // Source statistics include the opening heading. Only count prose towards
  // reading time. Never include a private frontmatter block in either count.
  const opening = doc.headings.find(h => h.depth === 1)
  const source = opening ? doc.raw.slice(opening.start) : doc.content
  const count = (text: string) => text.split(/\s+/).filter(Boolean).length
  const minutes = Math.max(1, Math.round(count(source.replace(/```[\s\S]*?```/g, ' ')) / rate))
  const graph = [{
    '@context': 'https://schema.org', '@type': 'BlogPosting',
    headline, description, url, mainEntityOfPage: url, ...(image && { image }),
    datePublished: published, dateModified: updated ?? published,
    ...(author && { author, publisher: author }),
    inLanguage: doc.locale ?? options.language ?? 'en', keywords,
    wordCount: count(source), timeRequired: 'PT' + minutes + 'M',
    ...(markdown && { encoding: { '@type': 'MediaObject', encodingFormat: 'text/markdown', contentUrl: new URL(markdown, site).href } }),
  }, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [[homeLabel, site], [index.title, index.url], [headline, url]]
      .map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  }]
  const properties = Object.entries({
    'og:type': 'article', 'og:site_name': siteName, 'og:title': title, 'og:description': snippet,
    'og:url': url, 'og:image:alt': image && doc.title,
    'article:published_time': published, 'article:modified_time': updated,
  }).flatMap(([property, content]) => content ? [{ property, content }] : [])
  return { title, description: snippet, graph, properties, markdown }
}
