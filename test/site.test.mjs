import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { renderPreview } from '../scripts/preview.mjs'

test('kiem.build uses the local Kiem compiler, route budgets and Cloudflare adapter', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-docs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of ['src', 'public', 'kiem.config.json', 'package.json']) {
    cpSync(new URL('../site/' + file, import.meta.url), join(root, file), { recursive: true })
  }
  const read = (file) => readFileSync(join(root, 'dist', file), 'utf8')
  const routes = await buildSite(root)
  assert.deepEqual(routes.map((r) => r.path).sort(), ['/', '/guide'])
  assert.ok(routes.every((r) => r.mode === 'static' && !r.unmeasuredScripts))
  const home = routes.find((r) => r.path === '/')
  const guide = routes.find((r) => r.path === '/guide')
  assert.ok(home.jsBytes > 0 && home.jsBytes <= 5000)
  assert.deepEqual(home.clientSources, ['src/components/Counter.kiem'])
  assert.equal(guide.jsBytes, 0)
  assert.ok(guide.components.includes('Guide'))
  assert.ok(guide.components.includes('Example'))
  const config = JSON.parse(read('wrangler.jsonc'))
  assert.equal(config.name, 'kiem-build')
  assert.deepEqual(config.routes, [{ pattern: 'kiem.build', custom_domain: true }])
  assert.deepEqual(config.assets, { directory: './client' })
  assert.ok(!existsSync(join(root, 'dist/worker.mjs')))

  const app = createApp(join(root, 'dist/client'), async () => undefined)
  const pages = new Map()
  for (const path of ['/', '/guide/']) {
    const url = 'https://kiem.build' + path
    const response = await app(new Request(url))
    assert.equal(response.status, 200)
    const { window } = new JSDOM(await response.text(), { url })
    t.after(() => window.close())
    const doc = window.document
    assert.equal(doc.querySelector('link[rel=canonical]').href, url)
    assert.equal(doc.querySelector('nav.primary a[aria-current=page]').href, url)
    assert.equal(doc.querySelectorAll('h1').length, 1)
    assert.equal(doc.querySelector('[data-each],[data-text],[data-if]'), null)
    for (const asset of doc.querySelectorAll('link[rel=stylesheet],link[rel=icon],img,script[src]')) {
      const file = asset.href || asset.src
      assert.equal((await app(new Request(file))).status, 200, file)
    }
    pages.set(path, doc)
  }
  for (const doc of pages.values()) {
    for (const link of doc.links) {
      const target = pages.get(link.pathname)
      assert.ok(target, link.href)
      if (link.hash) assert.ok(target.getElementById(link.hash.slice(1)), link.href)
    }
  }
  const source = pages.get('/').querySelector('#counter pre code').textContent
  assert.equal(source, pages.get('/guide/').querySelector('#state pre code').textContent)
  assert.equal(pages.get('/guide/').scripts.length, 0)

  const preview = renderPreview(pathToFileURL(join(root, 'dist') + '/'))
  const doc = JSDOM.fragment(preview)
  assert.ok(doc.querySelector('#main #counter'))
  assert.ok(doc.querySelector('#guide #why'))
  assert.ok(doc.querySelector('a[href="#why"]'))
  assert.equal(doc.querySelector('script[src], link[rel="stylesheet"], a[href^="/"]'), null)
  for (const file of ['preview.html', 'wrangler.jsonc', 'kiem-manifest.json', 'src/pages/guide.page.ts']) {
    assert.equal((await app(new Request('https://kiem.build/' + file))).status, 404)
  }
})
