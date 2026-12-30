import { isPathSegment } from './path-segments.js'
import { existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { issue, type Location } from './diagnostic.js'
import { metadataLocation, readDocument, type MarkdownDocument } from './document.js'
import { linkFor } from './publication.js'
import type { RedirectConfig } from './redirects.js'
import { files } from './route-files.js'
import { classify, localPath, type LocalEdition } from './locales.js'

export interface Collection {
  local: LocalEdition
  cache: Map<string, MarkdownDocument>
}
interface ContentFile {
  doc: MarkdownDocument
  path: string
  href: string
  sources: string[]
}

export function contentRoot(root: string, source: string) {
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
function resolveLinks(root: string, item: ContentFile, published: Map<string, ContentFile>, collection?: Collection) {
  const { doc } = item
  const base = new URL(doc.source.split('/').map(encodeURIComponent).join('/'), 'https://kiem.invalid/')
  const sources = new Set(item.sources)
  const resolved = doc.resolve((raw, kind) => {
    if (collection && raw.startsWith('#') && raw.length > 1) {
      let id
      try { id = decodeURIComponent(raw.slice(1)) } catch { fail('Invalid fragment encoding.') }
      if (id !== 'top' && !doc.headings.some(h => h.depth > 1 && h.id === id)) fail('Missing heading ' + raw + '.')
    }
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
    const neutral = collection ? classify(source, collection.local.config).neutral : source
    const target = published.get(neutral)
    if (!target) fail(`No published document at "${source}".`)
    if (anchor && anchor !== 'top' && !target.doc.headings.some(h => h.depth > 1 && h.id === anchor))
      fail(`Missing heading "#${anchor}" in ${source}.`)
    sources.add(target.doc.source)
    return target.href + url.search + url.hash
  })
  return { ...item, doc: resolved, sources: [...sources] }
}

export async function readCollection(
  root: string, source: string, base: string, mode: 'article' | 'docs', slash?: RedirectConfig['trailingSlash'],
  { snippets, knownIds, validate, headingIds, collection }: {
    collection?: Collection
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
  const local = collection?.local
  const cache = collection?.cache ?? new Map<string, MarkdownDocument>()
  if (!cache.size) for (const name of [...files(folder)].filter(file => file.endsWith('.md')).sort()) {
    const file = directory + '/' + name
    const suffix = local && classify(name, local.config)
    const edition = suffix ? { stem: suffix.neutral.slice(0, -3), locale: suffix.locale } : undefined
    cache.set(file, await readDocument(root, file, { sourceRoot: directory, mode, snippets, headingIds, edition }))
  }
  const defaults = new Map<string, MarkdownDocument>()
  for (const doc of cache.values()) {
    knownIds?.add(doc.id)
    if (local && doc.locale === local.config.default && !doc.metadata.draft) defaults.set(doc.id, doc)
  }
  for (const [file, doc] of cache) {
    if (local && doc.locale !== local.locale) continue
    const first = ids.get(doc.id)
    const here = metadataLocation(doc, 'id')
    const path = local && doc.metadata.path !== undefined ? localPath(doc.metadata.path, file)
      : base.replace(/\/$/, '') + '/' + (local ? doc.slug.normalize('NFC') : doc.slug)
    if (first) throw issue('CONTENT_DUPLICATE_EDITION', 'project', `Duplicate document ID "${doc.id}".`, {
      ...here, route: path,
      edition: { sourceSet: mode === 'article' ? 'blog' : 'docs', id: doc.id, locale: doc.locale, version: null },
      related: [{ ...first, message: 'First document with this ID.' }],
      hint: 'Choose a unique document ID or remove the overlapping source.',
    })
    ids.set(doc.id, here)
    if (!isPathSegment(doc.slug))
      throw issue('CONTENT_PATH', 'project', 'Invalid slug. Use one decoded path segment.', { file })
    if (local && doc.metadata.draft) continue
    const sources = [file]
    const original = defaults.get(doc.id)
    if (original && original !== doc) for (const field of local?.config.shared ?? []) {
      if (!Object.hasOwn(doc.metadata, field) && Object.hasOwn(original.metadata, field)) {
        doc.metadata[field] = original.metadata[field]
        if (!sources.includes(original.source)) sources.push(original.source)
      }
    }
    validate?.(doc)
    if (doc.metadata.draft) continue
    const key = local ? classify(file, local.config).neutral : file
    if (published.has(key)) throw issue('CONTENT_DUPLICATE_EDITION', 'project', 'Two files map to the same locale and source.', {
      file, related: [{ file: published.get(key)!.doc.source, message: 'First source.' }],
    })
    for (const source of [...sources]) {
      const sidecar = source.slice(0, -3) + '.json'
      if (existsSync(join(root, sidecar))) sources.push(sidecar)
    }
    published.set(key, { doc, path, href: linkFor(path, slash), sources })
  }
  // An explicit ID can join translations whose source filenames differ.
  // Never resolve the link to the default edition itself as a fallback.
  const destinations = new Map(published)
  if (local) {
    const byId = new Map([...published.values()].map(item => [item.doc.id, item]))
    for (const [file, doc] of cache) {
      if (doc.locale !== local.config.default) continue
      const target = byId.get(doc.id)
      const key = classify(file, local.config).neutral
      if (target && !destinations.has(key)) destinations.set(key, target)
    }
  }
  return [...published.values()].map(item => resolveLinks(root, item, destinations, collection))
}
