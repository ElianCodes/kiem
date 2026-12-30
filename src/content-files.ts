import { isPathSegment } from './path-segments.js'
import { existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { issue, type Location } from './diagnostic.js'
import { metadataLocation, readDocument, type MarkdownDocument } from './document.js'
import { linkFor } from './publication.js'
import type { RedirectConfig } from './redirects.js'
import { files } from './route-files.js'

interface ContentFile {
  doc: MarkdownDocument
  path: string
  href: string
  sources: string[]
}

function contentRoot(root: string, source: string) {
  let path = root
  if (/^(?:public|dist|node_modules)(?:\/|$)/i.test(source) || /[\\:\0]/.test(source))
    throw issue('CONTENT_SOURCE', 'config', 'Use a local source outside public, dependencies and build output.', {
      file: 'kiem.config.json',
    })
  for (const part of source.split('/')) {
    path = join(path, part)
    if (!part || part.startsWith('.') || !lstatSync(path, { throwIfNoEntry: false })?.isDirectory())
      throw issue('CONTENT_SOURCE', 'config', `Expected a directory inside the project at "${source}".`, {
        file: 'kiem.config.json', hint: 'Create the directory or update the content source. Symlinks are unsupported.',
      })
  }
  return path
}

// Resolve relative author links by source. A published slug is not necessarily
// the source basename and the final link must follow the configured slash policy.
function resolveLinks(root: string, item: ContentFile, published: Map<string, ContentFile>) {
  const { doc } = item
  const base = new URL(doc.source.split('/').map(encodeURIComponent).join('/'), 'https://kiem.invalid/')
  const sources = new Set(item.sources)
  const resolved = doc.resolve((raw, kind) => {
    if (!raw || /^(?:[a-z][\w+.-]*:|[/?#])/i.test(raw)) return raw
    function fail(message: string): never {
      const ref = (kind === 'image' ? doc.images : doc.links).find(r => r.rawHref === raw)
      throw issue('CONTENT_LINK', 'project', message, {
        file: doc.source, line: ref?.line, column: ref?.column, route: item.path,
        hint: 'Link to a published document and its current heading, or use an explicit site URL.',
      })
    }
    const url = URL.parse(raw, base)
    if (!url || url.origin !== base.origin || /%(?:2f|5c)/i.test(url.pathname))
      fail('Invalid relative link.')
    let source, anchor
    try {
      source = decodeURIComponent(url.pathname.slice(1))
      anchor = decodeURIComponent(url.hash.slice(1))
    } catch { fail('Invalid encoding in a relative link.') }
    if (source.startsWith('public/')) {
      if (source.includes('//') || source.includes('\0') || !lstatSync(join(root, source), { throwIfNoEntry: false })?.isFile())
        fail('Expected a file under public/ for this relative link.')
      sources.add(source)
      return url.pathname.slice('/public'.length) + url.search + url.hash
    }
    if (!source.endsWith('.md') || kind === 'image') return raw
    const target = published.get(source)
    if (!target) fail(`No published document at "${source}".`)
    if (anchor && anchor !== 'top' && !target.doc.headings.some(h => h.depth > 1 && h.id === anchor))
      fail(`Missing heading "#${anchor}" in ${source}.`)
    sources.add(source)
    return target.href + url.search + url.hash
  })
  return { ...item, doc: resolved, sources: [...sources] }
}

export async function readCollection(
  root: string, source: string, base: string, mode: 'article' | 'docs', slash?: RedirectConfig['trailingSlash'],
  { snippets, knownIds, validate, headingIds }: {
    snippets?: Record<string, string>
    knownIds?: Set<string>
    validate?: (doc: MarkdownDocument) => void
    headingIds?: 'github'
  } = {},
): Promise<ContentFile[]> {
  const directory = source.replace(/^\.\//, '').replace(/\/$/, '')
  const folder = contentRoot(root, directory)
  const ids = new Map<string, Location>()
  const published = new Map<string, ContentFile>()
  for (const name of [...files(folder)].filter(file => file.endsWith('.md')).sort()) {
    const file = directory + '/' + name
    const doc = await readDocument(root, file, { sourceRoot: directory, mode, snippets, headingIds })
    const first = ids.get(doc.id)
    const here = metadataLocation(doc, 'id')
    const path = base.replace(/\/$/, '') + '/' + doc.slug
    if (first) throw issue('CONTENT_DUPLICATE_EDITION', 'project', `Duplicate document ID "${doc.id}".`, {
      ...here, route: path,
      edition: { sourceSet: mode === 'article' ? 'blog' : 'docs', id: doc.id, locale: doc.locale, version: null },
      related: [{ ...first, message: 'First document with this ID.' }],
      hint: 'Choose a unique document ID or remove the overlapping source.',
    })
    ids.set(doc.id, here)
    knownIds?.add(doc.id)
    if (!isPathSegment(doc.slug))
      throw issue('CONTENT_PATH', 'project', 'Invalid slug. Use one decoded path segment.', { file })
    validate?.(doc)
    if (doc.metadata.draft) continue
    const sidecar = file.slice(0, -3) + '.json'
    const sources = existsSync(join(root, sidecar)) ? [file, sidecar] : [file]
    published.set(file, { doc, path, href: linkFor(path, slash), sources })
  }
  // Resolve only after filtering drafts, when every valid destination is known.
  return [...published.values()].map(item => resolveLinks(root, item, published))
}
