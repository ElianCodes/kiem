import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { JSDOM } from 'jsdom'
import { analyze, buildSite } from '../lib/build.js'
import { docsProvider } from '../lib/docs-provider.js'

const index = `<main><h1>{{ meta.title }}</h1><a href="/guide/">Guide</a>
  <a data-each="entry of pages" data-bind-href="entry.href">{{ entry.title }}</a></main>`
const topic = `<main>
  <nav aria-label="Docs">
    <section data-each="group of navigation">
      <h2>{{ group.title }}</h2>
      <a data-each="entry of group.pages" data-bind-href="entry.href"
         data-bind-aria-current="entry.current">{{ entry.title }}</a>
    </section>
  </nav>
  <article><h1>{{ page.title }}</h1><div data-markdown="page.body" /></article>
  <nav aria-label="On this page">
    <a data-each="heading of page.headings" data-bind-href="heading.anchor">{{ heading.title }}</a>
  </nav>
  <a rel="prev" data-if="previous" data-bind-href="previous.href">{{ previous.title }}</a>
  <a rel="next" data-if="next" data-bind-href="next.href">{{ next.title }}</a>
</main>`

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-docs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (name, value) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, value)
  }
  write('src/pages/guide.kiem', '<main>Guide</main>')
  write('src/pages/docs/index.kiem', index)
  write('src/pages/docs/[topic].kiem', topic)
  const configure = docs => write('kiem.config.json', JSON.stringify({ markdown: true, docs, site: 'https://example.org' }))
  const read = name => readFileSync(join(root, 'dist/client', name), 'utf8')
  return { root, write, read, configure, page: path => JSDOM.fragment(read(path + '/index.html')) }
}

