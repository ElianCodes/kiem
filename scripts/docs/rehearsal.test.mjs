import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { catalog } from '../../apps/mcp/src/catalog.js'
import { buildSite } from '../../lib/build.js'
import { createDevServer } from '../../lib/dev.js'
import { planPublication } from '../../lib/publication.js'
import { docsProvider } from '../../lib/docs-provider.js'
import { queries, paraphrases } from '../../test/fixtures/docs-search.mjs'
import { buildIndex, git, origin, root } from './index.mjs'
import { stage, publication } from './rehearsal.mjs'
import releases from './releases.json' with { type: 'json' }
import { exportsFor } from './text.mjs'

const baseline = '0.0.1-alpha.9'
const hash = index => createHash('sha256').update(JSON.stringify(index) + '\n').digest('hex')
const read = file => readFileSync(file, 'utf8')
const source = { version: 'main', revision: git('rev-parse', 'HEAD').trim(), read: file => read(join(root, file)) }
const temp = t => {
  const project = mkdtempSync(join(tmpdir(), 'kiem-docs-rehearsal-'))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  return project
}
const client = (project, file) => read(join(project, 'dist/client', file))
const allSections = index => index.pages.flatMap(page => page.sections)

function release(version) {
  const { revision } = releases[version]
  assert.equal(git('rev-parse', 'v' + version + '^{commit}').trim(), revision)
  const name = version.replace('0.0.1-alpha.', 'alpha').replace(/^alpha[45]$/, 'alpha4-5')
  const vocabulary = JSON.parse(read(join(root, 'scripts/docs', name + '.json')))
  const files = new Map()
  return { version, revision, vocabulary, read(file) {
    if (!files.has(file)) files.set(file, git('show', revision + ':' + file))
    return files.get(file)
  } }
}

function snapshots(sources) {
  return sources.map(input => {
    const index = buildIndex(input)
    assert.equal(hash(index), releases[input.version].sha256, input.version)
    return index
  })
}

function checkPages(project, index, search) {
  const full = exportsFor(index)
  for (const [file, text] of Object.entries(full)) assert.equal(client(project, file), text)
  assert.deepEqual(JSON.parse(client(project, 'docs/search.json')), search)
  const lookup = catalog([index])
  const topics = index.pages.filter(p => p.id !== 'guide').map(p => p.url)
  let examples = 0
  for (const page of index.pages) {
    const dom = new JSDOM(client(project, new URL(page.url).pathname + 'index.html'), { url: page.url })
    try {
      const doc = dom.window.document
      assert.equal(doc.querySelector('link[rel=canonical]').href, page.url)
      if (page.id !== 'guide') {
        assert.deepEqual([...doc.querySelectorAll('.doc-nav a')].slice(1).map(a => a.href), topics)
        assert.equal(doc.querySelector('.doc-nav [aria-current=page]').href, page.url)
      }
      const toc = page.id === 'guide' ? '.toc a' : '.doc-toc a'
      assert.deepEqual([...doc.querySelectorAll(toc)].map(a => a.href), page.sections.map(s => s.url))
      const sections = [...doc.querySelectorAll('article section[id]')]
      assert.deepEqual(sections.map(s => s.id), page.sections.map(s => s.section))
      for (const [i, section] of page.sections.entries()) {
        const response = lookup('get_docs', { topic: section.id, version: index.version, revision: index.revision })
        assert.equal(response.url, page.url + '#' + sections[i].id)
        assert.ok(full['llms-full.txt'].includes(response.markdown), section.id)
        const code = marked.lexer(response.markdown).filter(token => token.type === 'code').map(token => token.text.trimEnd())
        assert.deepEqual([...sections[i].querySelectorAll('pre code')].map(el => el.textContent.trimEnd()), code, section.id)
        examples += code.length
      }
    } finally { dom.window.close() }
  }
  return examples
}

async function compareExistingLoaders(t, project, reports) {
  const previous = temp(t)
  stage(previous, source)
  for (const file of ['shared', 'content/guide.md', 'pages/guide.page.ts',
    'pages/docs/[topic].page.ts', 'pages/docs/index.page.ts'])
    cpSync(join(root, 'site/src', file), join(previous, 'src', file), { recursive: true })
  const baseline = await buildSite(previous)
  const routes = list => list.map(r => [r.path, r.jsBytes]).sort()
  assert.deepEqual(routes(reports), routes(baseline))
  for (const { path } of reports) {
    const file = path + '/index.html'
    assert.ok(client(project, file) === client(previous, file), 'Changed HTML for ' + path)
  }
}

