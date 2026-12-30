import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { buildSite, analyze } from '../lib/build.js'

test('migration example keeps the article static and the homepage preference optional', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-migration-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const name of ['src', 'public', 'kiem.config.json'])
    cpSync(new URL('../examples/migration/' + name, import.meta.url), join(root, name), { recursive: true })
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  const analysis = await analyze(root, { links: true })
  assert.ok(analysis.every(route => route.mode === 'static' && route.links.every(link => !link.problem)))
  const routes = await buildSite(root)
  assert.equal(routes.length, 2)
  for (const { path, jsBytes } of routes) {
    const home = path === '/'
    const href = home ? '/' : '/notes/'
    const html = read(href + 'index.html')
    const { window } = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.org' + href })
    const { document } = window
    try {
      assert.equal(document.title, document.querySelector('main h1').textContent)
      assert.equal(document.querySelector('link[rel="canonical"]').href, 'https://example.org' + href)
      assert.ok(document.querySelector('meta[name="description"]').content)
      assert.equal(document.querySelector('meta[name="robots"]')?.content, home ? undefined : 'noindex')
      assert.deepEqual([...document.querySelectorAll('nav a[aria-current="page"]')].map(a => a.pathname), [href])
      assert.ok(document.querySelector('header nav details > summary'))
      assert.equal(document.querySelector('a.skip').hash, '#' + document.querySelector('main').id)
      assert.ok(document.querySelector('header a img[alt]').alt)
      if (!home) {
        assert.equal(jsBytes, 0)
        assert.equal(document.scripts.length, 0)
        continue
      }
      assert.equal(document.querySelector('picture img').getAttribute('alt'), '')
      assert.equal(jsBytes, Buffer.byteLength(read('preference.js')))
      const form = document.querySelector('form')
      assert.equal(form.hidden, true)
      Object.defineProperty(window, 'localStorage', { get() { throw Error('Storage disabled') } })
      window.eval(read('preference.js'))
      assert.equal(form.hidden, false)
      const input = form.elements.measure
      input.value = '15'
      assert.equal(form.checkValidity(), false)
      input.value = '45'
      assert.equal(form.checkValidity(), true)
      form.requestSubmit()
      assert.equal(document.body.style.getPropertyValue('--measure'), '45ch')
      assert.equal(document.querySelector('output').textContent, 'Applied for this visit.')
    } finally { window.close() }
  }
})
