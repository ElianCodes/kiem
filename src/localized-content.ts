import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { issue } from './diagnostic.js'
import { localEdition, localPath, type I18nConfig } from './locales.js'
import { escape } from './markup.js'
import { linkFor, translationGroup, type Binding, type Provider, type PublicationEntry } from './publication.js'
import type { RedirectConfig } from './redirects.js'

type Choice = { name: string; href: string; locale: string; current: string | null }

export function connectEditions(
  config: I18nConfig, name: 'blog' | 'docs', settings: Record<string, unknown>, provider: Provider,
  slash: RedirectConfig['trailingSlash'],
) {
  const groups = new Map<string, PublicationEntry[]>()
  const labels = new Map(config.locales.map(locale => [
    locale, new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale,
  ]))
  for (const entry of provider.entries) {
    const key = translationGroup(entry.template, entry.edition)
    const group = groups.get(key) ?? []
    group.push(entry)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    for (const entry of group) {
      const locale = entry.edition.locale!
      const local = localEdition(config, locale, name, String(settings.base ?? '/' + name))
      entry.data.i18n = { locale, dir: local.dir, index: linkFor(local.index, slash), partial: group.length < config.locales.length }
      entry.data.translations = group.map(sibling => ({
        name: labels.get(sibling.edition.locale!)!, locale: sibling.edition.locale!,
        href: linkFor(sibling.path, slash), current: sibling === entry ? 'page' : null,
      }))
    }
  }
}

export function editionAliases(providers: Provider[], slash: RedirectConfig['trailingSlash']) {
  const rules: NonNullable<RedirectConfig['redirects']> = []
  const owners = new Map<string, string>()
  function claim(path: string, entry: PublicationEntry) {
    const key = path.normalize('NFC').toLowerCase()
    const file = entry.sources[0] ?? 'src/pages/' + entry.template
    const previous = owners.get(key)
    if (previous) throw issue('DUPLICATE_OUTPUT', 'project', 'Conflicting localized output at ' + path + '.', {
      file, route: path, related: [{ file: previous, message: 'First owner.' }],
    })
    owners.set(key, file)
  }
  for (const entry of providers.flatMap(p => p.entries)) {
    if (entry.draft) continue
    claim(entry.path, entry)
    const aliases = entry.document?.metadata.aliases
    if (aliases === undefined) continue
    const file = entry.document!.source
    if (!Array.isArray(aliases)) throw issue('I18N_PATH', 'project', 'Expected a list of absolute aliases.', { file })
    for (const raw of aliases) {
      const path = localPath(raw, file)
      claim(path, entry)
      rules.push({ from: linkFor(path, raw.endsWith('/') ? 'always' : 'never'), to: linkFor(entry.path, slash), status: 301 })
    }
  }
  return rules
}

// Change only the document attributes and head at their parsed source offsets.
// Rendering user markup back from a DOM would also rewrite unrelated HTML.
export function localeMarkup(html: string, binding: Binding, config: I18nConfig, site?: string) {
  const { locale, dir } = binding.data!.i18n as { locale: string; dir: string }
  const translations = binding.data!.translations as Choice[]
  const fail = (message: string): never => {
    throw issue('I18N_WRAPPER', 'render', message, { file: binding.template, route: binding.path, edition: binding.edition })
  }
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const root = doc.childNodes.find((n): n is DOM.Element => n.nodeName === 'html')!
  const start = root.sourceCodeLocation?.startTag
  if (!start) return fail('Add an html element to the localized document.')
  const edits: { start: number; end: number; value: string }[] = []
  for (const [name, expected] of [['lang', locale], ['dir', dir]]) {
    const value = root.attrs.find(a => a.name === name)?.value
    // The starter wrapper has a literal English default. Treat it as a
    // placeholder when switching an existing project to localized publishing.
    if (value && value !== expected && !(name === 'lang' && value === 'en'))
      fail('Use data-bind-' + name + '="i18n.' + (name === 'lang' ? 'locale' : 'dir') + '" or omit ' + name + '.')
    const attr = root.sourceCodeLocation?.attrs?.[name]
    edits.push({ start: attr?.startOffset ?? start.endOffset - 1, end: attr?.endOffset ?? start.endOffset - 1,
      value: (attr ? '' : ' ') + name + '="' + escape(expected) + '"' })
  }
  if (site) {
    const head = root.childNodes.find((n): n is DOM.Element => n.nodeName === 'head')!
    const links = head.childNodes.filter((n): n is DOM.Element => n.nodeName === 'link')
    const get = (link: DOM.Element, key: string) => link.attrs.find(a => a.name === key)?.value
    const canonical = links.filter(link => get(link, 'rel')?.toLowerCase() === 'canonical')
    const target = new URL(binding.href, site).href
    if (canonical.length > 1 || canonical.length && get(canonical[0], 'href') !== target)
      fail('Use the resolved self-canonical URL from meta.canonical.')
    if (links.some(link => get(link, 'hreflang') !== undefined))
      fail('Remove manual hreflang links. Kiem emits the published alternates.')
    let tags = canonical.length ? '' : '<link rel="canonical" href="' + escape(target) + '">'
    function alternate(tag: string, href: string) {
      tags += '<link rel="alternate" hreflang="' + escape(tag) + '" href="' + escape(new URL(href, site).href) + '">'
    }
    for (const choice of translations) alternate(choice.locale, choice.href)
    const preferred = translations.find(c => c.locale === config.xDefault)
    if (preferred) alternate('x-default', preferred.href)
    const at = head.sourceCodeLocation?.startTag?.endOffset ?? start.endOffset
    edits.push({ start: at, end: at, value: head.sourceCodeLocation ? tags : '<head>' + tags + '</head>' })
  }
  for (const e of edits.sort((a, b) => b.start - a.start)) html = html.slice(0, e.start) + e.value + html.slice(e.end)
  return html
}
