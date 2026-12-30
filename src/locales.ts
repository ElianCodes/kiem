import { issue } from './diagnostic.js'
import { isPathSegment } from './path-segments.js'

type Preset = 'blog' | 'docs'
type Outputs = 'rss' | 'llms' | 'llmsFull' | 'search'
type ByLocale = Record<string, string>
export interface I18nConfig {
  default: string
  locales: string[]
  prefix?: 'always' | 'except-default' | 'never'
  bases?: Partial<Record<Preset, ByLocale>>
  indexes?: Partial<Record<Preset, ByLocale>>
  titles?: Partial<Record<Preset, ByLocale>>
  outputs?: Partial<Record<Outputs, ByLocale>>
  directions?: Record<string, 'ltr' | 'rtl'>
  formats?: ByLocale
  shared?: ('author' | 'date')[]
  xDefault?: string
}

function invalid(message: string): never {
  throw issue('I18N_CONFIG', 'config', message, { file: 'kiem.config.json' })
}

function object(input: unknown, key: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Expected an object for i18n.' + key)
  return input as Record<string, unknown>
}

export function localeTag(value: unknown): string {
  if (typeof value === 'string') {
    try {
      const tag = Intl.getCanonicalLocales(value)[0]
      if (tag && new Intl.Locale(tag).baseName === tag) return tag
    } catch { /* use the same diagnostic across supported runtimes */ }
  }
  invalid('Expected a language tag such as "nl-BE".')
}

export function localPath(value: unknown, file: string): string {
  if (typeof value === 'string' && value.startsWith('/') && !value.includes('//')) {
    if (value === '/') return '/'
    const parts = value.slice(1).replace(/\/$/, '').split('/')
    try {
      const decoded = parts.map(segment => decodeURIComponent(segment).normalize('NFC'))
      if (decoded.every(isPathSegment)) return '/' + decoded.join('/')
    } catch { /* diagnose invalid escapes below */ }
  }
  throw issue('I18N_PATH', 'project', 'Expected an absolute local page path with safe segments.', { file })
}

export function parseLocales(input: unknown): I18nConfig {
  const raw = object(input, 'settings')
  for (const key of Object.keys(raw)) {
    if (!['locales', 'default', 'prefix', 'bases', 'indexes', 'titles', 'outputs', 'shared', 'directions', 'formats', 'xDefault'].includes(key))
      invalid('Unknown i18n.' + key + '.')
  }
  if (!Array.isArray(raw.locales) || !raw.locales.length) invalid('Declare at least one locale in i18n.locales.')
  const locales = raw.locales.map(localeTag)
  if (new Set(locales).size !== locales.length) invalid('Duplicate locale after canonicalization.')
  function declared(input: unknown) {
    const tag = localeTag(input)
    if (!locales.includes(tag)) invalid('Add ' + tag + ' to i18n.locales first.')
    return tag
  }
  const config: I18nConfig = { default: declared(raw.default), locales }
  if (raw.prefix !== undefined) {
    if (raw.prefix !== 'always' && raw.prefix !== 'except-default' && raw.prefix !== 'never')
      invalid('Choose "always", "except-default" or "never" for i18n.prefix.')
    config.prefix = raw.prefix
  }
  if (raw.shared !== undefined) {
    if (!Array.isArray(raw.shared) || raw.shared.some(k => k !== 'author' && k !== 'date'))
      invalid('Only "author" and "date" can be shared from a published default edition.')
    config.shared = raw.shared
  }
  if (raw.xDefault !== undefined) config.xDefault = declared(raw.xDefault)
  function values(value: unknown, key: string, transform: (s: string) => string) {
    const result: ByLocale = Object.create(null)
    for (const [locale, text] of Object.entries(object(value, key))) {
      const tag = declared(locale)
      if (Object.hasOwn(result, tag) || typeof text !== 'string') invalid('Invalid or duplicate ' + key + ' for ' + tag + '.')
      result[tag] = transform(text)
    }
    return result
  }
  if (raw.directions !== undefined) config.directions = values(raw.directions, 'directions', s => {
    if (s !== 'rtl' && s !== 'ltr') invalid('Expected "rtl" or "ltr".')
    return s
  }) as I18nConfig['directions']
  if (raw.formats !== undefined) config.formats = values(raw.formats, 'formats', localeTag)
  for (const key of ['bases', 'indexes', 'titles', 'outputs'] as const) {
    if (raw[key] === undefined) continue
    const maps: Record<string, ByLocale> = {}
    for (const [name, value] of Object.entries(object(raw[key], key))) {
      const output = key === 'outputs'
      if (!(output ? ['rss', 'search', 'llms', 'llmsFull'] : ['blog', 'docs']).includes(name))
        invalid('Unknown i18n.' + key + '.' + name + '.')
      maps[name] = values(value, key + '.' + name, text => {
        if (key === 'titles') {
          // A title can also occupy a single heading line in llms.txt or an XML element.
          if (!text.trim() || /[\p{Cc}\p{Cs}\u2028\u2029\uFFFE\uFFFF]/u.test(text))
            invalid('Use a nonempty, single-line title in i18n.titles.' + name + '.')
          return text
        }
        if (output) {
          const ext = name === 'rss' ? '.xml' : name === 'search' ? '.json' : '.txt'
          if (!/^\/(?:[\w-]+\/)*[\w-]+\.[a-z]+$/.test(text) || !text.endsWith(ext)) invalid('Invalid ' + name + ' output.')
          return text
        }
        const base = localPath(text, 'kiem.config.json')
        if (key === 'bases' && base === '/') invalid('Use a section base with at least one segment.')
        return base
      })
    }
    config[key] = maps
  }
  return config
}

export function localEdition(config: I18nConfig, locale: string, name: Preset, base: string) {
  const prefix = config.prefix === 'never' || config.prefix !== 'always' && locale === config.default ? '' : '/' + locale
  const section = prefix + (config.bases?.[name]?.[locale] ?? base)
  const script = new Intl.Locale(locale).maximize().script
  const dir = config.directions?.[locale] ?? (script && ['Arab', 'Hebr', 'Thaa', 'Nkoo', 'Adlm', 'Syrc', 'Rohg'].includes(script) ? 'rtl' : 'ltr')
  return {
    config, locale, prefix, originalBase: base, base: section, index: config.indexes?.[name]?.[locale] ?? section,
    dir, format: config.formats?.[locale] ?? locale, title: config.titles?.[name]?.[locale],
    output: (name: Outputs, path: string) => config.outputs?.[name]?.[locale] ?? path,
  }
}
export type LocalEdition = ReturnType<typeof localEdition>

// Only configured filename suffixes select a language. Directories are opaque.
export function classify(file: string, config: I18nConfig) {
  const match = /\.([^.\/]+)\.md$/.exec(file)
  const suffix = match && config.locales.find(tag => tag.toLowerCase() === match[1].toLowerCase())
  return { locale: suffix || config.default, neutral: suffix ? file.slice(0, -suffix.length - 4) + '.md' : file }
}