function checkSearch(project, index) {
  const html = client(project, 'docs/index.html')
  const { window } = new JSDOM(html, { url: origin + '/docs/', runScripts: 'outside-only' })
  try {
    window.eval(client(project, 'docs-search.js'))
    const lookup = catalog([index])
    const input = window.document.querySelector('#find-doc')
    for (const [query, expected, scope] of [...queries, ...paraphrases]) {
      const hit = lookup('search_docs', { query, version: 'main', limit: 1 }).results[0]
      assert.equal(hit?.id ?? null, expected, query)
      input.value = query
      input.dispatchEvent(new window.Event('input'))
      const link = window.document.querySelector('#doc-results a')
      assert.equal(link?.href, hit?.url, query)
      if (scope) {
        assert.match(hit.scope, scope)
        assert.match(link.querySelector('small').textContent, scope)
      }
    }
  } finally { window.close() }
}

const signup = 'examples/forms/src/pages/signup.kiem'
const edit = (fixture, label) => fixture.write(signup, source.read(signup).replace('Check address', label))
const forms = index => catalog([index])('get_docs', { topic: 'forms#form', version: 'main' }).markdown

test('rehearse a pinned release, main and an edited signup without touching published files', async t => {
  const sources = Object.keys(releases).map(release)
  const before = snapshots(sources)
  const pinned = sources.find(item => item.version === baseline)
  const prior = stage(temp(t), pinned)
  const original = await publication(prior)
  assert.equal(original.index.pages.length, 15)
  assert.equal(allSections(original.index).length, 122)
  assert.equal(hash(original.index), releases[baseline].sha256)
  await buildSite(prior.project, [original.provider])
  t.diagnostic('alpha.9: ' + checkPages(prior.project, original.index, original.search) + ' examples')

  const project = temp(t)
  const fixture = stage(project, source)
  const current = await publication(fixture)
  assert.deepEqual(current.index, buildIndex(source))
  const reports = await buildSite(project, [current.provider])
  await compareExistingLoaders(t, project, reports)
  assert.equal(reports.filter(r => r.jsBytes === 0).length, current.index.pages.length)
  const directory = reports.find(r => r.path === '/docs')
  assert.ok(directory.jsBytes > 0 && directory.jsBytes <= 3000)
  t.diagnostic('main: ' + checkPages(project, current.index, current.search) + ' examples, ' +
    directory.jsBytes + ' B search, ' + (queries.length + paraphrases.length) + ' retrieval cases')
  checkSearch(project, current.index)

  const label = 'Confirm this rehearsal address'
  edit(fixture, label)
  const changed = await publication(fixture)
  await buildSite(project, [changed.provider])
  assert.ok(client(project, 'docs/forms/index.html').includes(label))
  assert.ok(client(project, 'llms-full.txt').includes(label))
  assert.ok(forms(changed.index).includes(label))
  assert.ok(!forms(current.index).includes(label))
  const after = snapshots(sources)
  assert.deepEqual(before.map(hash), after.map(hash))
  const lookup = catalog([...after, changed.index])
  const pinnedAnswer = lookup('get_docs', { topic: 'forms#form', version: baseline })
  assert.equal(pinnedAnswer.revision, pinned.revision)
  assert.ok(!pinnedAnswer.markdown.includes(label))
  assert.equal(lookup('get_docs', { topic: 'forms#form', version: baseline, revision: source.revision }).error,
    'revision_mismatch')
  assert.equal(catalog([changed.index])('get_docs', { topic: 'forms#form', version: baseline }).error,
    'unsupported_version')

  const outputs = ['docs/forms/index.html', 'docs/search.json', 'llms.txt', 'llms-full.txt']
  const saved = outputs.map(file => client(project, file))
  rmSync(join(project, signup))
  await assert.rejects(async () => buildSite(project, [(await publication(fixture)).provider]), e =>
    e.diagnostic?.code === 'DOCUMENT_SNIPPET' && e.diagnostic.file === 'src/content/docs/forms.md' &&
    e.diagnostic.line > 0 && e.message.includes('signup.kiem'))
  assert.deepEqual(outputs.map(file => client(project, file)), saved)
})