test('docs bind published neighbours, anchors and one allowlisted example across HTML, search and text', async t => {
  const { root, write, configure, page, read } = project(t)
  const docs = {
    base: '/reference', search: true, llms: true, snippets: { signup: 'examples/signup.ts' },
    navigation: { Basics: ['start'], Unreleased: ['draft'], Reference: ['forms'] },
  }
  configure(docs)
  write('src/content/docs/start.md', '# Start\n\nRead [Forms](./forms.md#form).')
  write('src/content/docs/draft.md', '---\ndraft: true\n---\n# Private draft')
  write('src/content/docs/forms.md', [
    '---', 'slug: submit', 'private: internal-note', '---', '# Forms', '', 'Submit data.', '',
    '## [Submit ordinary HTML](#form)', '', '~~~ts @signup', '~~~', '',
    '## Read inputs', '', '~~~md', '## Not part of the outline', '~~~',
  ].join('\n'))
  write('examples/signup.ts', 'throw new Error("display only")')
  const routes = await buildSite(root)
  assert.deepEqual(routes.map(r => r.path).sort(), ['/guide', '/reference', '/reference/start', '/reference/submit'])
  assert.ok(routes.every(r => r.mode === 'static' && r.jsBytes === 0 && !r.loader))
  const hrefs = (el, selector) => [...el.querySelectorAll(selector)].map(a => a.getAttribute('href'))
  assert.deepEqual(hrefs(page('reference'), 'a'), ['/guide/', '/reference/start/', '/reference/submit/'])
  const first = page('reference/start')
  const last = page('reference/submit')
  assert.deepEqual(hrefs(first, 'article a'), ['/reference/submit/#form'])
  assert.deepEqual(hrefs(first, 'a[rel]'), ['/reference/submit/'])
  assert.deepEqual(hrefs(last, 'a[rel]'), ['/reference/start/'])
  assert.deepEqual(hrefs(last, '[aria-current="page"]'), ['/reference/submit/'])
  assert.deepEqual(hrefs(last, '[aria-label="On this page"] a'), ['#form', '#read-inputs'])
  assert.equal(last.querySelectorAll('h1').length, 1)
  assert.equal(last.querySelector('article #form').textContent, 'Submit ordinary HTML')
  assert.equal(last.querySelector('article pre').textContent, 'throw new Error("display only")')
  const search = JSON.parse(read('reference/search.json'))
  assert.deepEqual(search[1].sections.map(s => s.href), ['/reference/submit/#form', '/reference/submit/#read-inputs'])
  assert.match(read('llms.txt'), /https:\/\/example.org\/reference\/submit\//)
  for (const name of ['llms.txt', 'llms-full.txt', 'reference/search.json', 'reference/submit/index.html'])
    assert.doesNotMatch(read(name), /internal-note|Private draft|src\/content|Unreleased/)
  const reports = await analyze(root, { links: true })
  assert.ok(reports.every(r => r.links?.every(l => l.kind !== 'broken')))
  const second = (await docsProvider(root, docs)).entries.find(e => e.edition.id === 'forms')
  const section = second.data.page.sections[0]
  assert.deepEqual(section.examples, ['signup'])
  assert.deepEqual(section.dependencies, ['src/content/docs/forms.md', 'examples/signup.ts'])
  assert.equal(section.edition.id, 'forms')
  assert.ok(section.start < section.end)

  write('examples/signup.ts', 'const afterEdit = true')
  docs.navigation = { Reference: ['forms', 'start'] }
  configure(docs)
  await buildSite(root)
  assert.match(read('llms-full.txt'), /const afterEdit = true/)
  assert.match(page('reference/submit').querySelector('pre').textContent, /afterEdit/)
  assert.deepEqual(hrefs(page('reference/start'), 'a[rel="prev"]'), ['/reference/submit/'])
  const files = ['llms.txt', 'llms-full.txt', 'reference/search.json', 'reference/submit/index.html']
  const before = files.map(read)
  await buildSite(root)
  assert.deepEqual(files.map(read), before)
})

test('docs default to source order, accept empty collections and generate no implicit exports', async t => {
  const { root, write, configure, page } = project(t)
  configure(true)
  write('src/content/docs/second.md', '# Alpha')
  write('src/content/docs/first.md', '# Zulu')
  await buildSite(root)
  assert.deepEqual([...page('docs').querySelectorAll('a')].map(a => a.textContent), ['Guide', 'Zulu', 'Alpha'])
  for (const name of ['docs/search.json', 'llms.txt', 'llms-full.txt'])
    assert.equal(existsSync(join(root, 'dist/client', name)), false)
  rmSync(join(root, 'src/content/docs'), { recursive: true })
  mkdirSync(join(root, 'src/content/docs'))
  await buildSite(root)
  assert.equal(page('docs').querySelectorAll('a').length, 1)
})

test('docs diagnose invalid navigation and snippet references at their sources', async t => {
  const { root, write } = project(t)
  write('src/content/docs/forms.md', '# Forms')
  await assert.rejects(docsProvider(root, { navigation: { Intro: ['missing'] } }), /missing.*Intro\[0\]/)
  await assert.rejects(docsProvider(root, { navigation: { Intro: ['forms'], Again: ['forms'] } }), /forms.*Again.*Intro/)
  await assert.rejects(docsProvider(root, { navigation: {} }), /forms.md.*navigation/)
  write('src/content/docs/forms.md', '# Forms\n\n~~~ts @signup\n~~~')
  await assert.rejects(docsProvider(root, true), /signup/)
  const snippet = path => docsProvider(root, { snippets: { signup: path } })
  await assert.rejects(snippet('../secret'), /snippet path/)
  await assert.rejects(snippet('/secret'), /snippet path/)
  write('examples/signup.ts', 'const code = 1')
  if (process.platform !== 'win32') {
    symlinkSync(join(root, 'examples'), join(root, 'alias'), 'dir')
    await assert.rejects(snippet('alias/signup.ts'), /regular file/)
  }
  write('src/content/docs/forms.md', '# Forms\n\n~~~ts @signup\ninline\n~~~')
  await assert.rejects(snippet('examples/signup.ts'), /signup/)
})
