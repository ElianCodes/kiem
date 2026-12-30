import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { JSDOM } from 'jsdom'
import { analyze, buildSite } from '../lib/build.js'
import { add } from '../lib/scaffold.js'

const site = 'https://garden.example'
const options = {
  source: 'src/notes', base: '/notes', title: 'Notebook', dateField: 'published',
  markdown: { preamble: true }, metadata: { siteName: 'The Garden', plainTitle: true, language: 'en',
    updatedField: 'revised', authorId: '/#writer', homeLabel: 'Start' },
  socialImage: '/cards/{slug}.png',
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-exports-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, value) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), typeof value === 'string' ? value : JSON.stringify(value))
  }
  const configure = blog => write('kiem.config.json', { site, blog })
  configure(options)
  add(root, ['blog'])
  const read = path => readFileSync(join(root, 'dist/client/notes', path), 'utf8')
  return { root, write, read, configure }
}

test('published Markdown, visible title, social metadata and JSON-LD derive from the same public article', async t => {
  const { root, read, write } = fixture(t)
  const title = '🌱 Seeds & Soil'
  const description = 'Read </script> as text.'
  const author = 'June & Co'
  const body = 'Dig a hole.\n\n## Plant\n\n~~~md\n# Example\n~~~'
  write('src/notes/garden.md', ('---\nprivate: never-export\n---\n\n# Field notes\n\n' + body + '\n').replaceAll('\n', '\r\n'))
  write('src/notes/garden.json', { title, description, author, published: '2025-02-13T23:15:00-03:00',
    revised: '2025-03-04', tags: ['Soil', 'Outdoors'], guid: 'keep-this-private' })
  write('public/cards/garden.png', 'image')
  const rows = await analyze(root, { links: true })
  assert.ok(rows.every(r => !r.jsBytes && !r.loader && r.links.every(link => !link.problem)))
  await buildSite(root)
  const url = site + '/notes/garden/'
  const image = site + '/cards/garden.png'
  const raw = read('garden/index.html')
  assert.doesNotMatch(raw, /never-export|keep-this-private/)
  const document = new JSDOM(raw).window.document
  assert.deepEqual([...document.querySelectorAll('h1')].map(h => h.textContent), [title])
  const open = key => document.querySelector('meta[property="' + key + '"]').content
  assert.equal(document.title, title + ' · The Garden')
  assert.equal(open('og:title'), document.title)
  assert.equal(open('og:description'), description)
  assert.equal(open('og:image'), image)
  assert.equal(open('og:image:alt'), title)
  assert.equal(open('og:url'), url)
  assert.equal(open('article:published_time'), '2025-02-14T02:15:00.000Z')
  assert.equal(open('article:modified_time'), '2025-03-04T00:00:00.000Z')
  assert.equal(document.querySelector('link[type="text/markdown"]').getAttribute('href'), '/notes/garden.md')
  const [posting, trail] = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)
  const person = { '@type': 'Person', '@id': site + '/#writer', name: author, url: site + '/' }
  assert.deepEqual(posting, {
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: 'Seeds & Soil', description,
    url, mainEntityOfPage: url, image, datePublished: open('article:published_time'), dateModified: open('article:modified_time'),
    author: person, publisher: person, inLanguage: 'en', keywords: 'Soil, Outdoors', wordCount: 12, timeRequired: 'PT1M',
    encoding: { '@type': 'MediaObject', encodingFormat: 'text/markdown', contentUrl: site + '/notes/garden.md' },
  })
  assert.equal(trail['@type'], 'BreadcrumbList')
  assert.deepEqual(trail.itemListElement.map(item => [item.position, item.name, item.item]),
    [[1, 'Start', site + '/'], [2, 'Notebook', site + '/notes/'], [3, 'Seeds & Soil', url]])
  assert.equal(read('garden.md'), [
    '# Seeds & Soil', '', '**Author:** June & Co', '**Published:** 2025-02-14', '**Updated:** 2025-03-04',
    '**Tags:** Soil, Outdoors', '**Description:** ' + description, '**URL:** ' + url, '', '---', body, '',
  ].join('\n'))
})

test('rich metadata is optional, uses resolved links and never advertises a missing Markdown export', async t => {
  const { root, read, write, configure } = fixture(t)
  const config = { ...options, socialImage: undefined }
  configure(config)
  write('src/notes/a.md', '---\ntitle: "🌻 Plant now"\npublished: 2026-03-09\n---\n\n[Next](./b.md)\n')
  write('src/notes/b.md', '---\npublished: 2026-03-10\nslug: water here\n---\n# Water\n')
  await buildSite(root)
  const output = read('a.md')
  assert.match(output, /^# Plant now\n\n\*\*Published:\*\* 2026-03-09\n/)
  assert.doesNotMatch(output, /Author:|Updated:/)
  assert.ok(output.endsWith('[Next](/notes/water%20here/)\n'))
  const inspect = () => {
    const doc = new JSDOM(read('a/index.html')).window.document
    const graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)
    return { doc, graph }
  }
  configure({ ...config, markdown: false })
  await buildSite(root)
  const { doc, graph: [article] } = inspect()
  assert.equal(article.dateModified, article.datePublished)
  assert.equal(article.encoding, undefined)
  assert.equal(article.image, undefined)
  assert.equal(doc.querySelector('link[type="text/markdown"]'), null)
  assert.equal(existsSync(join(root, 'dist/client/notes/a.md')), false)
  configure({ ...config, markdown: true, metadata: false })
  await buildSite(root)
  const basic = inspect()
  assert.equal(basic.graph.headline, '🌻 Plant now')
  assert.equal(basic.doc.title, basic.graph.headline)
  assert.equal(basic.doc.querySelector('meta[property="og:title"]'), null)
  assert.equal(read('a.md'), '# 🌻 Plant now\n\n[Next](/notes/water%20here/)\n')
})

test('invalid publishing choices fail before writing output', async t => {
  const { root, write, configure } = fixture(t)
  write('src/notes/a.md', '# Words')
  write('src/notes/a.json', { published: '2025-01-25', revised: '2025-02-30' })
  await assert.rejects(buildSite(root), e => e.diagnostic.code === 'BLOG_DATE' && e.diagnostic.message.includes('revised'))
  for (const patch of [{ markdown: {} }, { markdown: { preamble: 'yes' } }, { metadata: { plainTitle: 'yes' } },
    { metadata: { authorId: '//remote.example' } }, { metadata: { unexpected: true } }]) {
    configure({ ...options, ...patch })
    await assert.rejects(buildSite(root), e => e.diagnostic.code === 'BLOG_CONFIG')
  }
  write('kiem.config.json', { blog: { ...options, socialImage: undefined } })
  await assert.rejects(buildSite(root), e => e.diagnostic.code === 'BLOG_CONFIG' && e.diagnostic.message.includes('site'))
  assert.equal(existsSync(join(root, 'dist')), false)
})