test('the development server sees a refreshed provider without restarting or writing dist', async t => {
  const project = temp(t)
  const fixture = stage(project, source)
  const providers = [(await publication(fixture)).provider]
  const dev = await createDevServer(project, 0, false, providers)
  try {
    await dev.listen()
    const get = async path => {
      const response = await fetch('http://127.0.0.1:' + dev.httpServer.address().port + path)
      assert.equal(response.status, 200, path)
      return response.text()
    }
    const label = 'Dev only signup label'
    assert.ok(!(await get('/docs/forms/')).includes(label))
    edit(fixture, label)
    const refreshed = await publication(fixture)
    providers[0] = refreshed.provider
    assert.ok((await get('/docs/forms/')).includes(label))
    assert.ok((await get('/llms-full.txt')).includes(label))
    assert.ok(forms(refreshed.index).includes(label))
    assert.equal(existsSync(join(project, 'dist')), false)
  } finally { await dev.close() }
})

// Exercise the same edition grouping as test/publication.test.mjs. Locale
// prefixes and alternate tags here belong to the fixture, not a public API.
test('a translated heading keeps #form and withdrawal clears navigation, search and alternates', async t => {
  const project = temp(t)
  for (const dir of ['src/pages/docs', 'en', 'nl']) mkdirSync(join(project, dir), { recursive: true })
  const write = (file, value) => writeFileSync(join(project, file), value)
  write('kiem.config.json', JSON.stringify({ site: origin, markdown: true }))
  const template = 'docs/[topic].kiem'
  write('src/pages/' + template, `<!doctype html>
    <html data-bind-lang="locale"><head><title>{{ page.title }}</title>
    <link rel="alternate" data-each="item of languages" data-bind-hreflang="item.locale" data-bind-href="item.url">
    </head><body>
    <nav><a data-each="item of languages" data-bind-href="item.href">{{ item.title }}</a></nav>
    <article data-markdown="page.body" /></body></html>`)
  write('en/forms.md', '---\nlocale: en\n---\n# Forms\n\n## [Submit a form](#form)')
  const dutch = title => write('nl/forms.md', '---\nlocale: nl\nslug: formulieren\n---\n# Formulieren\n\n## [' + title + '](#form)')
  async function render() {
    const entries = []
    for (const [source, base] of [['en', '/docs'], ['nl', '/nl/docs']]) {
      const result = await docsProvider(project, { source, base }, origin)
      for (const entry of result.entries.slice(1)) {
        entry.edition.version = 'main'
        entries.push(entry)
      }
    }
    const provider = { templates: [template], entries }
    const plan = planPublication([provider])
    const bindings = plan.templates.get('src/pages/' + template)
    for (const binding of bindings) {
      const entry = entries.find(e => e.path === binding.path)
      entry.data.locale = binding.edition.locale
      entry.data.languages = plan.translations(binding).map(other => ({
        title: other.data.page.title, locale: other.edition.locale, href: other.href, url: origin + other.href,
      }))
    }
    const search = bindings.flatMap(binding => binding.data.page.sections.map(section => section.search))
    provider.artifacts = [{ path: '/docs/search.json', owner: 'docs', edition: entries[0].edition,
      sources: entries.flatMap(e => e.sources), content: JSON.stringify(search), mediaType: 'application/json' }]
    await buildSite(project, [provider])
    return JSON.parse(client(project, 'docs/search.json'))
  }
  const translations = (path, locales) => {
    const { window } = new JSDOM(client(project, path + 'index.html'), { url: origin + path })
    try {
      const doc = window.document
      const tags = [...doc.querySelectorAll('head link[rel=alternate]')]
      assert.deepEqual(tags.map(tag => tag.hreflang), locales)
      assert.deepEqual(tags.map(tag => tag.href), [...doc.querySelectorAll('nav a')].map(a => a.href))
      return doc.querySelector('h2#form').textContent
    } finally { window.close() }
  }
  const path = '/nl/docs/formulieren/'
  for (const heading of ['Verstuur een formulier', 'Een formulier indienen']) {
    dutch(heading)
    const search = await render()
    assert.equal(search.find(item => item.href === path + '#form')?.title, heading)
    assert.equal(translations('/docs/forms/', ['en', 'nl']), 'Submit a form')
    assert.equal(translations(path, ['en', 'nl']), heading)
  }
  rmSync(join(project, 'nl/forms.md'))
  assert.deepEqual((await render()).map(item => item.href), ['/docs/forms/#form'])
  assert.equal(translations('/docs/forms/', ['en']), 'Submit a form')
  assert.equal(existsSync(join(project, 'dist/client', path, 'index.html')), false)
  assert.ok(!client(project, 'sitemap.xml').includes(path))
})
