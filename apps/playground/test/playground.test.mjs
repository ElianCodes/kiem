import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSite } from '../../../lib/build.js'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { JSDOM } from 'jsdom'
import { motionCatalog } from '../../../scripts/docs/motion.mjs'
import { examples } from '../browser/examples.js'
import { decodeShare, encodeShare } from '../browser/share.js'
import { assertHighlight, examples as highlights } from '../../../test/fixtures/highlight.mjs'

const read = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8')

test('a share URL preserves Unicode, ignores unrelated hashes and rejects invalid input', () => {
  const value = { template: '<h1>🌱 café 你好</h1>', css: 'p { color: red }', data: '{"a":"?&/"}' }
  assert.deepEqual(decodeShare(encodeShare(value)), value)
  assert.equal(decodeShare('#play-input'), null)
  for (const hash of ['#code=!','#code=1.e30','#code=2.a', '#code=1.' + 'x'.repeat(325001)])
    assert.throws(() => decodeShare(hash))
  assert.throws(() => encodeShare({ ...value, template: '🌱'.repeat(11000) }))
})

test('the playground is a separate static Kiem deployment with a standalone offline build', () => {
  const config = JSON.parse(read('wrangler.jsonc'))
  assert.equal(config.routes[0].pattern, 'play.kiem.build')
  assert.equal(config.main, undefined)
  const report = JSON.parse(read('kiem-manifest.json')).routes
  assert.equal(report.length, 1)
  assert.equal(report[0].file, 'src/pages/index.kiem')
  assert.equal(report[0].mode, 'static')
  assert.equal(report[0].unmeasuredScripts, false)
  const { window } = new JSDOM(read('client/index.html'))
  const { document } = window
  const metadata = key => document.head.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content
  assert.equal(metadata('og:url'), 'https://play.kiem.build/')
  assert.equal(metadata('og:image'), 'https://play.kiem.build/og.png')
  assert.equal(metadata('twitter:card'), 'summary_large_image')
  assert.equal(metadata('twitter:image'), metadata('og:image'))
  assert.ok(metadata('og:image:alt'))
  const png = readFileSync(new URL('../dist/client/og.png', import.meta.url))
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630])
  assert.ok(document.querySelector('a[href="https://github.com/Kiemlabs/kiem/tree/main/apps/playground"]'))
  window.close()
  // The compiler itself contains a stylesheet link template as a JS string.
  const offline = new JSDOM(read('playground.html')).window
  assert.equal(offline.document.querySelector('script[src], link[rel~="stylesheet"]'), null)
  offline.close()
})

// Run the actual inline compiler in a worker thread. Only the browser messaging
// boundary and clipboard need a small adapter for this DOM harness.
function page(t, hash = '', base = 'https://play.kiem.build/', initialExample) {
  let copied
  const children = []
  const dom = new JSDOM(read('playground.html'), {
    url: base + hash,
    runScripts: 'outside-only',
  })
  t.after(() => {
    dom.window.close()
    return Promise.all(children.map(child => child.terminate()))
  })
  const { window } = dom
  const { document } = window
  Object.assign(window, { TextEncoder, TextDecoder, Blob })
  window.URL.createObjectURL = blob => blob
  window.navigator.clipboard = { async writeText(text) { copied = text } }
  window.Worker = class {
    constructor(blob) {
      this.ready = blob.text().then(js => {
        this.child = new Worker(`
          const {parentPort} = require('node:worker_threads')
          globalThis.self = globalThis
          self.postMessage = value => parentPort.postMessage(value)
          parentPort.on('message', data => self.onmessage({data}));
          ${js}
        `, { eval: true })
        children.push(this.child)
        this.child.on('message', data => this.onmessage({ data }))
        return this.child
      })
    }
    async postMessage(value) { (await this.ready).postMessage(value) }
    terminate() { this.child?.terminate() }
  }
  if (initialExample) document.getElementById('playground').dataset.initialExample = initialExample
  window.eval(document.querySelector('script').textContent)
  const el = key => document.getElementById('play-' + key)
  async function until(fn) {
    for (let i = 0; i < 250 && !fn(); i++) await delay(12)
    assert.ok(fn(), el('status').textContent + ' ' + el('frame').srcdoc.slice(-700))
  }
  function change(text) {
    el('input').value = text
    el('input').dispatchEvent(new window.Event('input'))
  }
  function choose(index) {
    el('example').value = String(index)
    el('example').dispatchEvent(new window.Event('change'))
  }
  return { window, document, el, until, change, choose, copied: () => copied }
}

