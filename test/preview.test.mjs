import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { renderPreview } from '../scripts/preview.mjs'

test('offline preview keeps both pages, anchors, current navigation and a working counter', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-preview-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['src', 'public', 'kiem.config.json']) {
    cpSync(new URL('../starter/' + dir, import.meta.url), join(root, dir), { recursive: true })
  }
  await buildSite(root)
  const dist = pathToFileURL(join(root, 'dist') + '/')
  const guide = new JSDOM(readFileSync(new URL('client/guide/index.html', dist))).window.document
  const { window } = new JSDOM(await renderPreview(dist), {
    url: new URL('preview.html', dist).href,
    runScripts: 'outside-only',
  })
  t.after(() => window.close())
  const { document } = window
  assert.equal(document.querySelector('#guide').textContent, guide.querySelector('main').textContent)
  assert.equal(document.querySelectorAll('main').length, 1)
  assert.equal(document.querySelectorAll('script').length, 1)
  assert.equal(document.querySelector('script[src], link[rel="stylesheet"]'), null)
  for (const image of document.querySelectorAll('img, link[rel="icon"]')) {
    assert.match(image.src || image.href, /^data:image\/svg\+xml;base64,/)
  }
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    assert.ok(document.getElementById(link.hash.slice(1)), 'Missing destination ' + link.hash)
  }
  assert.equal(document.querySelector('a[href^="/"]'), null)
  assert.ok(document.querySelector('#main a[href="#state"]'))
  assert.ok(document.querySelector('#main a[href="#why"]'))
  assert.ok(document.querySelector('#guide a[href="#counter"]'))

  function onlyVisible(selector) {
    const matches = [...document.querySelectorAll(selector)].filter(
      (el) => window.getComputedStyle(el).display !== 'none',
    )
    assert.equal(matches.length, 1, selector + ' at ' + window.location.hash)
    return matches[0]
  }
  function visit(hash, top) {
    window.location.hash = hash
    assert.equal('#' + onlyVisible('main > div').id, top)
    assert.equal(onlyVisible('.masthead nav').querySelector('[aria-current]').hash, top)
    assert.equal(onlyVisible('.skip').hash, top)
    assert.equal(onlyVisible('.footer').querySelector('a[href^="#"]').hash, top)
  }
  visit('', '#main')
  visit('#guide', '#guide')
  visit('#server', '#guide')
  const example = document.querySelector('#server')
  const ts = example.querySelector('code[data-syntax="ts"]')
  const kiem = example.querySelector('code[data-syntax="kiem"]')
  assert.equal(ts.querySelector('.tok-keyword').textContent, 'export')
  assert.ok([...ts.querySelectorAll('.tok-type')].some(node => node.textContent === 'Request'))
  assert.equal(kiem.querySelector('.tok-binding').textContent, '{{ name }}')
  assert.equal(kiem.querySelector('.tok-attr').textContent, 'href')
  assert.equal(example.querySelector('.tok-command').textContent, 'npm')
  const colors = ['.tok-keyword', '.tok-type', '.tok-string', '.tok-function']
    .map(selector => window.getComputedStyle(ts.querySelector(selector)).color)
  assert.equal(new Set(colors).size, 4)
  const contents = guide.querySelectorAll('.toc a[href^="#"]')
  assert.ok(contents.length)
  for (const link of contents) {
    assert.ok(document.querySelector('#guide .toc a[href="' + link.hash + '"]'))
    visit(link.hash, '#guide')
  }
  visit('#why', '#guide')
  for (const name of ['all', 'js', 'css', 'server-trace', 'links']) {
    document.getElementById(name).click()
    const active = onlyVisible('.why > div')
    assert.equal(active.className, name.replace('-trace', ''))
    assert.ok(active.querySelector('code').textContent.includes('npm run kiem -- why'))
  }
  visit('#counter', '#main')
  visit('#state', '#guide')
  visit('#main', '#main')

  window.eval(document.querySelector('script').textContent)
  document.dispatchEvent(new window.Event('DOMContentLoaded'))
  document.querySelector('#main [data-on-click="count++"]').click()
  assert.equal(document.querySelector('#main output').textContent, '1')
})
