import { contentRoot } from './content-files.js'
import { contentProviders, sourceRoots } from './content-providers.js'
import { issue, type Diagnostic } from './diagnostic.js'
import { classify, localeTag, parseLocales, type I18nConfig } from './locales.js'
import { prepareMessages } from './messages.js'
import { initLocales, readConfig, readSite } from './scaffold.js'
import { files } from './route-files.js'
import { linkFor } from './publication.js'

type Options = { locales?: string; locale?: string; key?: string; write?: boolean }
function usage(text: string): never { throw issue('USAGE', 'cli', text) }

const translationCodes = {
  missing: { code: 'I18N_MISSING', phase: 'check' },
  stale: { code: 'I18N_STALE', phase: 'check' },
  unknown: { code: 'I18N_UNKNOWN', phase: 'check' },
} as const

export function translationDiagnostics(root: string, strict: boolean) {
  const config = readConfig(root, { inspectOnly: true }).i18n
  if (!config) {
    if (strict) usage('Configure i18n before using --i18n.')
    return []
  }
  const diagnostics: Diagnostic[] = []
  for (const entry of prepareMessages(root, config).entries) {
    if (entry.status === 'current') continue
    const [range, ...others] = entry.ranges
    diagnostics.push({ ...range, ...translationCodes[entry.status], severity: strict ? 'error' : 'warning', origin: 'source',
      message: entry.locale + ' · ' + entry.key + ' · ' + entry.status,
      related: others.map(r => ({ ...r, message: 'Same source text.' })),
      hint: entry.status === 'missing' ? 'Add a translation to ' + entry.file + '.'
        : 'Review the text in ' + entry.file + ', then run kiem i18n review --locale ' + entry.locale + ' --key ' + entry.key + ' --write.',
    })
  }
  return diagnostics
}

function reclassified(root: string, folders: string[], config: I18nConfig) {
  const changes = []
  for (const folder of folders) {
    for (const file of files(contentRoot(root, folder))) {
      if (!file.endsWith('.md')) continue
      const { locale, neutral } = classify(file, config)
      if (neutral !== file) changes.push({ file: folder + '/' + file, locale, stem: neutral.slice(0, -3) })
    }
  }
  return changes
}

export async function i18nCommand(root: string, action: string, options: Options) {
  const project = readConfig(root, { inspectOnly: true })
  const folders = sourceRoots(project)
  const write = !!options.write
  const lines: string[] = []
  if (action === 'init' || action === 'preview') {
    if (options.locale !== undefined || options.key !== undefined || action === 'preview' && write)
      usage('Use kiem i18n init --locales en,nl [--write] or kiem i18n preview.')
    if (action === 'init' && project.i18n) usage('Edit the existing i18n configuration in kiem.config.json.')
    const list = options.locales?.split(',').map(s => s.trim())
    const config = list ? parseLocales({ default: list[0], locales: list }) : project.i18n
    if (!config) usage('Choose the default language first, for example --locales en,nl,fr.')
    const changes = reclassified(root, folders, config)
    lines.push('Default ' + config.default + ' · ' + config.locales.join(', '),
      ...changes.map(c => c.file + ' → ' + c.stem + ' (' + c.locale + ')'))
    if (write) initLocales(root, config)
    lines.push(write ? 'Updated kiem.config.json.' : 'Preview only. No files written.')
    return { fields: { action, config, changes, written: write ? ['kiem.config.json'] : [] }, text: lines.join('\n') }
  }
  if (!['extract', 'status', 'missing', 'stale', 'review'].includes(action) || options.locales !== undefined)
    usage('Choose init, preview, extract, status, missing, stale or review. See kiem i18n --help.')
  const config = project.i18n
  if (!config) usage('Start with kiem i18n init --locales en,nl.')
  const locale = options.locale === undefined ? undefined : localeTag(options.locale)
  if (locale && !config.locales.includes(locale)) usage('Configured locales: ' + config.locales.join(', '))
  if (options.key !== undefined && action !== 'review' || write && !['extract', 'review'].includes(action) ||
      locale && action === 'extract') usage('Only extract and review accept --write. Extraction updates all locales.')
  const messages = prepareMessages(root, config)
  const entries = messages.entries.filter(e =>
    (!locale || e.locale === locale) && (!options.key || e.key === options.key) &&
    (action !== 'missing' && action !== 'stale' || e.status === action))
  const editions: { sourceSet: string; id: string; version: string | null; locale: string; href: string | null }[] = []
  let changes: string[] = []
  let written: string[] = []
  if (action === 'extract') {
    changes = messages.changes
    if (write) written = messages.write()
  } else if (action === 'review') {
    if (!locale || !options.key) usage('Choose --locale and --key for a single review.')
    changes = messages.review(locale, options.key, write)
    if (write) written = changes
  } else {
    // Enumerate provider documents only. No developer-supplied page loaders run.
    const { providers, overrides } = await contentProviders(root, project, readSite(root))
    const groups = new Map<string, Map<string, string>>()
    for (const entry of [...providers.flatMap(p => p.entries), ...overrides]) {
      if (entry.draft || !entry.document) continue
      const { sourceSet, id, version, locale } = entry.edition
      const group = JSON.stringify([sourceSet, id, version])
      const urls = groups.get(group) ?? new Map<string, string>()
      urls.set(locale!, linkFor(entry.path, project.trailingSlash))
      groups.set(group, urls)
    }
    for (const [group, urls] of groups) {
      const [sourceSet, id, version] = JSON.parse(group)
      for (const tag of locale ? [locale] : config.locales)
        editions.push({ sourceSet, id, version, locale: tag, href: urls.get(tag) ?? null })
    }
  }
  for (const e of entries) {
    const where = e.ranges.map(r => r.file + ':' + r.line + ':' + r.column + '–' + r.endLine + ':' + r.endColumn)
    lines.push(e.locale + ' · ' + e.key + ' · ' + e.status + (e.addition ? ' (+)' : '') + ' · ' + where.join(', '))
  }
  for (const e of editions) lines.push(e.sourceSet + '/' + e.id + (e.version ? ' @ ' + e.version : '') +
    ' · ' + e.locale + ' · ' + (e.href ?? 'unavailable'))
  if (action === 'extract' || action === 'review')
    lines.push(...(write ? written : changes).map(f => (write ? 'Updated ' : 'Would update ') + f),
      write ? written.length + ' files changed.' : 'Preview only. Pass --write to apply.')
  return { fields: { action, entries, editions, changes, written }, text: lines.join('\n') || 'No matching messages.' }
}
