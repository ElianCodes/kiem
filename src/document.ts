import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Token, Tokens } from 'marked'
import { headingIds, text } from './headings.js'
import type { Plugin } from 'vite'
import { dataSources, location, parseJson, parseYaml } from './data.js'
import { issue, type Location } from './diagnostic.js'
import { markdownEntry } from './markdown.js'
import { escape, Markdown } from './markup.js'
import { requireMarkdown } from './route-files.js'
import { readConfig } from './scaffold.js'
import { highlight } from './template.js'

import type { Destination, Heading, MarkdownDocument, Resolve, Snippet, Span } from './document-types.js'
export type { MarkdownDocument } from './document-types.js'

interface Options {
  edition?: { stem: string; locale: string }
  sourceRoot?: string
  mode?: 'article' | 'docs' | 'fragment'
  snippets?: Record<string, string>
  headingIds?: 'github'
  resolve?: Resolve
}

// Preserve the identity check used by data-markdown, including across Vite's SSR boundary.
interface DocumentFragment extends MarkdownDocument {}
class DocumentFragment extends Markdown {
  constructor(html: string, fields: Omit<MarkdownDocument, 'html'>) {
    super(html)
    Object.assign(this, fields)
    Object.freeze(this)
  }
}

function inside(root: string, path: string) {
  const part = relative(root, path)
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
}

function read(root: string, dir: string, path: string, file: string) {
  try {
    if (inside(root, dir) && inside(dir, path) && inside(realpathSync(root), realpathSync(dir)) &&
        inside(realpathSync(dir), realpathSync(path)) && lstatSync(path).isFile())
      return readFileSync(path, 'utf8')
  } catch { /* Do not expose host paths from filesystem errors. */ }
  throw issue('DOCUMENT_SOURCE', 'project', 'Expected a regular file inside the document source.', { file })
}

function record(value: unknown, file: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw issue('DOCUMENT_METADATA', 'parse', 'Expected a metadata object.', { file })
  return value as Record<string, unknown>
}

