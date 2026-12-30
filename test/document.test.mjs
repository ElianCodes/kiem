import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildSite } from '../lib/build.js'
import { documentPlugin, readDocument } from '../lib/document.js'
import { Markdown } from '../lib/markup.js'
import { createServer } from '../lib/vite.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-document-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file, value) => {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, value)
  }
  write('kiem.config.json', '{"markdown":true}')
  return { root, write, html: file => readFileSync(join(root, 'dist/client', file), 'utf8') }
}

test('ordinary imports give two static pages a trusted fragment with one source-relative asset', async t => {
  const { root, write, html } = project(t)
  write('src/content/intro.md', [
    '---', 'title: Published title', 'internal: private-field', '---',
    '# Authored title', '', 'A **strong** opening.', '', '![Avatar](../../public/avatar.svg)',
  ].join('\n'))
  write('public/avatar.svg', '<svg/>')
  for (const [page, path, markup] of [
    ['index', '../content', '<section data-markdown="intro" />'],
    ['about/me', '../../content', '<h1>{{ intro.title }}</h1><article data-markdown="intro.body" />'],
  ]) {
    write('src/pages/' + page + '.kiem', markup)
    write('src/pages/' + page + '.page.ts', "import intro from '" + path + "/intro.md'\nexport const load = () => ({ intro })")
  }
  const routes = await buildSite(root)
  assert.deepEqual(routes.map(r => r.path).sort(), ['/', '/about/me'])
  assert.ok(routes.every(r => r.jsBytes === 0))
  const home = html('index.html'), article = html('about/me/index.html')
  assert.match(home, /<h1[^>]*>Authored title<\/h1>/)
  assert.match(article, /<h1>Published title<\/h1>/)
  for (const page of [home, article]) {
    assert.equal(page.match(/<h1/g).length, 1)
    assert.match(page, /<strong>strong<\/strong>/)
    assert.match(page, /src="\/avatar\.svg"/)
    assert.doesNotMatch(page, /private-field|src\/content/)
  }
  write('src/pages/about/me.page.ts', "import intro from '../../content/intro.md'\nexport const load = () => ({ intro: { ...intro, body: { ...intro.body } } })")
  await assert.rejects(buildSite(root), e => e.diagnostic.code === 'INVALID_MARKDOWN_CONTENT')
})

test('links, examples and ranges follow parsed tokens across a relink, without re-reading files', async t => {
  const { root, write } = project(t)
  const file = 'src/posts/Travel/Gent.md'
  const source = [
    '---', 'date: 2026-03-01', 'draft: false', 'tags: [Travel, Events]', '---',
    '# Hello **there**', '', 'Take the **tram** &amp; [walk](./map.md#park).',
    '', '## [Getting here](#arrival)', '', '~~~ts @welcome', '~~~', '',
    '~~~md', '## Not a heading', '[Fake](#example)', '~~~', '', '## Check in', '', '## Check in',
  ].join('\r\n')
  write(file, source)
  write('src/posts/Travel/Gent.json', '{"slug":"ghent"}')
  const doc = await readDocument(root, file, {
    sourceRoot: 'src/posts', mode: 'article', snippets: { welcome: 'const greeting = "Welcome"' },
  })
  assert.ok(doc instanceof Markdown && doc.body instanceof Markdown)
  assert.equal(doc.title, 'Hello there')
  assert.equal(doc.summary, 'Take the tram & walk.')
  assert.deepEqual(doc.metadata.tags, ['Travel', 'Events'])
  assert.equal(doc.metadata.draft, false)
  assert.equal(doc.metadata.date, '2026-03-01')
  assert.equal(doc.id, 'Travel/Gent')
  assert.equal(doc.slug, 'ghent')
  assert.equal(doc.locale, null)
  assert.deepEqual(doc.headings.map(h => h.id), ['hello-there', 'arrival', 'check-in', 'check-in-2'])
  assert.equal(doc.links.length, 1)
  assert.equal(doc.links[0].line, 8)
  assert.equal(source.slice(doc.links[0].start, doc.links[0].end), '[walk](./map.md#park)')
  assert.deepEqual(doc.snippets.map(s => [s.name, s.line]), [['welcome', 12]])
  assert.match(doc.body.html, /<h2 id="arrival">Getting here<\/h2>/)
  rmSync(join(root, file))
  const resolved = doc.resolve((href, kind, from) => {
    assert.deepEqual([href, kind, from], ['./map.md#park', 'link', file])
    return '/nl/kaart/#park'
  })
  assert.match(resolved.body.html, /href="\/nl\/kaart\/#park"/)
  assert.ok(resolved.content.includes('[walk](/nl/kaart/#park)'))
  assert.match(resolved.content, /const greeting = "Welcome"/)
  assert.doesNotMatch(resolved.content, /@welcome|draft:|# Hello/)
  assert.equal(doc.links[0].href, './map.md#park')
})

test('metadata conflicts, additional H1s, unknown snippets and duplicate anchors identify the source', async t => {
  const { root, write } = project(t)
  const check = (body, code) => {
    write('guide.md', body)
    return assert.rejects(readDocument(root, 'guide.md', { mode: 'docs' }), e =>
      e.diagnostic.file === 'guide.md' && e.diagnostic.code === code)
  }
  await check('# One\n\n# Two', 'DOCUMENT_TITLE')
  await check('Orphan paragraph', 'DOCUMENT_TITLE')
  await check('# One\n\n~~~ts @unknown\n~~~', 'DOCUMENT_SNIPPET')
  await check('# One\n\n## [A](#stable)\n\n## [B](#stable)', 'DOCUMENT_HEADING')
  await check('---\ntitle: [broken\n---\n# One', 'INVALID_DATA_YAML')
  await check('---\ntitle: first\ntitle: second\n---\n# One', 'DUPLICATE_DATA_KEY')
  await check('---\ndraft: "false"\n---\n# One', 'DOCUMENT_METADATA')
  write('guide.md', '---\ntitle: From Markdown\n---\n# One')
  write('guide.json', '{"title":"From JSON"}')
  await assert.rejects(readDocument(root, 'guide.md'), e =>
    e.diagnostic.code === 'DUPLICATE_DOCUMENT_FIELD' && e.diagnostic.file === 'guide.json' &&
    e.diagnostic.related[0].file === 'guide.md')
})

test('document imports are opt-in and rejected by the client environment', async t => {
  const { root, write } = project(t)
  write('intro.md', '# Private draft')
  write('index.ts', "import intro from './intro.md'\nexport default intro")
  write('kiem.config.json', '{}')
  const server = await createServer({
    root, configFile: false, appType: 'custom', logLevel: 'silent', plugins: [documentPlugin(root)],
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  })
  t.after(() => server.close())
  await assert.rejects(server.ssrLoadModule('/index.ts'), /Markdown is disabled/)
  for (const path of ['/intro.md', '/intro.md?raw'])
    await assert.rejects(server.transformRequest(path), /Document imports are build-only/)
})
