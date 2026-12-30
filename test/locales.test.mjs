import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { analyze, buildSite } from '../lib/build.js'
import { contentTemplates } from '../lib/content-templates.js'
import { classify, parseLocales } from '../lib/locales.js'
import { discoverProject } from '../lib/project.js'
import { add, readConfig } from '../lib/scaffold.js'

const locales = { default: 'en', locales: ['nl', 'en', 'fr'], shared: ['date', 'author'],
  bases: { blog: { nl: '/artikels' }, docs: { nl: '/gids' } } }
const menu = '<nav><a data-each="l of translations" data-bind-href="l.href" data-bind-hreflang="l.locale" data-bind-aria-current="l.current">{{ l.name }}</a></nav>'
function project(t, settings) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-locales-'))
  t.after(() => rmSync(root, { force: true, recursive: true, maxRetries: 3 }))
  function put(file, content) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), content)
  }
  const configure = i18n => put('kiem.config.json', JSON.stringify({ site: 'https://test.example', ...settings, i18n }))
  configure(locales)
  if (settings.blog) {
    put('src/pages/blog/index.kiem', menu + '<main><a data-each="p of posts" data-bind-href="p.href">{{ p.title }}</a></main>')
    put('src/pages/blog/[slug].kiem', menu + '<main><h1>{{ post.title }}</h1><time>{{ post.dateLabel }}</time><div data-markdown="post.body"></div></main>')
  }
  if (settings.docs) {
    put('src/pages/docs/index.kiem', menu + '<main><a data-each="p of pages" data-bind-href="p.href">{{ p.title }}</a></main>')
    put('src/pages/docs/[topic].kiem', menu + '<main><h1>{{ page.title }}</h1><div data-markdown="page.body"></div></main>')
  }
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  return { root, put, configure, read, page: path => new JSDOM(read(path + '/index.html')).window.document }
}

test('filename convention is opt-in and only declared suffixes have meaning', () => {
  const config = parseLocales({ default: 'nl-be', locales: ['en', 'nl-BE'] })
  assert.equal(config.default, 'nl-BE')
  assert.deepEqual(classify('en/start.nl-be.md', config), { neutral: 'en/start.md', locale: 'nl-BE' })
  assert.equal(classify('nl/entry.v3.md', config).neutral, 'nl/entry.v3.md')
  for (const settings of [{ locales: ['EN', 'en'] }, { default: 'de' }, { locales: ['en', 'nl_BE'] },
    { shared: ['draft'] }, { shared: ['title'] }, { bases: { blog: { en: '/%2f' } } }, { prefix: 'guess' }])
    assert.throws(() => parseLocales({ ...locales, ...settings }), e => e.diagnostic.code.startsWith('I18N_'))
})

test('collection titles require declared, unique locale tags and one line of text', t => {
  const { root, configure } = project(t, {})
  const titles = { blog: { 'nl-be': 'Buiten 🌿' }, docs: { EN: 'Reference' } }
  configure({ default: 'en', locales: ['en', 'nl-BE'], titles })
  add(root, ['motion'])
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'kiem.config.json'))).i18n.titles, titles)
  const { i18n } = readConfig(root)
  assert.equal(i18n.titles.blog['nl-BE'], 'Buiten 🌿')
  assert.equal(i18n.titles.docs.en, 'Reference')
  assert.deepEqual(parseLocales(JSON.parse(JSON.stringify(i18n))), i18n)

  const invalid = titles => assert.throws(() => parseLocales({ ...locales, titles }),
    ({ diagnostic: d }) => d.code === 'I18N_CONFIG' && d.phase === 'config' && d.file === 'kiem.config.json')
  for (const map of [null, [], { store: {} }, { blog: [] }, { docs: { nl_BE: 'Gids' } },
    { docs: { de: 'Hilfe' } }, { blog: { NL: 'A', nl: 'B' } }]) invalid(map)
  for (const title of [false, null, 2, {}, '', '  ', 'A\n# Extra', 'A\rB', 'A\u0085B', 'A\u2028B', 'A\u2029B', 'A\0B'])
    invalid({ docs: { en: title } })
})

