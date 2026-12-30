// Design experiment only. These records are inputs to the internal publication fixture.
import { planPublication } from '../../../lib/publication.js'
import { redirectConfig } from '../../../lib/redirects.js'

export const site = 'https://routes.example'
export const template = `<!doctype html><html data-bind-lang="locale"><head>
<title>{{ title }}</title>
<link rel="canonical" data-bind-href="canonical">
<meta property="og:url" data-bind-content="canonical">
<link data-each="item of editions" rel="alternate" data-bind-hreflang="item.locale" data-bind-href="item.url">
</head><body><h1>{{ title }}</h1><p>{{ original }}</p>
<nav><a data-route="authored" data-bind-href="home">Home</a>
<a data-each="item of switches" data-bind-hreflang="item.locale" data-bind-href="item.href">{{ item.locale }}</a></nav>
</body></html>`

export const prefixes = { nl: '/nl', en: '/en', fr: '/fr' }
export function fixture() {
  return [
    { name: 'home', template: 'home.kiem', id: 'home', locale: 'nl', path: '/thuis',
      aliases: ['/home/', '/thuis', '/nl/home/'], title: 'Thuis' },
    { name: 'home', template: 'home.kiem', id: 'home', locale: 'en', path: '/home', title: 'Home' },
    { name: 'wedding', template: 'wedding/[city].kiem', id: 'ghent', locale: 'nl', path: '/trouwen/gent',
      params: { city: 'gent' }, title: 'Trouwen in Gent' },
    { name: 'wedding', template: 'wedding/[city].kiem', id: 'ghent', locale: 'fr', path: '/mariage/gand',
      params: { city: 'gent' }, title: 'Mariage à Gand', aliases: ['/fr/ceremonie/gand'] },
    { name: 'tag', template: 'blog/tags/[tag].kiem', id: 'open', locale: null, path: '/blog/tags/open-source',
      params: { tag: 'open source' }, aliases: ['/blog/tags/open%20source'], title: 'Open source' },
  ]
}

// A name selects a template. A translation needs an exact edition of the same document.
export function plan(rows, prefix, slash) {
  const names = new Map()
  const entries = rows.map(row => {
    const { name, template, locale, path, id, params = {}, draft } = row
    if (names.has(name) && names.get(name) !== template)
      throw Error(`Duplicate name ${name} in ${names.get(name)} and ${template}`)
    names.set(name, template)
    const base = locale === null ? '' : prefix[locale]
    if (base === undefined) throw Error('Missing prefix for ' + locale)
    return {
      template, params, draft, path: (base + (path === '/' ? '' : path)) || '/',
      edition: { sourceSet: 'pages', id, locale, version: null },
      sources: [`src/editions/${id}.${locale ?? 'default'}.json`], data: {},
    }
  })
  const provider = { templates: [...new Set(names.values())], entries }
  const index = planPublication([provider], slash)
  const bindings = [...index.templates.values()].flat()
  const home = locale => bindings.find(b => b.template === 'src/pages/' + names.get('home') && b.edition.locale === locale)
  const owners = new Map(bindings.map(b => [b.path.toLowerCase(), b.sources[0]]))
  const redirects = []
  for (const [i, entry] of entries.entries()) {
    if (entry.draft) continue
    const row = rows[i]
    const { locale } = entry.edition
    const current = bindings.find(b => b.path === entry.path)
    const editions = index.translations(current).map(b =>
      ({ locale: b.edition.locale, href: b.href, url: new URL(b.href, site).href }))
    entry.data = {
      title: row.title, locale: locale ?? 'nl', original: JSON.stringify(current.params),
      canonical: new URL(current.href, site).href, home: (home(locale) ?? home('nl')).href,
      editions: locale ? editions : [], switches: editions.filter(item => item.locale !== locale),
    }
    for (const from of row.aliases ?? []) {
      const rule = { from, to: current.href, status: 301 }
      const normalized = redirectConfig({ redirects: [rule] }).redirects[0]
      const key = decodeURIComponent(normalized.from).replace(/\/$/, '').toLowerCase() || '/'
      const owner = current.sources[0] + ' alias ' + from
      if (owners.has(key)) throw Error(owner + ' conflicts with ' + owners.get(key))
      owners.set(key, owner)
      redirects.push(normalized)
    }
  }
  return { providers: [provider], bindings, redirects }
}
