import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { analyze, buildSite } from '../../../lib/build.js'
import { createApp } from '../../../lib/http.js'
import { buildIndex, checkIndex, root } from '../../../scripts/docs/index.mjs'
import { checkText, exportsFor } from '../../../scripts/docs/text.mjs'
import { catalog } from '../src/catalog.js'
import indexes from '../src/indexes.json' with { type: 'json' }

const read = file => readFileSync(join(root, file), 'utf8')
const main = indexes.find(i => i.version === 'main')
const release = indexes.find(i => i.version === '0.0.1-alpha.4')
const lookup = catalog(indexes)
const sections = index => index.pages.flatMap(p => p.sections)
const output = 'site/dist/client/'
const code = text => marked.lexer(text).filter(t => t.type === 'code').map(t => t.text.trimEnd())

test('alpha.4 establishes the unchanging baseline for section dependencies and snippets', () => {
  assert.equal(release.revision, '430c23248dd463d2cdbfe5bd7e51ffa65d691d83')
  assert.equal(release.pages[0].id, 'guide')
  assert.equal(release.pages.length, 15)
  const all = sections(release)
  assert.equal(all.length, 98)
  const snippets = all.flatMap(s => s.examples.map(e => e.snippet).filter(Boolean))
  assert.deepEqual(snippets.sort(), [
    'src/components/Counter.kiem', 'src/pages/api/signup.ts', 'src/pages/signup.kiem',
    'src/pages/signup.page.ts', 'src/pages/thanks.kiem', 'src/shared/signup.ts',
  ])
  const broken = all.find(s => s.id === 'diagnostics#scope')
  assert.equal(broken.kind, 'intentional-failure')
  assert.deepEqual(broken.related, ['diagnostics#loader', 'diagnostics#edit'])
  const action = all.find(s => s.id === 'forms#action')
  assert.deepEqual(action.related, ['forms#create', 'forms#validate', 'forms#form', 'forms#thanks'])
  assert.match(action.markdown, /function POST/)
  for (const id of ['forms', 'forms#missing']) {
    const invalid = structuredClone(release)
    invalid.pages[0].sections[0].related.push(id)
    assert.throws(() => checkIndex(invalid), /Unknown related section/)
  }
})

test('same-version review builds cannot impersonate a release during a promotion', () => {
  const request = { query: 'JSON-LD', limit: 1 }
  const old = catalog([main, release])('search_docs', request)
  const { version, revision } = old
  assert.equal(old.requested, null)
  assert.equal(old.selection, 'default-release')
  assert.equal(old.defaulted, true)
  assert.equal(revision, release.revision)
  assert.equal(old.results[0].id, 'cli#check')
  assert.deepEqual(old.results[0].notes.map(n => n.kind), ['limitation', 'proposal'])
  const topic = old.results[0].id
  // The review checkout also had alpha.4 in package.json, but changed
  // static JSON-LD accounting. Never choose by package version alone.
  const review = 'ec926ac7e86564dd8b5e7de49d039295c680cb77'
  assert.equal(lookup('get_docs', { topic, version, revision: review }).error, 'revision_mismatch')
  assert.equal(lookup('get_docs', { topic, revision }).error, 'revision_mismatch')
  const after = lookup('get_docs', { topic, version: 'v' + version, revision })
  assert.equal(after.requested, 'v' + version)
  assert.equal(after.selection, 'explicit-release')
  assert.equal(after.revision, revision)
  assert.deepEqual(after.notes, old.results[0].notes)
  assert.equal(after.markdown, sections(release).find(s => s.id === topic).markdown)
  const dev = lookup('get_docs', { topic, version: 'main' })
  assert.equal(dev.selection, 'development')
  assert.equal(dev.notes, undefined)
  assert.match(dev.markdown, /dataBlocks/)
  assert.equal(catalog([main])('get_docs', { topic, version, revision }).error, 'unsupported_version')
})

