import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../../../lib/build.js'
import { add } from '../../../lib/scaffold.js'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const articles = JSON.parse(read('fixtures.json'))
const template = read('article.kiem')

function project(t, target) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-cms-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  copyFileSync(new URL('fixtures.json', import.meta.url), join(pages, 'fixtures.json'))
  const mode = target === 'static'
    ? 'export const paths = () => articles.map(({ slug }) => ({ slug }))'
    : "export const render = 'request'"
  writeFileSync(join(pages, '[slug].page.ts'), read('article.page.ts') + mode)
  writeFileSync(join(pages, '[slug].kiem'), template)
  add(root, target === 'static' ? ['markdown'] : ['markdown', target])
  return { root, pages }
}

// Exercise the generated handlers locally. The DOM never runs scripts or loads resources.
async function output(root, target) {
  const dist = join(root, 'dist')
  if (target === 'static') return slug => readFileSync(join(dist, 'client', slug, 'index.html'), 'utf8')
  const file = target === 'node' ? 'server/entry.mjs' : 'worker.mjs'
  const entry = await import(pathToFileURL(join(dist, file)).href)
  return async slug => {
    const req = new Request('https://example.test/' + slug)
    const response = target === 'node' ? await entry.handler(req) : await entry.default.fetch(req, {})
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /text\/html/)
    return response.text()
  }
}

function checkDOM(html, article) {
  const { window } = new JSDOM(html)
  try {
    const doc = window.document
    assert.deepEqual([...doc.body.querySelectorAll('*')].map(el => el.localName),
      ['main', 'h1', 'h2', 'p', 'strong', 'div', 'div', 'footer'])
    assert.equal(doc.querySelector('h1').textContent, article.title)
    assert.equal(doc.querySelector('#care').textContent, 'Care')
    assert.deepEqual([...doc.querySelectorAll('[id]')].map(el => el.id), ['care'])
    assert.equal(doc.querySelector('strong').textContent, article.plant)
    assert.equal(doc.querySelector('p').textContent, article.plant + ' ' + article.advice)
    for (const div of doc.querySelectorAll('div')) assert.equal(div.textContent, article.html)
    assert.equal(doc.querySelector('main > footer').textContent, 'End of article')
    assert.equal(doc.querySelector('script, [onclick], [href], [data-state]'), null)
  } finally { window.close() }
}

for (const target of ['static', 'node', 'cloudflare']) {
  test(target + ' renders both CMS samples as text without browser code', async t => {
    const { root, pages } = project(t, target)
    const reports = await buildSite(root)
    assert.equal(reports.length, target === 'static' ? articles.length : 1)
    for (const report of reports) {
      assert.equal(report.mode, target === 'static' ? 'static' : 'request')
      assert.equal(report.jsBytes, 0)
      assert.deepEqual(report.scripts, [])
      assert.deepEqual(report.clientSources, [])
      assert.equal(report.unmeasuredScripts, false)
      assert.deepEqual(report.dataBlocks ?? [], [])
    }
    const render = await output(root, target)
    for (const article of articles) checkDOM(await render(article.slug), article)

    // Even with Markdown enabled, a template edit cannot grant the string trust.
    writeFileSync(join(pages, '[slug].kiem'), template.replace('data-text="sourceText"', 'data-markdown="sourceText"'))
    await assert.rejects(buildSite(root), ({ diagnostic }) => {
      assert.equal(diagnostic.file, 'src/pages/[slug].kiem')
      assert.equal(diagnostic.code, target === 'static' ? 'INVALID_MARKDOWN_CONTENT' : 'STATIC_MARKDOWN')
      assert.equal(diagnostic.phase, target === 'static' ? 'render' : 'compile')
      return true
    })
  })
}
