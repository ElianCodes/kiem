import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { analyzeDocument } from '../lib/editor.js'
import { formatDocument } from '../lib/format.js'
import { loadMarkdown } from '../lib/markdown.js'
import { compile, render } from '../lib/template.js'

const file = 'src/pages/index.kiem'
const original = `<div data-state='{"open":false}'>
  <button data-bind-aria-expanded="open" data-on-click="open = !open">Menu</button>
  <nav data-show="open">Links</nav>
</div>`

function missing(source, data = {}, components = {}) {
  const template = JSON.parse(JSON.stringify(compile(source, file)))
  let diagnostic
  assert.throws(() => render(template, data, components), error => {
    diagnostic = error.diagnostic
    return diagnostic?.code === 'UNKNOWN_PROPERTY'
  })
  return diagnostic
}

test('a missing render binding points at the key and explains the nearest browser scope', () => {
  const source = original.replace('\n  ', '\r\n🌱 ')
  const diag = missing(source, { opens: true })
  assert.equal(diag.file, file)
  assert.equal(diag.line, 2)
  const line = source.split('\n')[1]
  assert.equal(diag.column, line.indexOf('"open"') + 2)
  assert.equal(line.slice(diag.column - 1, diag.endColumn - 1), 'open')
  assert.match(diag.hint, /open.*data-state.*data-bind-\*.*loader.*data-show.*module/)
  assert.equal(diag.edit, undefined)
  assert.equal(diag.suggestion, undefined)
  const typo = missing(original.replace('="open"', '="titel"'), { title: 'Private' })
  assert.equal(typo.hint, 'Did you mean "title"?')
  assert.deepEqual(typo.edit, { before: 'titel', after: 'title' })
})

test('the nearest rendered scope wins across nested elements, component slots and siblings', () => {
  const bind = '<button data-bind-aria-expanded="open">Menu</button>'
  const outer = `<div data-state='{"open":true}'>`
  const inner = `<div data-state='{"busy":false}'>`
  const fallback = 'Check the names returned by load() and any local data-each bindings.'
  assert.equal(missing(outer + inner + bind + '</div></div>').hint, fallback)
  assert.match(missing(outer + inner + '</div>' + bind + '</div>').hint, /data-state/)
  assert.match(missing(`<button data-bind-title="open" data-state='{"open":true}'>Menu</button>`).hint, /data-state/)
  const override = `<button data-bind-title="open" data-state='{"open":true}' data-bind-data-state="initial">Menu</button>`
  assert.equal(missing(override, { initial: '{"busy":false}' }).hint, fallback)
  assert.match(missing(override, { initial: '{"open":false}' }).hint, /data-state/)
  assert.equal(missing(outer + '{{ menu.open }}</div>', { menu: {} }).hint, fallback)
  assert.match(missing('<Panel>' + bind + '</Panel>', {}, {
    Panel: compile(outer + '<slot /></div>', 'Panel.kiem'),
  }).hint, /data-state/)
  assert.equal(missing(outer + '<Panel>' + bind + '</Panel></div>', {}, {
    Panel: compile(inner + '<slot /></div>', 'Panel.kiem'),
  }).hint, fallback)
  assert.equal(missing(`<Panel data-state='{"open":true}' />`, {}, {
    Panel: compile(bind, 'Panel.kiem'),
  }).hint, fallback)
})

test('dynamic state keeps source order and reads each loader value once on success', () => {
  const calls = []
  const template = compile('<div data-bind-title="label" data-bind-data-state="initial"></div>', file)
  render(template, {
    get label() { calls.push('label'); return 'Menu' },
    get initial() { calls.push('initial'); return '{"open":true}' },
  })
  assert.deepEqual(calls, ['label', 'initial'])
})

test('formatting preserves the binding and the editor never guesses loader values', t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-scope-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const formatted = formatDocument(original)
  assert.equal(formatDocument(formatted), formatted)
  assert.deepEqual(analyzeDocument(root, file, formatted), [])
  assert.match(missing(formatted).hint, /data-state/)
  const loaderOnly = '<button data-bind-aria-expanded="open">Menu</button>'
  assert.equal(render(compile(loaderOnly, file), { open: false }), '<button aria-expanded="false">Menu</button>')
  assert.equal(render(compile(formatted, file), { open: false }).trim(), render(compile(original, file), { open: false }))
})

test('a same-name loader value stays fixed, while the two documented disclosures stay synchronized', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-disclosure-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, file), original)
  writeFileSync(join(root, 'src/pages/index.page.ts'), 'export function load() { return { open: false } }')
  const source = readFileSync(new URL('../site/src/content/docs/state.md', import.meta.url), 'utf8')
  const { markdown } = await loadMarkdown()
  const docs = JSDOM.fragment(markdown(source).html)
  for (const name of ['links', 'menu']) {
    const path = 'src/pages/' + name + '.kiem'
    const example = docs.querySelector('pre[aria-label="' + path + '"] code')
    assert.ok(example, path)
    writeFileSync(join(root, path), example.textContent)
  }
  const routes = await buildSite(root)
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  function open(path) {
    const { window } = new JSDOM(read(path), { runScripts: 'outside-only' })
    t.after(() => window.close())
    return window.document
  }

  const stale = open('index.html')
  stale.defaultView.eval(read(stale.scripts[0].getAttribute('src')))
  stale.dispatchEvent(new stale.defaultView.Event('DOMContentLoaded'))
  assert.equal(stale.querySelector('nav').hidden, true)
  stale.querySelector('button').click()
  assert.equal(stale.querySelector('nav').hidden, false)
  assert.equal(stale.querySelector('button').getAttribute('aria-expanded'), 'false')

  assert.equal(routes.find(route => route.path === '/links').jsBytes, 0)
  const details = open('links/index.html').querySelector('details')
  assert.equal(details.open, false)
  details.querySelector('summary').click()
  assert.equal(details.open, true)

  const doc = open('menu/index.html')
  const button = doc.querySelector('button')
  const nav = doc.querySelector('nav')
  const link = nav.querySelector('a')
  assert.equal(button.getAttribute('aria-controls'), nav.id)
  assert.equal(button.hidden, true)
  assert.equal(nav.hidden, false)
  assert.equal(doc.scripts.length, 1)
  assert.equal(doc.scripts[0].type, 'module')
  doc.defaultView.eval(doc.scripts[0].textContent)
  function check(expanded) {
    assert.equal(button.hidden, false)
    assert.equal(button.getAttribute('aria-expanded'), String(expanded))
    assert.equal(nav.hidden, !expanded)
  }
  check(false)
  button.click()
  check(true)
  button.click()
  check(false)
  button.click()
  link.focus()
  assert.equal(doc.activeElement, link)
  link.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  check(false)
  assert.equal(doc.activeElement, button)
})
