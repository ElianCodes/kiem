import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Token, Tokens } from 'marked'
import { parseFragment } from 'parse5'
import type { Plugin } from 'vite'
import { parseJson, parseYaml } from './data.js'
import { issue } from './diagnostic.js'
import { markdownEntry } from './markdown.js'
import { escape, Markdown } from './markup.js'
import { requireMarkdown } from './route-files.js'
import { readConfig } from './scaffold.js'
import { highlight } from './template.js'

interface Span { line: number; column: number; start: number; end: number }
interface Destination extends Span { rawHref: string; href: string }
interface Heading extends Span { id: string; anchor: string; title: string; depth: number }
interface Snippet extends Span { name: string }
type Resolve = (href: string, kind: 'link' | 'image', source: string) => string
interface Options {
  sourceRoot?: string
  mode?: 'article' | 'docs' | 'fragment'
  snippets?: Record<string, string>
  resolve?: Resolve
}

/** Static author input. The document renders in full. Its body omits the opening title. */
export interface MarkdownDocument extends Markdown {
  readonly source: string
  readonly raw: string
  readonly metadata: Record<string, unknown>
  readonly id: string
  readonly slug: string
  readonly locale: string | null
  readonly title: string
  readonly summary: string
  readonly body: Markdown
  readonly content: string
  readonly headings: Heading[]
  readonly links: Destination[]
  readonly images: Destination[]
  readonly snippets: Snippet[]
  /** Rebind destinations after all public routes are known, without another file read or parse. */
  resolve(resolve: Resolve): MarkdownDocument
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

function text(tokens: Token[]): string {
  return tokens.map(token => {
    if (token.type === 'html') return ''
    if ('tokens' in token && token.tokens) return text(token.tokens)
    const value: string = 'text' in token ? token.text : token.raw
    if (token.type !== 'text' || !value.includes('&')) return value
    return parseFragment(value.replaceAll('<', '&lt;')).childNodes.map(n => 'value' in n ? n.value : '').join('')
  }).join('')
}

function publicHref(href: string, source: string) {
  if (!href || /^(?:[a-z][\w+.-]*:|[/?#])/i.test(href)) return href
  const url = new URL(href, 'https://kiem.invalid/' + source.split('/').map(encodeURIComponent).join('/'))
  return url.pathname.startsWith('/public/') ? url.pathname.slice('/public'.length) + url.search + url.hash : href
}

export async function readDocument(root: string, file: string, options: Options = {}): Promise<MarkdownDocument> {
  const provider: typeof import('@kiemlabs/markdown') = await import(markdownEntry(root))
  const { renderTokens } = provider.content({ escape, highlight })
  if (!provider.tokenize || !renderTokens)
    throw issue('INCOMPATIBLE_INTEGRATION', 'config', 'Update @kiemlabs/markdown to use document imports.', {
      file: 'kiem.config.json', hint: 'Run kiem add markdown to install the matching provider.',
    })
  const path = resolve(root, file)
  const dir = resolve(root, options.sourceRoot ?? '.')
  const source = relative(root, path).split(sep).join('/')
  if (!source.endsWith('.md')) throw issue('DOCUMENT_SOURCE', 'project', 'Expected a Markdown file.', { file: source })
  const raw = read(root, dir, path, source)
  const startsWithHeader = /^\uFEFF?---[ \t]*\r?\n/.test(raw)
  const front = startsWithHeader && /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(raw)
  if (startsWithHeader && !front)
    throw issue('DOCUMENT_FRONTMATTER', 'parse', 'Missing closing --- in frontmatter.', { file: source, line: 1 })
  const header = front ? front[0] : ''
  const metadata = front && front[1].trim() ? record(parseYaml(front[1], source, provider.yaml, 1), source) : {}
  const sidecar = source.slice(0, -3) + '.json'
  const sidePath = resolve(root, sidecar)
  const fields = lstatSync(sidePath, { throwIfNoEntry: false })
    ? record(parseJson(read(root, dir, sidePath, sidecar), sidecar), sidecar) : {}
  for (const [key, value] of Object.entries(fields)) {
    if (Object.hasOwn(metadata, key))
      throw issue('DUPLICATE_DOCUMENT_FIELD', 'parse', `Metadata field "${key}" has two owners.`, {
        file: sidecar, related: [{ file: source, message: 'Declared in the document frontmatter.' }],
      })
    Object.defineProperty(metadata, key, { value, enumerable: true })
  }
  for (const key of ['title', 'id', 'slug', 'locale', 'summary', 'description', 'draft']) {
    const value = metadata[key]
    if (value !== undefined && (key === 'draft' ? typeof value !== 'boolean' : typeof value !== 'string' || !value.trim()))
      throw issue('DOCUMENT_METADATA', 'parse', `Invalid "${key}" metadata.`, { file: Object.hasOwn(fields, key) ? sidecar : source })
  }
  const id = (metadata.id as string | undefined) ?? relative(dir, path).slice(0, -3).split(sep).join('/')
  const slug = (metadata.slug as string | undefined) ?? basename(path, '.md').toLowerCase()
  const locale = (metadata.locale as string | undefined) ?? null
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
  function location(offset: number) {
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
    const point = location(start)
    return { line: point.line, column: point.column, start: point.offset, end: location(end).offset }
  }

  const headings: Heading[] = []
  const snippets: Snippet[] = []
  const explicitIds = new Set<string>()
  for (const token of tokens) {
    if (token.type !== 'heading' || token.tokens?.length !== 1) continue
    const part = token.tokens[0]
    if (part.type === 'link' && part.href.startsWith('#')) explicitIds.add(part.href.slice(1))
  }
  const taken = new Map<string, number>()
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
        const heading = token as Tokens.Heading
        const part = heading.tokens.length === 1 ? heading.tokens[0] : undefined
        const explicit = part?.type === 'link' && part.href.startsWith('#') ? part.href.slice(1) : undefined
        if (explicit !== undefined) heading.tokens = (part as Tokens.Link).tokens
        const title = text(heading.tokens).trim()
        const range = span(start, cursor)
        if (article && depth === 1 && token !== opening)
          throw issue('DOCUMENT_TITLE', 'parse', 'Use only one opening H1 in an article or topic.', { file: source, line: range.line })
        if (explicit !== undefined && (!explicit || /[\s#]/.test(explicit)))
          throw issue('DOCUMENT_HEADING', 'parse', 'Expected a non-empty heading ID without spaces.', { file: source, line: range.line })
        const base = explicit ?? (title.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '') || 'section')
        let id = base
        if (explicit && taken.has(base))
          throw issue('DOCUMENT_HEADING', 'parse', `Duplicate heading #${base}.`, {
            file: source, line: range.line, related: [{ file: source, line: taken.get(id), message: 'First heading.' }],
          })
        for (let i = 2; taken.has(id) || (!explicit && explicitIds.has(id)); i++) id = base + '-' + i
        taken.set(id, range.line)
        Object.assign(token, { anchorId: id })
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
      if (!/\.md(?:\?|$)/i.test(id)) return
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