function publicHref(href: string, source: string) {
  if (!href || /^(?:[a-z][\w+.-]*:|[/?#])/i.test(href)) return href
  const url = new URL(href, 'https://kiem.invalid/' + source.split('/').map(encodeURIComponent).join('/'))
  return url.pathname.startsWith('/public/') ? url.pathname.slice('/public'.length) + url.search + url.hash : href
}

// Source positions stay out of public metadata and rendered document values.
const positions = new WeakMap<object, Map<string, Location>>()
export function metadataLocation(doc: MarkdownDocument, key: string) {
  return positions.get(doc.metadata)?.get(key) ?? { file: doc.source }
}

export async function readDocument(root: string, file: string, options: Options = {}): Promise<MarkdownDocument> {
  const provider: typeof import('@kiemlabs/markdown') = await import(markdownEntry(root))
  const { renderTokens } = provider.content({ escape, highlight })
  if (!provider.tokenize || !renderTokens || (options.headingIds === 'github' && !provider.githubSlug))
    throw issue('INCOMPATIBLE_INTEGRATION', 'config', 'Update @kiemlabs/markdown to use document imports.', {
      file: 'kiem.config.json', hint: 'Run kiem add markdown to install the matching provider.',
    })
  const path = resolve(root, file)
  const dir = resolve(root, options.sourceRoot ?? '.')
  const source = relative(root, path).split(sep).join('/')
  if (/^(?:public|dist|\.kiem|node_modules)\//i.test(source))
    throw issue('DOCUMENT_SOURCE', 'project', 'Keep imported documents outside public, dependencies and build output.', {
      file: source, hint: 'Move the source and its metadata to src/content. Files under public are served verbatim.',
    })
  if (!source.endsWith('.md')) throw issue('DOCUMENT_SOURCE', 'project', 'Expected a Markdown file.', { file: source })
  const raw = read(root, dir, path, source)
  const startsWithHeader = /^\uFEFF?---[ \t]*\r?\n/.test(raw)
  const front = startsWithHeader && /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(raw)
  if (startsWithHeader && !front)
    throw issue('DOCUMENT_FRONTMATTER', 'parse', 'Missing closing --- in frontmatter.', { file: source, line: 1 })
  const header = front ? front[0] : ''
  const keys = new Map<number, Map<string, number>>()
  const metadata = front && front[1].trim() ? record(parseYaml(front[1], source, provider.yaml, 1, keys), source) : {}
  const locations = new Map<string, Location>()
  if (front) for (const [key, offset] of keys.get(0) ?? []) locations.set(key, location(source, front[1], offset, 1))
  positions.set(metadata, locations)
  keys.clear()
  const sidecar = source.slice(0, -3) + '.json'
  const sidePath = resolve(root, sidecar)
  const json = lstatSync(sidePath, { throwIfNoEntry: false }) ? read(root, dir, sidePath, sidecar) : undefined
  const fields = json !== undefined ? record(parseJson(json, sidecar, keys), sidecar) : {}
  for (const [key, value] of Object.entries(fields)) {
    const where = location(sidecar, json!, keys.get(0)?.get(key))
    if (Object.hasOwn(metadata, key))
      throw issue('DUPLICATE_DOCUMENT_FIELD', 'parse', `Metadata field "${key}" has two owners.`, {
        ...where, related: [{ file: source, ...locations.get(key), message: 'Declared in the document frontmatter.' }],
        hint: 'Keep this field in one metadata source.',
      })
    locations.set(key, where)
    Object.defineProperty(metadata, key, { value, enumerable: true })
  }
  for (const key of ['title', 'id', 'slug', 'locale', 'summary', 'description', 'draft']) {
    const value = metadata[key]
    if (value !== undefined && (key === 'draft' ? typeof value !== 'boolean' : typeof value !== 'string' || !value.trim()))
      throw issue('DOCUMENT_METADATA', 'parse', `Invalid "${key}" metadata.`, { file: Object.hasOwn(fields, key) ? sidecar : source })
  }
  const id = (metadata.id as string | undefined) ?? options.edition?.stem ?? relative(dir, path).slice(0, -3).split(sep).join('/')
  const slug = (metadata.slug as string | undefined) ?? basename(options.edition?.stem ?? path, '.md').toLowerCase()
  const locale = options.edition?.locale ?? (metadata.locale as string | undefined) ?? null
  if (options.edition && metadata.locale && String(metadata.locale).toLowerCase() !== locale?.toLowerCase())
    throw issue('I18N_LOCALE', 'project', 'The locale metadata must match the configured filename suffix.', { file: source })
  const markdown = raw.slice(header.length).replace(/\r\n?/g, '\n')
  const tokens = provider.tokenize(markdown)
  const first = tokens.find(token => token.type !== 'space')
  const opening = first?.type === 'heading' && first.depth === 1 ? first : undefined
  const article = options.mode === 'article' || options.mode === 'docs'
  const paragraph = tokens.find(token => token.type === 'paragraph') as Tokens.Paragraph | undefined
  const summary = String(metadata.summary ?? metadata.description ?? (paragraph ? text(paragraph.tokens).trim() : ''))

  // Marked normalizes newlines. Keep offsets in the original file for consumers
  // that edit source text or display diagnostics, including Windows checkouts.
  const lines = [0]
  const original = [0]
  for (const match of raw.matchAll(/\r\n?|\n/g)) original.push(match.index + match[0].length)
  for (const match of markdown.matchAll(/\n/g)) lines.push(match.index + 1)
  const prefixLines = header.split('\n').length - 1
  function locate(offset: number) {
    let lo = 0, hi = lines.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (lines[mid] <= offset) lo = mid
      else hi = mid
    }
    const column = offset - lines[lo]
    return { line: prefixLines + lo + 1, column: column + 1, offset: original[prefixLines + lo] + column }
  }
  function span(start: number, end: number): Span {
    const point = locate(start)
    return { line: point.line, column: point.column, start: point.offset, end: locate(end).offset }
  }

  const headings: Heading[] = []
  const snippets: Snippet[] = []
  const assignHeading = headingIds(tokens, source, options.headingIds === 'github' ? provider.githubSlug : undefined)
  const edits: { start: number; end: number; value: string }[] = []
  const refs: { token: Tokens.Link | Tokens.Image | Tokens.Def; start: number; href: string }[] = []
  let bodyStart = 0

  function visit(items: Token[], cursor: number, outer = false) {
    for (const token of items) {
      // Work from lexer tokens so fenced examples and literal code are opaque.
      const offset = markdown.indexOf(token.raw, cursor)
      const start = offset === -1 ? cursor : offset
      cursor = start + token.raw.length
      if (outer && token.type === 'heading') {
        const { depth } = token
        const range = span(start, cursor)
        if (article && depth === 1 && token !== opening)
          throw issue('DOCUMENT_TITLE', 'parse', 'Use only one opening H1 in an article or topic.', { file: source, line: range.line })
        const { id, title } = assignHeading(token as Tokens.Heading, range.line)
        headings.push({ ...range, depth, title, id, anchor: '#' + id })
        if (token === opening) bodyStart = cursor
      }
      if (token.type === 'code') {
        const name = /^\S+\s+@(.+)$/.exec(token.lang?.trim() ?? '')?.[1]
        if (name) {
          const range = span(start, cursor)
          snippets.push({ name, ...range })
          if (token.text || !options.snippets || !Object.hasOwn(options.snippets, name))
            throw issue('DOCUMENT_SNIPPET', 'parse', `Expected an empty fence and a supplied snippet for @${name}.`, {
              file: source, line: range.line,
            })
          const snippet = options.snippets[name]
          let length = 3
          for (const match of snippet.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1)
          const fence = '`'.repeat(length)
          edits.push({ start, end: cursor, value: fence + token.lang.split(/\s/)[0] + ' ' + name + '\n' +
            snippet + (snippet.endsWith('\n') ? '' : '\n') + fence + (token.raw.endsWith('\n') ? '\n' : '') })
        }
      }
      if (token.type === 'link' || token.type === 'image' || token.type === 'def')
        refs.push({ token: token as Tokens.Link | Tokens.Image | Tokens.Def, start, href: token.href })
      if (token.type === 'list') visit(token.items, start)
      else if (token.type === 'table') {
        const table = token as Tokens.Table
        visit([...table.header, ...table.rows.flat()].flatMap(cell => cell.tokens), start)
      } else if ('tokens' in token && token.tokens) visit(token.tokens, start)
    }
  }
  visit(tokens, 0, true)
  const title = String(metadata.title ?? headings.find(h => h.depth === 1)?.title ?? '')
  if (article && !title) throw issue('DOCUMENT_TITLE', 'parse', 'Provide a title or an opening H1.', { file: source })

  function render(link?: Resolve): MarkdownDocument {
    const links: Destination[] = []
    const images: Destination[] = []
    const changes = [...edits]
    for (const { token, start, href: rawHref } of refs) {
      const kind = token.type === 'image' ? 'image' : 'link'
      const href = link ? link(rawHref, kind, source) : publicHref(rawHref, source)
      token.href = href
      if (token.type !== 'def') {
        const record = { rawHref, href, ...span(start, start + token.raw.length) }
        if (kind === 'image') images.push(record)
        else links.push(record)
      }
      if (href !== rawHref) {
        const after = token.type === 'def' ? token.raw.indexOf(']:') : token.raw.lastIndexOf('](')
        const at = after < 0 ? -1 : token.raw.indexOf(rawHref, after + 2)
        if (at >= 0) changes.push({ start: start + at, end: start + at + rawHref.length, value: href })
      }
    }
    let cursor = bodyStart
    let content = ''
    for (const edit of changes.sort((a, b) => a.start - b.start)) {
      if (edit.start < cursor) continue
      content += markdown.slice(cursor, edit.start) + edit.value
      cursor = edit.end
    }
    content += markdown.slice(cursor)
    const head = opening ? renderTokens([opening], options.snippets) : ''
    const body = new Markdown(renderTokens(opening ? tokens.slice(tokens.indexOf(opening) + 1) : tokens, options.snippets))
    return new DocumentFragment(head + body.html, {
      source, raw, metadata, id, slug, locale, title, summary, body, content: content.replace(/^\n+/, ''),
      headings, links, images, snippets, resolve: render,
    })
  }
  return render(options.resolve)
}

/** Import the compiler's own reader in the SSR runner so trusted fragments
 * keep their prototype. No raw author bytes are compiled into JS modules. */
export function documentPlugin(root: string): Plugin {
  return {
    name: 'kiem:documents', enforce: 'pre',
    load(id, options) {
      const file = id.split(/[?#]/, 1)[0]
      if (!options?.ssr && /\.(?:json|ya?ml)$/i.test(file)) {
        const config = readConfig(root)
        if (config.i18n && file.startsWith(resolve(root, 'src/locales') + sep) ||
            dataSources(config.data).some(path => resolve(root, path) === file) ||
            (config.markdown && /\.json$/i.test(file) && existsSync(file.slice(0, -5) + '.md')))
          throw issue('DOCUMENT_CLIENT', 'client', 'Declared data and Markdown sidecars are build-only.', {
            hint: 'Render only the public fields in a static template.',
          })
      }
      if (!/\.md$/i.test(file)) return
      if (!options?.ssr) throw issue('DOCUMENT_CLIENT', 'client', 'Document imports are build-only.', {
        hint: 'Import this source from a static page loader.',
      })
      if (!id.endsWith('.md')) return // Preserve explicit Vite queries such as ?raw.
      requireMarkdown(readConfig(root), relative(root, id))
      this.addWatchFile(id.slice(0, -3) + '.json')
      this.addWatchFile(resolve(root, 'kiem.config.json'))
      return [
        'import { createRequire } from "node:module"',
        'const { readDocument } = createRequire(import.meta.url)(' + JSON.stringify(fileURLToPath(import.meta.url)) + ')',
        'export default await readDocument(' + JSON.stringify(root) + ', ' + JSON.stringify(id) + ')',
      ].join('\n')
    },
  }
}