test('the live editor preserves source and highlights the same examples as the docs', async t => {
  const { el, change, until } = page(t)
  await until(() => el('frame').srcdoc)
  for (const fixture of highlights) {
    change(fixture.source)
    assert.equal(el('input').value, fixture.source)
    assertHighlight(el('highlight'), fixture)
  }
})

function assertWaterBalance(root, drops) {
  assert.equal(root.querySelector('output').textContent, String(drops))
  const messages = [...root.querySelectorAll('[role="status"] [data-show]')]
  assert.equal(messages.length, 3)
  const visible = messages.filter(node => !node.hidden)
  assert.deepEqual(visible.map(node => node.getAttribute('data-show')), [
    drops < 0 ? 'drops < 0' : drops > 0 ? 'drops > 0' : 'drops === 0',
  ])
}

test('the initial HTML shows one seedling message before the preview runtime starts', async t => {
  const { el, change, until } = page(t)
  el('tab-html').click()
  for (const drops of [0, -1, 1]) {
    const state = JSON.stringify({ drops })
    change(examples[0].template.replace('{"drops":0}', state).replace('>0</output>', `>${drops}</output>`))
    await until(() => JSDOM.fragment(el('result').textContent).querySelector('main')?.dataset.state === state)
    assertWaterBalance(JSDOM.fragment(el('result').textContent), drops)
    assertWaterBalance(JSDOM.fragment(el('frame').srcdoc), drops)
  }
})

test('a condition error explains the syntax and the suggested key repair preserves the comparison', async t => {
  const { el, document, change, until } = page(t)
  el('tab-diagnostics').click()
  change(examples[0].template.replace('drops < 0', 'drops < other'))
  await until(() => el('status').textContent.includes('INVALID_SHOW'))
  const invalid = JSON.parse(el('result').textContent).diagnostics[0]
  assert.ok(invalid.hint)
  assert.ok(JSDOM.fragment(el('frame').srcdoc).textContent.includes(invalid.hint))
  change(examples[0].template.replace('drops < 0', 'drpos < 0'))
  await until(() => el('status').textContent.includes('UNKNOWN_STATE_KEY'))
  const typo = JSON.parse(el('result').textContent).diagnostics[0]
  assert.deepEqual(typo.edit, { before: 'drpos', after: 'drops' })
  const fix = document.querySelector('.play-fix')
  assert.equal(fix.hidden, false)
  fix.click()
  await until(() => el('status').textContent.includes('Compiled'))
  assert.equal(el('input').value, examples[0].template)
  assertWaterBalance(JSDOM.fragment(el('frame').srcdoc), 0)
})