test('localized collection titles reach HTML, navigation, breadcrumbs and exports only for published editions', async t => {
  const settings = { blog: { title: 'Journal', rss: { title: 'News feed' }, metadata: true, pageSize: 1 },
    docs: { title: 'Manual', version: 'v1', search: true, llms: true } }
  const { root, put, page, read, configure } = project(t, settings)
  for (const name of ['blog/index.kiem', 'blog/[slug].kiem', 'docs/index.kiem', 'docs/[topic].kiem'])
    put('src/pages/' + name, contentTemplates[name])
  put('src/content/blog/notes.md', '---\ndate: 2026-01-03\n---\n# Notes')
  put('src/content/blog/notes.nl.md', '# Notities')
  put('src/content/blog/older.nl.md', '---\ndate: 2026-01-02\n---\n# Eerder')
  put('src/content/blog/notes.fr.md', '---\ndraft: true\n---\n# Secret')
  put('src/content/docs/start.md', '# Start')
  put('src/content/docs/start.nl.md', '# Begin\n\n## Details\n\nTekst')
  const blog = 'Nieuws & <tips>'
  const docs = 'Gids & hulp'
  const titles = { blog: { nl: blog, fr: 'Brouillon' }, docs: { nl: docs, fr: 'Absent' } }
  configure({ ...locales, titles })
  await buildSite(root)
  for (const [path, title] of [['/blog', 'Journal'], ['/docs', 'Manual'], ['/nl/artikels', blog],
    ['/nl/artikels/page/2', blog], ['/nl/gids', docs]]) {
    const index = page(path)
    assert.equal(index.title, title)
    assert.equal(index.querySelector('h1').textContent, title)
  }
  const post = page('/nl/artikels/notes')
  assert.equal(post.title, 'Notities')
  const graph = JSON.parse(post.querySelector('script[type="application/ld+json"]').textContent)
  assert.equal(graph.find(node => node['@type'] === 'BreadcrumbList').itemListElement[1].name, blog)
  const feed = path => new JSDOM(read(path), { contentType: 'text/xml' }).window.document.querySelector('channel')
  assert.equal(feed('/blog.xml').querySelector('title').textContent, 'News feed')
  const nl = feed('/nl/artikels.xml')
  assert.equal(nl.querySelector('title').textContent, blog)
  assert.equal(nl.querySelector('description').textContent, blog)
  assert.equal(nl.querySelector('item title').textContent, 'Notities')
  assert.equal(page('/nl/gids').querySelector('h2').textContent, docs)
  const topic = page('/nl/gids/start')
  assert.equal(topic.querySelector('nav h2').textContent, docs)
  assert.equal(topic.title, 'Begin')
  assert.equal(read('/nl/llms.txt').split('\n')[0], '# ' + docs)
  assert.equal(read('/llms.txt').split('\n')[0], '# Manual')
  assert.match(read('/nl/llms-full.txt'), /^# Begin\n/)
  assert.equal(JSON.parse(read('/nl/gids/search.json'))[0].title, 'Begin')
  assert.equal(existsSync(join(root, 'dist/client/fr')), false)

  const english = () => ['blog/index.html', 'blog.xml', 'docs/index.html', 'llms.txt'].map(read)
  const originals = english()
  configure(locales)
  await buildSite(root)
  assert.deepEqual(english(), originals)
  assert.equal(page('/nl/artikels').title, 'Journal')
  assert.equal(feed('/nl/artikels.xml').querySelector('title').textContent, 'News feed')
  assert.equal(page('/nl/gids').querySelector('h2').textContent, 'Manual')

  settings.docs.navigation = { Basics: ['start'] }
  settings.blog.rss.description = 'About the garden'
  configure({ ...locales, titles: { blog: titles.blog, docs: { en: 'Reference' } } })
  await buildSite(root)
  assert.equal(page('/docs').title, 'Reference')
  assert.equal(page('/nl/gids').title, 'Manual')
  assert.equal(page('/docs').querySelector('h2').textContent, 'Basics')
  assert.equal(feed('/nl/artikels.xml').querySelector('description').textContent, 'About the garden')
})

test('blog publication scopes feeds, shares only approved fields and removes withdrawn siblings', async t => {
  const { root, put, page, read, configure } = project(t, { blog: { rss: true, markdown: true } })
  const post = (extension, text) => put('src/content/blog/notes' + extension + '.md', text)
  const english = '---\ndate: 2026-01-03T00:15:00Z\nauthor: Ada\n---\n# Notes\n\nEnglish'
  post('', english)
  post('.nl', '---\nslug: nieuws\n---\n# Nieuws\n\nNederlands')
  post('.fr', '---\ndraft: true\n---\n# Brouillon\n\nSecret')
  await buildSite(root)
  const nl = page('/nl/artikels/nieuws')
  assert.equal(nl.documentElement.lang, 'nl')
  assert.equal(nl.documentElement.dir, 'ltr')
  assert.equal(nl.querySelector('time').textContent, '3 januari 2026')
  assert.equal(nl.querySelector('[aria-current]').hreflang, 'nl')
  assert.equal(nl.querySelector('link[rel=canonical]').href, 'https://test.example/nl/artikels/nieuws/')
  const alternates = d => [...d.querySelectorAll('link[hreflang]')].map(a => [a.hreflang, a.href])
  assert.deepEqual(alternates(nl), [['nl','https://test.example/nl/artikels/nieuws/'], ['en','https://test.example/blog/notes/']])
  assert.deepEqual(alternates(page('/blog/notes')), alternates(nl))
  assert.doesNotMatch(read('/sitemap.xml'), /fr\/blog/)
  for (const asset of ['fr/blog.xml','fr/blog/index.html','fr/blog/notes.md'])
    assert.equal(existsSync(join(root, 'dist/client', asset)), false)
  assert.match(read('/blog.xml'), /<guid isPermaLink="true">https:\/\/test.example\/blog\/notes\/<\/guid>/)
  assert.doesNotMatch(read('/nl/artikels.xml'), /Notes|Secret/)
  assert.match(read('/nl/artikels/nieuws.md'), /Nederlands/)
  assert.doesNotMatch(read('/blog.xml'), /Nieuws|Secret/)
  const guid = () => read('/nl/artikels.xml').match(/<guid[^>]*>([^<]+)/)[1]
  const before = guid()
  post('.nl', '---\nslug: vandaag\n---\n# Nieuws')
  await buildSite(root)
  assert.equal(guid(), before)
  assert.equal(existsSync(join(root, 'dist/client/nl/artikels/nieuws.md')), false)
  post('', '---\ndraft: true\n---\n# Notes')
  await assert.rejects(analyze(root), e => e.diagnostic.code === 'BLOG_DATE' && e.diagnostic.file.endsWith('notes.nl.md'))
  post('.nl', '---\ndate: 2026-01-03\n---\n# Nieuws')
  configure({ ...locales, prefix: 'always' })
  await buildSite(root)
  assert.equal(alternates(page('/nl/artikels/notes')).length, 1)
  assert.equal(existsSync(join(root, 'dist/client/blog/notes/index.html')), false)
})

test('docs bind Markdown and fragments inside a fixed edition before creating search and text', async t => {
  const { root, put, page, read, configure } = project(t, { docs: { search: true, llms: true, version: 'v1', navigation: { Guide: ['intro','more'] } } })
  configure({ ...locales, locales: ['en', 'nl', 'ar'], xDefault: 'en' })
  const topic = (name, body) => put('src/content/docs/' + name + '.md', body)
  topic('intro', '# English\n\n[Read](more.md#here)')
  topic('intro.nl', '# Begin\n\n[Lees](more.md#hier)')
  topic('more', '# More\n\n## Here\n\nDetails')
  topic('verder.nl', '---\nid: more\nslug: verder\n---\n# Verder\n\n## Hier\n\nUitleg')
  topic('intro.ar', '# مرحبا')
  const { routes } = await discoverProject(root)
  const binding = routes.flatMap(r => [...r.bindings?.values() ?? []]).find(b => b.path === '/nl/gids/intro')
  assert.equal(binding.edition.version, 'v1')
  assert.equal(binding.document.links[0].href, '/nl/gids/verder/#hier')
  await buildSite(root)
  assert.equal(page('/ar/docs/intro').documentElement.dir, 'rtl')
  assert.equal(page('/nl/gids/intro').querySelector('[hreflang=x-default]').href, 'https://test.example/docs/intro/')
  assert.equal(page('/nl/gids/intro').querySelector('main a').getAttribute('href'), '/nl/gids/verder/#hier')
  assert.match(read('/nl/llms-full.txt'), /\/nl\/gids\/verder\/#hier/)
  assert.doesNotMatch(read('/nl/gids/search.json') + read('/nl/llms.txt'), /More|English/)
  assert.doesNotMatch(read('/docs/search.json'), /Verder/)
  topic('verder.nl', '---\nid: more\n---\n# Verder\n\n## Elders')
  await assert.rejects(analyze(root), e => e.diagnostic.code === 'CONTENT_LINK' && e.diagnostic.line === 3 && e.diagnostic.file.endsWith('intro.nl.md'))
  topic('verder.nl', '---\nid: more\ndraft: true\n---\n# Verder')
  await assert.rejects(analyze(root), e => e.diagnostic.code === 'CONTENT_LINK')
})

test('unprefixed sections need distinct public output names and collision-free aliases', async t => {
  const { root, put, page, configure } = project(t, { docs: { llms: true }, node: true })
  const options = { ...locales, locales: ['en','nl'], prefix: 'never' }
  configure(options)
  put('src/content/docs/start.md', '# Start')
  put('src/content/docs/start.nl.md', '---\npath: /begin/\naliases: [/thuis]\n---\n# Begin')
  await assert.rejects(analyze(root), e => e.diagnostic.code === 'CONTENT_ARTIFACT_CONFLICT')
  configure({ ...options, outputs: { llms: { nl: '/nl.txt' }, llmsFull: { nl: '/nl-full.txt' } } })
  await buildSite(root)
  assert.equal(page('/begin').querySelector('a[hreflang=en]').getAttribute('href'), '/docs/start/')
  put('src/content/docs/start.nl.md', '---\naliases: [/docs/%73tart/]\n---\n# Begin')
  await assert.rejects(analyze(root), e => e.diagnostic.code === 'DUPLICATE_OUTPUT' && e.diagnostic.related?.length === 1)
})
