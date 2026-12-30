import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Tokenizer, TokenizerMode } from 'parse5'
import { location, parseJson } from './data.js'
import { issue } from './diagnostic.js'
import { localeTag, type I18nConfig } from './locales.js'
import { escape } from './markup.js'
import { files } from './route-files.js'
import type { TemplateElement } from './template.js'

type Range = { file: string; line: number; column: number; endLine: number; endColumn: number }
type Source = { source: string; fingerprint: string; ranges: Range[] }
type SourceRecord = Source & { reviewed?: Record<string, string> }
export interface MessageEntry extends Source {
  key: string
  locale: string
  file: string
  translation?: string
  baseline?: string
  status: 'current' | 'stale' | 'missing' | 'unknown'
  addition: boolean
}

const metadata = 'src/locales/_messages.json'
const marker = 'data-i18n'
const raw = new Set(['script', 'style', 'iframe', 'xmp', 'noembed', 'noframes', 'noscript', 'plaintext'])
const conflicts = new Set(['lang', 'data-bind-lang', 'data-bind-data-i18n', 'data-text', 'data-markdown', 'data-value', 'data-model', 'data-syntax'])
type Mark = { key: string; tag: string; start: number; end: number }

// Tokenize authored bytes before HTML tree repair. A component can close with
// /> and a layout can contain named slots. Never scan a rendered response.
function collect(file: string, html: string, sources: Map<string, Source>, marks: Map<string, Mark>) {
  let open: { key: string; tag: string; start: number; text: string; at: Range } | undefined
  function range(start: number, end: number) {
    const until = location(file, html, end)
    return { ...location(file, html, start), endLine: until.line, endColumn: until.column }
  }
  function invalid(at: Range): never {
    throw issue('I18N_TEXT', 'compile', 'data-i18n needs one nonempty literal text node.', {
      ...at, hint: 'Use a plain element such as <span data-i18n="nav.home">Home</span>. Leave lang to Kiem.',
    })
  }
  function text({ chars }: { chars: string }) {
    if (open) open.text += chars
  }
  function boundary() {
    if (open) invalid(open.at)
  }
  const tokenizer = new Tokenizer({ sourceCodeLocationInfo: true }, {
    onCharacter: text, onWhitespaceCharacter: text, onNullCharacter: boundary,
    onComment: boundary, onDoctype: boundary, onEof: boundary,
    onStartTag(token) {
      boundary()
      const { tagName, attrs } = token
      const loc = token.location!
      const tag = html.slice(loc.startOffset + 1, loc.startOffset + 1 + tagName.length)
      if (tagName === 'script') tokenizer.state = TokenizerMode.SCRIPT_DATA
      else if (tagName === 'plaintext') tokenizer.state = TokenizerMode.PLAINTEXT
      else if (raw.has(tagName)) tokenizer.state = TokenizerMode.RAWTEXT
      else if (tagName === 'textarea' || tagName === 'title') tokenizer.state = TokenizerMode.RCDATA
      const attr = attrs.find(a => a.name === marker)
      if (!attr) return
      const { startOffset, endOffset } = loc.attrs![marker]
      const at = range(startOffset, endOffset)
      const key = attr.value
      if (!/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(key))
        throw issue('I18N_KEY', 'compile', 'Use a literal message key such as nav.home.', at)
      if (token.selfClosing || raw.has(tagName) || /^[A-Z]/.test(tag) || ['textarea', 'slot', 'template'].includes(tagName)
        || attrs.some(a => conflicts.has(a.name))) invalid(at)
      marks.set(file + ':' + at.line + ':' + at.column, {
        key, tag, start: startOffset - loc.startOffset, end: endOffset - loc.startOffset,
      })
      open = { key, tag: tagName, start: loc.endOffset, text: '', at }
    },
    onEndTag(token) {
      if (!open) return
      const { tag, key, text: source, start, at } = open
      if (tag !== token.tagName || !source.trim() || source.includes('{{')) invalid(at)
      const span = range(start, token.location!.startOffset)
      const prior = sources.get(key)
      if (prior && prior.source !== source)
        throw issue('I18N_CONFLICT', 'compile', 'Conflicting default text for "' + key + '".', {
          ...span, related: [{ ...prior.ranges[0], message: 'First default text.' }],
          hint: 'Use a different key or make both defaults identical.',
        })
      if (prior) prior.ranges.push(span)
      else sources.set(key, { source, fingerprint: createHash('sha256').update(source).digest('hex'), ranges: [span] })
      open = undefined
    },
  })
  tokenizer.write(html, true)
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function invalidCatalog(file: string): never {
  throw issue('I18N_CATALOG', 'project', 'Invalid message catalog.', {
    file, hint: file === metadata ? 'Restore the source and review metadata.' : 'Use a flat JSON object of message keys and string values.',
  })
}

function serialize(records: Map<string, SourceRecord>) {
  const sorted = Object.fromEntries([...records.keys()].sort().map(key => [key, records.get(key)]))
  return JSON.stringify(sorted, null, 2) + '\n'
}

// Only append new placeholders. Preserve existing values, key order, spelling
// and escapes even when the translator uses a different JSON formatter.
function append(text: string | undefined, additions: string[]) {
  const original = text ?? '{}\n'
  const close = original.lastIndexOf('}')
  const prefix = original.slice(0, close).trimEnd()
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const rows = additions.map(key => '  ' + JSON.stringify(key) + ': ""')
  return prefix + (prefix.endsWith('{') ? '' : ',') + eol + rows.join(',' + eol) + eol + original.slice(close)
}

export function prepareMessages(root: string, config: I18nConfig) {
  function check(file: string, directory = true) {
    const info = lstatSync(join(root, file), { throwIfNoEntry: false })
    if (info && !(directory ? info.isDirectory() : info.isFile()))
      throw issue('I18N_FILE', 'project', 'Use regular files and directories for UI messages.', { file })
    return !!info
  }
  const sources = new Map<string, Source>()
  const marks = new Map<string, Mark>()
  check('src')
  for (const dir of ['src/pages', 'src/layouts', 'src/components']) {
    if (!check(dir)) continue
    for (const name of files(join(root, dir))) {
      if (!name.endsWith('.kiem')) continue
      const file = dir + '/' + name
      const html = readFileSync(join(root, file), 'utf8')
      if (/data-i18n/i.test(html)) collect(file, html, sources, marks)
    }
  }

  const before = new Map<string, string | undefined>()
  function read(file: string) {
    check('src')
    check('src/locales')
    if (!check(file, false)) return
    const bytes = readFileSync(join(root, file))
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { invalidCatalog(file) }
  }
  function load(file: string) {
    const text = read(file)
    before.set(file, text)
    if (text === undefined) return {}
    const data = parseJson(text, file)
    if (!object(data)) invalidCatalog(file)
    return data
  }
  let records = new Map<string, SourceRecord>()
  for (const [key, row] of Object.entries(sources.size ? load(metadata) : {})) {
    if (!object(row) || typeof row.source !== 'string' || typeof row.fingerprint !== 'string' || !Array.isArray(row.ranges)
      || (row.reviewed !== undefined && (!object(row.reviewed) || Object.values(row.reviewed).some(v =>
        typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v))))) invalidCatalog(metadata)
    records.set(key, row as SourceRecord)
  }

  const entries: MessageEntry[] = []
  const byLocale = new Map<string, Map<string, MessageEntry>>()
  const additions = new Map<string, string>()
  const keys = [...sources.keys()].sort()
  for (const locale of config.locales) {
    const original = locale === config.default
    const file = original ? metadata : 'src/locales/' + localeTag(locale) + '.json'
    const catalog = new Map(Object.entries(original || !keys.length ? {} : load(file)))
    for (const value of catalog.values()) if (typeof value !== 'string') invalidCatalog(file)
    const group = new Map<string, MessageEntry>()
    byLocale.set(locale, group)
    const added: string[] = []
    for (const key of keys) {
      const current = sources.get(key)!
      const baseline = records.get(key)?.reviewed?.[locale]
      const translation = original ? current.source : catalog.get(key) as string | undefined
      const addition = original ? !records.has(key) : !catalog.has(key)
      const status = original ? 'current' : !translation?.trim() ? 'missing'
        : !baseline ? 'unknown' : baseline === current.fingerprint ? 'current' : 'stale'
      const entry: MessageEntry = { key, locale, file, ...current, translation, baseline, status, addition }
      group.set(key, entry)
      entries.push(entry)
      if (addition && !original) added.push(key)
    }
    if (added.length) additions.set(file, append(before.get(file), added))
  }

  function extract(write: boolean) {
    const next = new Map(records)
    for (const key of keys) {
      const reviewed = records.get(key)?.reviewed
      next.set(key, { ...sources.get(key)!, ...(reviewed && { reviewed }) })
    }
    const plan = new Map<string, string>()
    const text = serialize(next)
    if (keys.length && before.get(metadata) !== text) plan.set(metadata, text)
    for (const [file, text] of additions) if (before.get(file) !== text) plan.set(file, text)
    if (!write) return [...plan.keys()]
    const written = apply(plan)
    records = next
    return written
  }

  function apply(updates: Map<string, string>) {
    if (!updates.size) return []
    for (const [file, text] of before) {
      if (read(file) !== text)
        throw issue('I18N_CHANGED', 'project', 'Catalog changed after preview. Run the command again.', { file })
    }
    mkdirSync(join(root, 'src/locales'), { recursive: true })
    const changed: string[] = []
    for (const [file, text] of updates) {
      if (before.get(file) === text) continue
      const target = join(root, file)
      const temp = target + '.' + randomUUID() + '.tmp'
      try {
        writeFileSync(temp, text, { flag: 'wx' })
        renameSync(temp, target)
      } finally { rmSync(temp, { force: true }) }
      before.set(file, text)
      changed.push(file)
    }
    return changed
  }

  function review(locale: string, key: string, write = true) {
    const entry = byLocale.get(locale)?.get(key)
    if (!entry || locale === config.default || entry.status === 'missing')
      throw issue('I18N_REVIEW', 'project', 'Choose an existing translation to review.', {
        file: entry?.file ?? metadata, hint: 'Check the locale and key, then fill in the translated string first.',
      })
    if (entry.status === 'current') return []
    const update = new Map(records)
    const source = sources.get(key)!
    update.set(key, { ...source, reviewed: { ...records.get(key)?.reviewed, [locale]: source.fingerprint } })
    if (!write) return [metadata]
    const written = apply(new Map([[metadata, serialize(update)]]))
    records = update
    return written
  }

  function element(node: TemplateElement, file: string, locale: string): TemplateElement {
    const attr = node.attrs.find(a => !a.bind && a.name.toLowerCase() === marker)
    if (!attr?.location) return node
    const mark = marks.get(file + ':' + attr.location.line + ':' + attr.location.column)
    if (!mark || mark.tag !== node.tag || mark.key !== attr.value[0]) return node
    const message = byLocale.get(locale)?.get(mark.key)
    if (!message) return node
    const fallback = message.status === 'missing'
    const attrs = node.attrs.filter(a => a !== attr)
    if (fallback) attrs.push({ name: 'lang', bind: false, value: [config.default] })
    let literalStart = node.literalStart
    if (literalStart) {
      const before = literalStart.slice(0, mark.start)
      literalStart = (fallback ? before + 'lang="' + config.default + '"' : before.trimEnd()) + literalStart.slice(mark.end)
    }
    const children = fallback || locale === config.default ? node.children : [escape(message.translation)]
    return { ...node, attrs, literalStart, children }
  }
  return { entries, changes: extract(false), element, write: () => extract(true), review }
}