test('live editing, real counter, compiler diagnostics, repair, inspector, sharing and reset', async t => {
  const { el, document, until, change, choose, copied } = page(t)
  const frame = el('frame')
  await until(() => frame.srcdoc.includes('Grow a little basil.'))
  assert.equal(frame.getAttribute('sandbox'), 'allow-scripts')
  assert.match(frame.srcdoc, /Content-Security-Policy/)
  assert.match(frame.srcdoc, /script-src 'nonce-/)
  assert.match(el('highlight').innerHTML, /tok-binding/)
  assert.ok(el('js').textContent !== '0 B JS')
  // Only the built-in counter fixture is executed in this test document.
  const preview = new JSDOM(frame.srcdoc, { runScripts: 'dangerously' })
  await new Promise(resolve => preview.window.addEventListener('load', resolve, { once: true }))
  const counter = preview.window.document
  function click(action, expected) {
    counter.querySelector(`[data-on-click="${action}"]`).click()
    assertWaterBalance(counter, expected)
  }
  assertWaterBalance(counter, 0)
  click('drops--', -1)
  click('drops++', 0)
  click('drops++', 1)
  click('drops = 0', 0)
  click('drops--', -1)
  click('drops = 0', 0)
  preview.window.close()
  el('tab-data').click()
  change('{"title":"Gent 🌱"}')
  await until(() => frame.srcdoc.includes('Gent 🌱'))
  el('tab-html').click()
  assert.match(el('result').textContent, /<h1>Gent 🌱<\/h1>/)
  el('copy').click()
  assert.match(copied(), /<h1>Gent 🌱<\/h1>/)
  el('tab-ast').click()
  assert.equal(JSON.parse(el('result').textContent).file, 'index.kiem')
  el('tab-css').click()
  change('h1 { color: teal }')
  await until(() => frame.srcdoc.includes('color: teal'))
  el('share').click()
  const url = new URL(copied())
  assert.equal(url.origin, 'https://play.kiem.build')
  assert.equal(url.search, '')
  const shared = page(t, url.hash)
  await shared.until(() => shared.el('frame').srcdoc.includes('Gent 🌱'))
  assert.ok(shared.el('frame').srcdoc.includes('color: teal'))
  el('reset').click()
  await until(() => frame.srcdoc.includes('Grow a little basil.'))
  choose(1)
  await until(() => frame.srcdoc.includes('Build a compiler'))
  assert.equal(el('js').textContent, '0 B JS')
  choose(2)
  await until(() => frame.srcdoc.includes('data-model'))
  choose(examples.length - 1)
  await until(() => el('status').textContent.includes('UNKNOWN_PROPERTY'))
  el('tab-diagnostics').click()
  const d = JSON.parse(el('result').textContent).diagnostics[0]
  assert.equal(d.edit.after, 'post.title')
  document.querySelector('.play-fix').click()
  await until(() => frame.srcdoc.includes('healthy soil'))
  assert.equal(JSON.parse(el('result').textContent).ok, true)
  change('<p></div>')
  await until(() => el('status').textContent.includes('MISMATCHED_TAG'))
  change('<script>alert(1)</script>')
  await until(() => el('status').textContent.includes('PREVIEW_RESTRICTED'))
  assert.doesNotMatch(frame.srcdoc, /alert\(1\)/)
  el('tab-data').click()
  change('{"bad":}')
  await until(() => el('status').textContent.includes('INVALID_JSON'))
  assert.ok(el('frame').hidden)
})

test('offline sharing omits local file paths', async t => {
  const local = page(t, '', 'file:///local/path/playground.html')
  await local.until(() => local.el('frame').srcdoc.includes('Grow a little basil.'))
  local.el('share').click()
  assert.match(local.copied(), /^#code=1\./)
  assert.equal(decodeShare(local.copied()).template, examples[0].template)
  local.el('motion').click()
  local.el('share').click()
  assert.equal(decodeShare(local.copied()).motion, true)
  const reopened = page(t, local.copied(), 'file:///other/path/playground.html')
  assert.equal(reopened.el('motion').checked, true)
  await reopened.until(() => reopened.el('status').textContent.includes('0 B Motion CSS'))
})

test('Settings toggles Motion on the current draft and round-trips both modes', async t => {
  const { el, document, window, change, until, copied } = page(t)
  const settings = el('settings')
  const summary = settings.querySelector('summary')
  const motion = el('motion')
  assert.equal(motion.checked, false)
  assert.equal(settings.open, false)
  assert.equal(motion.labels[0].textContent.trim(), 'Motion')
  const draft = {
    template: '<h1 data-scroll="fade-up">{{ title }}</h1>',
    data: '{"title":"Ghent 🌱"}',
    css: 'h1 { color: teal }',
  }
  change(draft.template)
  el('tab-data').click()
  change(draft.data)
  el('tab-css').click()
  change(draft.css)
  el('input').setSelectionRange(5, 10)
  el('tab-html').click()
  summary.click()
  assert.equal(settings.open, true)
  motion.click()
  await until(() => el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  assert.equal(el('input').value, draft.css)
  assert.equal(el('input').selectionStart, 5)
  assert.equal(el('source').getAttribute('aria-labelledby'), 'play-tab-css')
  assert.equal(el('output').getAttribute('aria-labelledby'), 'play-tab-html')
  assert.match(el('result').textContent, /Ghent 🌱/)
  motion.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.equal(settings.open, false)
  assert.equal(document.activeElement, summary)

  el('share').click()
  const enabled = new URL(copied()).hash
  assert.deepEqual(decodeShare(enabled), { ...draft, motion: true })
  el('reset').click()
  assert.equal(motion.checked, false)
  const shared = page(t, enabled)
  await shared.until(() => shared.el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  assert.equal(shared.el('motion').checked, true)
  shared.el('tab-motion').click()
  shared.el('motion').click()
  assert.equal(shared.el('tab-motion').hidden, true)
  assert.equal(shared.el('tab-motion').tabIndex, -1)
  assert.equal(shared.el('output').getAttribute('aria-labelledby'), 'play-tab-preview')
  await shared.until(() => !shared.el('frame').srcdoc.includes('data-generated="motion"'))
  assert.match(shared.el('frame').srcdoc, /Ghent 🌱/)
  assert.doesNotMatch(shared.el('status').textContent, /Motion/)
  shared.el('share').click()
  const disabled = new URL(shared.copied()).hash
  assert.equal(disabled, encodeShare(draft))
  const plain = page(t, disabled)
  await plain.until(() => plain.el('frame').srcdoc.includes('Ghent 🌱'))
  assert.equal(plain.el('motion').checked, false)
  assert.doesNotMatch(plain.el('frame').srcdoc, /kiem-scroll-fade-up/)
  shared.el('reset').click()
  assert.equal(shared.el('motion').checked, true)
  await shared.until(() => shared.el('frame').srcdoc.includes('kiem-scroll-fade-up'))
})

test('every Motion reference link compiles in the shipped playground with the advertised CSS', async t => {
  const { rows } = motionCatalog()
  // Reopen a v1 project independently of the current share encoder.
  const saved = { template: '<p data-scroll="fade-up">Saved print</p>', data: '{}', css: '', motion: true }
  const { window, el, until } = page(t, '#code=1.' + Buffer.from(JSON.stringify(saved)).toString('base64url'))
  await until(() => el('frame').srcdoc.includes('Saved print'))
  assert.ok(el('motion').checked)
  assert.match(el('frame').srcdoc, /animation-range: entry 0% cover 32%;/)
  for (const row of rows) {
    window.location.hash = new URL(row.editor).hash
    await until(() => el('input').value === row.template && !el('frame').srcdoc.includes('Saved print') && el('frame').srcdoc.includes(row.css))
    assert.ok(el('motion').checked)
    el('tab-motion').click()
    assert.equal(el('result').textContent, row.css, row.id)
    el('motion').click()
    await until(() => el('status').textContent.includes('Compiled') && !el('frame').srcdoc.includes('data-generated="motion"'))
    assert.equal(el('input').value, row.template)
  }
})

test('disabling Motion clears a live preset error without editing the source', async t => {
  const { el, document, until, change } = page(t)
  const template = '<p data-scroll="fdae-up">Hello</p>'
  change(template)
  el('tab-diagnostics').click()
  el('motion').click()
  await until(() => el('status').textContent.includes('INVALID_MOTION'))
  const fix = document.querySelector('.play-fix')
  assert.equal(fix.hidden, false)
  el('motion').click()
  assert.equal(fix.hidden, true)
  await until(() => el('status').textContent.includes('Compiled'))
  assert.equal(el('input').value, template)
  assert.equal(JSON.parse(el('result').textContent).ok, true)
  assert.ok(el('frame').srcdoc.includes(template))
})

test('a dedicated offline Motion entry still gives shared projects priority', async t => {
  const { el, window, until } = page(t, '', 'file:///local/path/motion.html', 'motion')
  await until(() => el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  window.location.hash = encodeShare(examples[1])
  await until(() => el('frame').srcdoc.includes('Build a compiler'))
  assert.equal(el('tab-motion').hidden, true)
  assert.equal(el('motion').checked, false)
  window.location.hash = '#stack'
  await until(() => el('frame').srcdoc.includes('kiem-scroll-stack'))
  assert.equal(el('motion').checked, true)
  window.location.hash = '#motion'
  await until(() => el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  assert.equal(el('tab-motion').hidden, false)
})

test('Motion previews and copies the generated sheet separately across edits, sharing and reset', async t => {
  const { el, window, document, copied, until, change } = page(t, '#motion')
  const frame = el('frame')
  const sheet = () => JSDOM.fragment(frame.srcdoc).querySelector('style[data-generated="motion"]')?.textContent
  await until(() => frame.srcdoc.includes('kiem-scroll-fade-up'))
  assert.equal(el('tab-motion').hidden, false)
  assert.match(el('help').textContent, /Experimental Motion/)
  assert.equal(el('js').textContent, '0 B JS')
  assert.doesNotMatch(frame.srcdoc, /<script/)
  assert.equal(JSDOM.fragment(frame.srcdoc).querySelectorAll('[data-scroll]').length, 3)
  assert.equal(sheet().match(/@keyframes/g).length, 1)
  assert.ok(el('status').textContent.includes(Buffer.byteLength(sheet()).toLocaleString('en') + ' B Motion CSS'))
  el('tab-html').click()
  el('tab-html').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight' }))
  assert.equal(document.activeElement, el('tab-motion'))
  assert.equal(el('output').getAttribute('aria-labelledby'), 'play-tab-motion')
  assert.equal(el('result').textContent, sheet())
  el('copy').click()
  assert.equal(copied(), sheet())
  el('tab-css').click()
  assert.doesNotMatch(el('input').value, /@keyframes/)
  el('tab-template').click()
  const zoom = el('input').value.replace('fade-up', 'zoom-in')
  change(zoom)
  await until(() => el('result').textContent.includes('kiem-scroll-zoom-in'))
  assert.doesNotMatch(sheet(), /fade-up/)
  el('share').click()
  const { hash } = new URL(copied())
  assert.equal(decodeShare(hash).motion, true)
  const shared = page(t, hash)
  await shared.until(() => shared.el('frame').srcdoc.includes('kiem-scroll-zoom-in'))
  assert.equal(shared.el('input').value, zoom)

  change(zoom.replace('data-scroll="zoom-in"', ''))
  await until(() => el('status').textContent.includes('· 0 B Motion CSS'))
  assert.equal(sheet(), undefined)
  assert.equal(el('copy').disabled, true)
  assert.match(el('result').textContent, /No Motion CSS generated/)
  el('reset').click()
  await until(() => frame.srcdoc.includes('kiem-scroll-fade-up'))
  assert.equal(el('tab-motion').hidden, false)
  assert.equal(frame.hidden, false)
})

test('adding a seventh stop to Stacking cards reuses the same CSS and shares the edit', async t => {
  const { el, choose, change, until, copied } = page(t)
  const index = examples.findIndex(item => item.name === 'Motion · Stacking cards')
  choose(index)
  const preview = () => JSDOM.fragment(el('frame').srcdoc)
  const sheet = () => preview().querySelector('style[data-generated="motion"]')?.textContent
  await until(() => preview().querySelectorAll('ol[data-scroll="stack"] > li').length === 6)
  const css = sheet()
  assert.ok(css)
  assert.doesNotMatch(examples[index].css, /@keyframes|animation|sticky/)
  el('tab-data').click()
  const data = JSON.parse(el('input').value)
  data.stops.push('Portus Ganda')
  change(JSON.stringify(data))
  await until(() => preview().querySelector('li:nth-child(7)')?.textContent === 'Portus Ganda')
  assert.equal(sheet(), css)
  assert.equal(el('js').textContent, '0 B JS')
  el('share').click()
  const shared = decodeShare(new URL(copied()).hash)
  assert.equal(shared.motion, true)
  assert.equal(shared.css, examples[index].css)
  assert.deepEqual(JSON.parse(shared.data), data)
  el('tab-template').click()
  change(el('input').value.replace(' data-scroll="stack"', ''))
  await until(() => el('status').textContent.includes('0 B Motion CSS'))
  assert.equal(sheet(), undefined)
  assert.equal(preview().querySelectorAll('ol > li').length, 7)
})

test('ordinary examples and existing links never opt in from markup, and skip the hidden Motion tab', async t => {
  const example = examples.findIndex(item => item.motion)
  const { template, data, css } = examples[example]
  const { el, document, window, until, choose } = page(t, encodeShare({ template, data, css }))
  await until(() => el('frame').srcdoc.includes('data-scroll="fade-up"'))
  assert.equal(el('tab-motion').hidden, true)
  assert.doesNotMatch(el('frame').srcdoc, /@keyframes/)
  el('tab-html').click()
  el('tab-html').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight' }))
  assert.equal(document.activeElement, el('tab-ast'))
  choose(example)
  await until(() => el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  el('tab-motion').click()
  choose(0)
  await until(() => el('frame').srcdoc.includes('Grow a little basil.'))
  assert.equal(el('tab-motion').hidden, true)
  assert.equal(el('motion').checked, false)
  assert.equal(el('output').getAttribute('aria-labelledby'), 'play-tab-preview')
  assert.doesNotMatch(el('status').textContent, /Motion/)
})

test('experimental Motion repairs a typo and outputs the same CSS as a static project', async t => {
  const { template, data } = examples.find(item => item.motion)
  const root = mkdtempSync(join(tmpdir(), 'kiem-play-motion-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, 'kiem.config.json'), '{"experimental":{"motion":true}}')
  writeFileSync(join(root, 'src/pages/index.kiem'), template)
  writeFileSync(join(root, 'src/pages/index.page.ts'), 'export function load() { return ' + data + ' }')
  const [route] = await buildSite(root)
  const css = readFileSync(join(root, 'dist/client', route.motion.source), 'utf8')
  const { el, document, until, change } = page(t, '#motion')
  await until(() => el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  change(template.replace('fade-up', 'fdae-up'))
  await until(() => el('status').textContent.includes('INVALID_MOTION'))
  document.querySelector('.play-fix').click()
  await until(() => el('frame').srcdoc.includes('kiem-scroll-fade-up'))
  assert.equal(el('input').value, template)
  el('tab-motion').click()
  assert.equal(el('result').textContent, css)
  el('tab-data').click()
  change('{"leaves":[]}')
  await until(() => el('status').textContent.includes('0 B Motion CSS'))
  assert.doesNotMatch(el('frame').srcdoc, /@keyframes/)
})