test('both text files identify their source and refuse HTML or a different release', async () => {
  const app = createApp(join(root, output), async () => undefined)
  for (const [file, text] of Object.entries(exportsFor(main))) {
    const response = await app(new Request('https://kiem.build/' + file))
    const served = await response.text()
    assert.equal(served, text)
    checkText(response, served, main.revision, main.version)
    assert.throws(() => checkText(response, served, release.revision, release.version), /revision mismatch/)
    const exact = exportsFor(release)[file]
    checkText(new Response(exact), exact, release.revision, release.version)
    const html = '<!doctype html><h1>Missing</h1>'
    assert.throws(() => checkText(new Response(html), html, main.revision, main.version), /plain-text/)
  }
  const full = read(output + 'llms-full.txt')
  for (const name of ['npm', 'pnpm', 'Yarn', 'Bun', 'Deno', 'Start from a Kiem source checkout'])
    assert.ok(full.includes('### ' + name + '\n'), name)
  assert.match(full, /Experimental\.\*\* Bun/)
  assert.match(full, /Experimental\.\*\* Run the generator with Deno/)
  assert.doesNotMatch(full, /<fieldset class="install"|<details id="checkout"|@src\//)
  const edit = buildIndex({ read: path => path === 'site/src/content/docs/forms.md'
    ? read(path).replace('](#action)', ' updated](#action)') : read(path) })
  assert.match(exportsFor(edit)['llms-full.txt'], / updated\]\(https:\/\/kiem\.build\/docs\/forms\/#action\)/)
})

test('site, text and Docs MCP agree on every published example and reproduce the binding repair', async t => {
  const full = read(output + 'llms-full.txt')
  const reports = JSON.parse(read('site/dist/kiem-manifest.json')).routes
  const fixtures = new Map()
  let count = 0
  for (const page of main.pages) {
    const path = new URL(page.url).pathname
    assert.equal(reports.find(r => r.path === path.slice(0, -1)).jsBytes, 0)
    const html = new JSDOM(read(output + path + 'index.html'))
    const sections = [...html.window.document.querySelectorAll('article section[id]')]
    assert.deepEqual(sections.map(s => s.id), page.sections.map(s => s.section))
    for (const [i, section] of page.sections.entries()) {
      const result = lookup('get_docs', { topic: section.id, version: main.version, revision: main.revision })
      const offset = full.indexOf(result.markdown)
      assert.ok(offset !== -1, section.id)
      const text = code(full.slice(offset, offset + result.markdown.length))
      const site = [...sections[i].querySelectorAll('pre code')].map(el => el.textContent.trimEnd())
      const mcp = code(result.markdown)
      assert.deepEqual(site, text, section.id)
      assert.deepEqual(site, mcp, section.id)
      count += site.length
      fixtures.set(section.id, { site, text, mcp })
    }
    html.window.close()
  }
  t.diagnostic(main.revision + ' · ' + fixtures.size + ' sections · ' + count + ' examples')
  for (const channel of ['site', 'text', 'mcp']) {
    const project = mkdtempSync(join(tmpdir(), 'kiem-first-session-'))
    t.after(() => rmSync(project, { recursive: true, force: true }))
    const pages = join(project, 'src/pages')
    mkdirSync(pages, { recursive: true })
    const broken = fixtures.get('diagnostics#scope')[channel][0]
    writeFileSync(join(pages, 'blog.page.ts'), fixtures.get('diagnostics#loader')[channel][0])
    writeFileSync(join(pages, 'blog.kiem'), broken)
    await assert.rejects(analyze(project), ({ diagnostic: d }) =>
      d.code === 'UNKNOWN_PROPERTY' && d.line === 2 && d.column === 10)
    writeFileSync(join(pages, 'blog.kiem'), broken.replace('posts.title', 'post.title'))
    const [report] = await buildSite(project)
    assert.equal(report.jsBytes, 0)
    assert.match(readFileSync(join(project, 'dist/client/blog/index.html'), 'utf8'), /Sow basil/)
  }
})
