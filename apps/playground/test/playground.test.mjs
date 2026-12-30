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
import { decodeShare, encodeShare, readShare } from '../browser/share.js'
import { alpha9, alpha10, defaults, previousBuild } from '../browser/builds.js'
import { compileSnippet, renderSnippet } from '../browser/snippet.js'
import * as compiler from '../../../lib/template.js'
import { reproduction } from '../browser/report.js'
import { assertHighlight, examples as highlights } from '../../../test/fixtures/highlight.mjs'
import { candidate, evidence, release, reports } from '../../../test/fixtures/playground-reports.mjs'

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

// Run the actual inline compiler in a worker thread. Adapt browser messaging,
// clipboard and native dialog methods that this DOM harness lacks.
function page(t, hash = '', base = 'https://play.kiem.build/', initialExample) {
  let copied, hold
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
  window.confirm = () => true
  window.URL.createObjectURL = blob => blob
  window.navigator.clipboard = { async writeText(text) { copied = text } }
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal() { this.open = true },
    close() { this.open = false },
  })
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
        this.child.on('message', data => {
          const send = () => this.onmessage({ data })
          if (hold) hold(send)
          else send()
        })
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
  function holdNextReply() {
    return new Promise(resolve => { hold = send => { hold = undefined; resolve(send) } })
  }
  return { window, document, el, until, change, choose, copied: () => copied, holdNextReply }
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
  assert.match(local.copied(), /^#code=2\./)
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

const bugForm = 'https://github.com/Kiemlabs/kiem/issues/new?template=01-bug.yml'
const version = defaults.compiler

async function reopenReproduction(t, markdown, inputs, diagnostic) {
  const link = markdown.match(/https:\/\/play\.kiem\.build\/#code=[\w.-]+/)[0]
  assert.ok(markdown.includes('Kiem ' + version))
  assert.ok(markdown.includes(diagnostic.code))
  assert.ok(markdown.includes([diagnostic.file, diagnostic.line, diagnostic.column].join(':')))
  const { el, until } = page(t, new URL(link).hash)
  el('tab-diagnostics').click()
  await until(() => el('result').textContent)
  assert.deepEqual(JSON.parse(el('result').textContent).diagnostics[0], diagnostic)
  for (const key of ['template', 'data', 'css']) {
    el('tab-' + key).click()
    assert.equal(el('input').value, inputs[key])
  }
  assert.equal(el('motion').checked, inputs.motion)
  return link
}

test('bug review snapshots a fresh broken edit with Unicode and nested fragment before any handoff', async t => {
  const inputs = { template: '<p>café & 🌱</div>', data: '{"name":"A&B"}', css: 'p { color: teal }', motion: true }
  const { el, until, change, window, copied } = page(t,
    encodeShare({ ...inputs, template: '<p>old</p>' }), 'file:///private/project/playground.html')
  await until(() => el('frame').srcdoc.includes('old'))
  el('tab-diagnostics').click()
  change(inputs.template)
  el('report').click()
  assert.equal(el('wait').hidden, false)
  assert.equal(el('snapshot').hidden, true)
  await until(() => !el('snapshot').hidden)
  const d = JSON.parse(el('result').textContent).diagnostics[0]
  assert.equal(d.code, 'MISMATCHED_TAG')
  assert.equal(el('review').open, true)
  assert.match(el('privacy').textContent, /public.*secrets.*private/i)
  assert.deepEqual(JSON.parse(el('files').textContent), inputs)
  assert.equal(el('manual').href, bugForm)
  assert.equal(el('draft').target, '_blank')
  assert.match(el('draft').rel, /noreferrer/)
  assert.equal(copied(), undefined)
  const steps = 'Open CSS & data\nClick “🌱” #2?'
  el('steps').value = steps
  el('steps').dispatchEvent(new window.Event('input'))
  const url = new URL(el('draft').href)
  assert.equal(url.hash, '')
  assert.match(url.href, /%23code%3D[12]\./)
  assert.doesNotMatch(url.href, /private|file%3A/)
  assert.equal(url.searchParams.get('template'), '01-bug.yml')
  assert.equal(url.searchParams.get('version'), 'Kiem ' + version + ' compiler · Preview runtime ' + defaults.previewRuntime)
  assert.equal(url.searchParams.get('reproduce'), steps)
  assert.ok(url.searchParams.get('actual').includes(d.message))
  assert.equal(url.searchParams.get('area'), 'Website and playground')
  assert.ok(el('markdown').value.includes(url.searchParams.get('area')))
  const template = readFileSync(new URL('../../../.github/ISSUE_TEMPLATE/01-bug.yml', import.meta.url), 'utf8')
  assert.ok(template.split('id: area')[1].split('validations:')[0].includes('- ' + url.searchParams.get('area') + '\n'))
  el('observed').value = 'First edit after starting the example.'
  el('observed').dispatchEvent(new window.Event('input'))
  const combined = new URL(el('draft').href).searchParams.get('actual')
  assert.equal(combined, url.searchParams.get('actual') + '\n\n' + el('observed').value)
  assert.ok(el('markdown').value.includes(el('observed').value))
  assert.ok(el('markdown').value.includes(steps))
  el('copy-markdown').click()
  await until(() => el('feedback').textContent.includes('copied'))
  assert.equal(copied(), el('markdown').value)
  assert.equal(await reopenReproduction(t, copied(), inputs, d), url.searchParams.get('playground'))
  assert.equal(window.location.protocol, 'file:')
})

test('copy reproduction preserves invalid JSON, shows the error location and selects text on clipboard denial', async t => {
  const inputs = { template: '<p>Hello</p>', data: '{\n  "title": "© & 💧",\n}', css: '', motion: false }
  const { el, until, window, document, copied } = page(t, encodeShare(inputs))
  el('tab-diagnostics').click()
  await until(() => el('status').textContent.includes('INVALID_JSON'))
  const d = JSON.parse(el('result').textContent).diagnostics[0]
  assert.equal(d.file, 'data.json')
  assert.equal(d.line, 3)
  assert.equal(d.column, 1)
  for (const id of ['report', 'reproduction']) {
    assert.equal(el(id).hidden, false)
    assert.equal(el(id).tagName, 'BUTTON')
    el(id).focus()
    assert.equal(document.activeElement, el(id))
  }
  window.navigator.clipboard.writeText = async () => { throw new Error('denied') }
  el('reproduction').click()
  assert.equal(el('review').open, true)
  assert.equal(copied(), undefined)
  assert.equal(el('feedback').textContent, '')
  el('copy-markdown').click()
  await until(() => el('feedback').textContent.includes('manually'))
  const area = el('markdown')
  assert.equal(document.activeElement, area)
  assert.equal(area.selectionStart, 0)
  assert.equal(area.selectionEnd, area.value.length)
  await reopenReproduction(t, area.value, inputs, d)
  el('close').click()
  assert.equal(el('review').open, false)
})

test('a late compiler error never attaches to a corrected draft or a runtime report', async t => {
  const { el, window, until, change, choose, holdNextReply } = page(t)
  await until(() => el('status').textContent.includes('Compiled'))
  const pending = holdNextReply()
  choose(examples.length - 1)
  const stale = await pending
  change('<p></div>')
  await until(() => el('status').textContent.includes('MISMATCHED_TAG'))
  el('report').click()
  assert.match(el('markdown').value, /MISMATCHED_TAG/)
  change('<b>first edit</b>')
  assert.equal(el('review').open, false)
  assert.equal(el('reproduction').hidden, true)
  assert.doesNotMatch(el('status').textContent, /MISMATCHED_TAG/)
  assert.doesNotMatch(el('frame').srcdoc, /MISMATCHED_TAG/)
  change('<p>Corrected</p>')
  el('report').click()
  stale()
  assert.equal(el('snapshot').hidden, true)
  await until(() => !el('snapshot').hidden)
  assert.equal(el('reproduction').hidden, true)
  assert.doesNotMatch(el('markdown').value, /MISMATCHED_TAG|UNKNOWN_PROPERTY/)
  assert.ok(el('markdown').value.includes(encodeShare({ ...examples.at(-1), template: '<p>Corrected</p>' })))
  choose(0)
  await until(() => el('status').textContent.includes('Compiled'))
  el('report').click()
  el('steps').value = 'Click Drain twice, then Add water.'
  el('steps').dispatchEvent(new window.Event('input'))
  const url = new URL(el('draft').href)
  assert.equal(url.searchParams.has('actual'), false)
  assert.equal(url.searchParams.get('reproduce'), el('steps').value)
  const note = 'I saw −1 & café 🌱 instead of 1.\nThe preview reset on reload.'
  el('observed').value = note
  el('observed').dispatchEvent(new window.Event('input'))
  const next = new URL(el('draft').href)
  assert.equal(next.searchParams.get('actual'), note)
  assert.equal(next.searchParams.get('reproduce'), el('steps').value)
  assert.equal(next.searchParams.get('playground'), url.searchParams.get('playground'))
  assert.ok(el('markdown').value.includes(note))
  el('observed').value = note.repeat(200)
  el('observed').dispatchEvent(new window.Event('input'))
  assert.equal(el('draft').hasAttribute('href'), false)
  assert.ok(el('markdown').value.includes(note.repeat(200)))
  el('close').click()
  el('report').click()
  assert.equal(el('observed').value, '')
  assert.equal(new URL(el('draft').href).searchParams.has('actual'), false)
  assert.equal(new URL(url.searchParams.get('playground')).hash, encodeShare(examples[0]))
})

test('GitHub prefills stop at 4096 encoded bytes without shortening the Markdown', () => {
  const draft = { template: '<p>Hello</p>', data: '{}', css: '' }
  const make = steps => reproduction(bugForm, defaults, draft, undefined, steps)
  const seed = 'A&B 🌱'
  const exact = seed + 'x'.repeat(4096 - Buffer.byteLength(make(seed).href))
  assert.equal(Buffer.byteLength(make(exact).href), 4096)
  assert.equal(make(exact + 'a').href, undefined)
  assert.ok(make(exact + 'a').markdown.endsWith(exact + 'a'))
})

test('large reports keep complete links and oversized inputs remain copyable without a URL', async t => {
  const { el, window, change, until, copied } = page(t)
  await until(() => el('status').textContent.includes('Compiled'))
  for (const length of [5000, 41000]) {
    const template = '<p>' + 'x'.repeat(length) + ' & end</p>'
    change(template)
    el('report').click()
    await until(() => !el('snapshot').hidden)
    el('steps').value = '🌱'.repeat(500)
    el('steps').dispatchEvent(new window.Event('input'))
    assert.equal(el('draft').hidden, true)
    assert.equal(el('draft').hasAttribute('href'), false)
    assert.equal(el('manual').href, bugForm)
    el('copy-markdown').click()
    assert.equal(copied(), el('markdown').value)
    assert.ok(copied().endsWith(el('steps').value))
    if (length === 5000) {
      assert.match(el('fallback').textContent, /too long/i)
      assert.equal(decodeShare(new URL(copied().split('\n\n')[1]).hash).template, template)
    } else {
      assert.match(copied(), /SOURCE_LIMIT/)
      assert.doesNotMatch(copied(), /#code=/)
      assert.ok(copied().includes(template))
      assert.match(el('fallback').textContent, /share limit/)
    }
    el('close').click()
  }
})

test('forked inputs stay independent across history, reset, invalid JSON and fresh tabs', async t => {
  const a = { template: '<p>Shared 🌱</p>', data: '{"a":"A & B"}', css: 'p {color: teal}' }
  const hash = encodeShare(a)
  const { el, change, window, until, copied } = page(t, hash)
  await until(() => el('status').textContent.includes('Compiled'))
  assert.equal(el('branch').hidden, false)
  assert.equal(el('fork').textContent, 'Fork example')
  const b = { ...a, template: '<p>Fork</p>', data: '{"broken":', motion: true }
  change(b.template)
  el('tab-data').click()
  change(b.data)
  el('motion').click()
  el('fork').click()
  await until(() => el('status').textContent.includes('INVALID_JSON'))
  assert.equal(el('fork').textContent, 'View original')
  assert.match(el('branch-help').textContent, /Reset.*forked/)
  assert.equal(el('input').value, b.template)
  el('tab-css').click()
  const css = 'p { color: green }'
  change(css)
  el('share').click()
  const fork = new URL(copied()).hash
  assert.equal(window.location.hash, hash)
  assert.equal(fork, encodeShare({ ...b, css }))
  assert.deepEqual(decodeShare(fork), { ...b, css })
  assert.deepEqual(Object.keys(window.history.state), ['kiemView'])

  window.history.back()
  await until(() => el('input').value === a.template && el('status').textContent.includes('Compiled'))
  assert.equal(el('fork').textContent, 'Return to fork')
  assert.equal(el('motion').checked, false)
  el('tab-data').click()
  assert.equal(el('input').value, a.data)
  change('{"keep":true}')
  window.history.forward()
  await until(() => el('input').value === b.template && el('status').textContent.includes('INVALID_JSON'))
  el('tab-css').click()
  assert.equal(el('input').value, css)
  el('reset').click()
  el('tab-css').click()
  assert.equal(el('input').value, a.css)
  el('tab-data').click()
  assert.equal(el('input').value, b.data)
  el('fork').click()
  el('tab-data').click()
  assert.equal(el('input').value, '{"keep":true}')
  el('reset').click()
  el('tab-data').click()
  assert.equal(el('input').value, a.data)
  await until(() => el('status').textContent.includes('Compiled'))

  for (const [link, inputs, outcome] of [[hash, a, 'Compiled'], [fork, { ...b, css }, 'INVALID_JSON']]) {
    const fresh = page(t, link)
    await fresh.until(() => fresh.el('status').textContent.includes(outcome))
    assert.equal(fresh.el('fork').textContent, 'Fork example')
    for (const key of ['template', 'data', 'css']) {
      fresh.el('tab-' + key).click()
      assert.equal(fresh.el('input').value, inputs[key])
    }
    assert.equal(fresh.el('motion').checked, !!inputs.motion)
    fresh.el('fork').click()
    fresh.el('share').click()
    assert.equal(new URL(fresh.copied()).hash, link)
    await fresh.until(() => fresh.el('status').textContent.includes(outcome))
  }
})

test('leaving a shared example protects uncopied changes on either side', async t => {
  const hash = encodeShare({ template: '<p>Original</p>', data: '{}', css: '' })
  const { el, window, change, choose, until } = page(t, hash)
  const leaving = () => !window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }))
  assert.equal(leaving(), false)
  change('<p>Keep this</p>')
  el('fork').click()
  el('fork').click()
  assert.equal(leaving(), true)
  let calls = 0
  window.confirm = () => { calls++; return false }
  choose(1)
  assert.equal(calls, 1)
  assert.equal(el('example').value, 'shared')
  window.location.hash = '#motion'
  await until(() => calls === 2)
  assert.equal(window.location.hash, hash)
  el('fork').click()
  assert.equal(el('input').value, '<p>Keep this</p>')
  el('share').click()
  await until(() => !leaving())
  choose(1)
  assert.equal(calls, 2)
  assert.equal(el('branch').hidden, true)
  await until(() => el('frame').srcdoc.includes('Build a compiler'))
})

test('repeated escaped state is charged before the preview renderer runs', () => {
  const ast = compileSnippet(compiler, '<div data-each="row of rows" data-bind-data-state="initial"></div>')
  const initial = { label: '&'.repeat(2500) }
  for (const value of [initial, JSON.stringify(initial), { label: '🌱'.repeat(2600) }]) {
    let calls = 0
    const fake = { render() { calls++; return '' }, validate() { calls++; return '' } }
    assert.throws(() => renderSnippet(fake, ast, { rows: Array(100).fill(1), initial: value }),
      error => error.diagnostic?.code === 'PREVIEW_LIMIT')
    assert.equal(calls, 0)
  }
})

test('the preview counts escaped JSON script data before rendering repeated rows', () => {
  const ast = compileSnippet(compiler,
    '<div data-each="row of rows"><script type="application/json" data-json="value"></script></div>')
  const data = { rows: Array(100).fill(1), value: { label: '<&%'.repeat(600) } }
  assert.throws(() => renderSnippet({}, ast, data), error => error.diagnostic?.code === 'PREVIEW_LIMIT')
  assert.match(renderSnippet(compiler, ast, { ...data, rows: [1] }), /script type="application\/json"/)
})

test('state interpolation charges literal percent escapes only for a dynamic attribute', () => {
  const values = { rows: Array(100).fill(1), suffix: 'x' }
  const ast = suffix => compileSnippet(compiler,
    `<div data-each="row of rows" data-state='{"label":"${'%'.repeat(2000)}${suffix}"}'></div>`)
  assert.doesNotThrow(() => renderSnippet(compiler, ast('x'), values))
  assert.throws(() => renderSnippet({}, ast('{{suffix}}'), values),
    error => error.diagnostic?.code === 'PREVIEW_LIMIT')
})

test('a preserved static start tag includes its attribute bytes exactly once', () => {
  const template = `<div data-each="row of rows"><i data-scroll="fade-up" title="${'x'.repeat(6000)}"></i></div>`
  const ast = compileSnippet(compiler, template, { preserve: key => key === 'data-scroll' })
  const values = { rows: Array(100).fill(1) }
  assert.equal(renderSnippet(compiler, ast, values), compiler.render(ast, values))
})

test('offline replay compares four compiler releases without changing the source link', async t => {
  const inputs = { template: '<script type="application/ld+json">{{ graph }}</script>', data: '{"graph":{}}', css: '' }
  const earlier = { compiler: alpha9.version, previewRuntime: alpha9.version }
  const hash = encodeShare(inputs, earlier)
  const { el, window, until, copied } = page(t, hash, 'file:///local/playground.html')
  // Alpha.9 parses this as an ordinary script. The playground still blocks scripts.
  await until(() => el('status').textContent.includes('PREVIEW_RESTRICTED'))
  assert.ok(el('requested').textContent.includes(alpha9.version))
  assert.equal(el('compiler').value, alpha9.version)
  assert.equal(el('runtime').value, alpha9.version)
  assert.doesNotMatch(el('frame').srcdoc, /<script/)
  // Alpha.10 through alpha.12 emit the same diagnostic but keep independent identities.
  for (const compiler of [alpha10.version, previousBuild.version, defaults.compiler]) {
    el('compiler').value = compiler
    el('compiler').dispatchEvent(new window.Event('change'))
    await until(() => el('status').textContent.includes('JSON_SCRIPT_INTERPOLATION'))
    assert.ok(el('running').textContent.includes('Running compiler ' + compiler))
    assert.ok(el('running').textContent.includes('Preview runtime ' + earlier.previewRuntime))
    assert.equal(window.location.hash, hash)
    el('share').click()
    assert.deepEqual(readShare(copied()), { inputs, requested: { ...earlier, compiler } })
  }
  el('report').click()
  const url = new URL(el('draft').href)
  assert.ok(url.searchParams.get('version').includes('Requested Kiem ' + alpha9.version))
  assert.ok(el('markdown').value.includes('JSON_SCRIPT_INTERPOLATION'))
  assert.deepEqual(readShare(new URL(url.searchParams.get('playground')).hash), {
    inputs, requested: { compiler: defaults.compiler, previewRuntime: earlier.previewRuntime },
  })
  el('close').click()
  el('runtime').value = defaults.previewRuntime
  el('runtime').dispatchEvent(new window.Event('change'))
  await until(() => el('status').textContent.includes('JSON_SCRIPT_INTERPOLATION'))
  el('share').click()
  assert.deepEqual(readShare(copied()), { inputs, requested: defaults })
  assert.equal(window.location.hash, hash)
  const replay = page(t, copied())
  await replay.until(() => replay.el('status').textContent.includes('JSON_SCRIPT_INTERPOLATION'))
})

test('state expansion follows the actual pinned compiler even when the preview runtime differs', async t => {
  const state = JSON.stringify({ label: '%'.repeat(2000) })
  const inputs = {
    template: '<div data-each="row of rows" data-bind-data-state="state"></div>',
    data: JSON.stringify({ rows: Array(100).fill(1), state }), css: '',
  }
  for (const { version } of [alpha9, alpha10, previousBuild]) {
    const hash = encodeShare(inputs, { compiler: version, previewRuntime: defaults.previewRuntime })
    const { el, window, until, change } = page(t, hash, 'file:///local/playground.html')
    await until(() => el('frame').srcdoc.includes('%'.repeat(2000)))
    assert.equal(el('compiler').value, version)
    assert.equal(el('runtime').value, defaults.previewRuntime)
    el('compiler').value = defaults.compiler
    el('compiler').dispatchEvent(new window.Event('change'))
    await until(() => el('status').textContent.includes('PREVIEW_LIMIT'))
    el('tab-data').click()
    change(JSON.stringify({ rows: [1], state }))
    await until(() => el('frame').srcdoc.includes('\\u0025'.repeat(2000)))
  }
})

test('a pinned alpha.11 state error stays reproducible after the alpha.12 fix', async t => {
  const inputs = {
    template: '<div data-bind-data-state="initial"><output data-value="count"></output></div>',
    data: '{"initial":{"count":7}}', css: '',
  }
  const requested = { compiler: previousBuild.version, previewRuntime: previousBuild.version }
  const hash = encodeShare(inputs, requested)
  const { el, window, until, copied } = page(t, hash, 'file:///local/playground.html')
  await until(() => el('status').textContent.includes('INVALID_STATE'))
  el('share').click()
  assert.equal(copied(), hash)
  el('compiler').value = defaults.compiler
  el('compiler').dispatchEvent(new window.Event('change'))
  await until(() => el('frame').srcdoc.includes('>7</output>'))
  assert.equal(el('runtime').value, requested.previewRuntime)
  assert.equal(window.location.hash, hash)
  el('share').click()
  assert.deepEqual(readShare(copied()), { inputs, requested: { ...requested, compiler: defaults.compiler } })
})

test('the older pinned compiler and runtime survive copying a working offline example', async t => {
  const requested = { compiler: '0.0.1-alpha.10', previewRuntime: '0.0.1-alpha.10' }
  const inputs = { template: '<h1>{{ title }}</h1>', data: '{"title":"Pinned"}', css: '' }
  const hash = encodeShare(inputs, requested)
  const { el, until, copied } = page(t, hash, 'file:///local/playground.html')
  await until(() => el('frame').srcdoc.includes('<h1>Pinned</h1>'))
  assert.equal(el('compiler').value, requested.compiler)
  assert.equal(el('runtime').value, requested.previewRuntime)
  el('share').click()
  assert.equal(copied(), hash)
})

test('an unavailable compiler or runtime requires an explicit retry and leaves the original link intact', async t => {
  const inputs = { template: '<p>Hello 🌱</p>', data: '{}', css: 'p { color: green }' }
  for (const field of ['compiler', 'previewRuntime']) {
    const requested = { ...defaults, [field]: '0.0.1-alpha.1' }
    const hash = encodeShare(inputs, requested)
    const { el, until, window, copied } = page(t, hash)
    assert.match(el('status').textContent, /BUILD_UNAVAILABLE/)
    assert.equal(el('builds').hidden, true)
    assert.equal(el('retry').hidden, false)
    assert.ok(el('requested').textContent.includes(requested[field]))
    assert.doesNotMatch(el('frame').srcdoc, /Hello 🌱/)
    el('report').click()
    assert.match(el('markdown').value, /No build running.*Requested/)
    assert.ok(el('markdown').value.includes(hash))
    el('close').click()
    el('retry').click()
    await until(() => el('frame').srcdoc.includes('Hello 🌱'))
    assert.equal(el('retry').hidden, true)
    assert.ok(el('requested').textContent.includes(requested[field]))
    assert.ok(el('running').textContent.includes(defaults.compiler))
    assert.equal(window.location.hash, hash)
    el('share').click()
    assert.deepEqual(readShare(new URL(copied()).hash), { inputs, requested: defaults })
    assert.equal(window.location.hash, hash)
  }
})

test('older links show unknown original versions and gain an identity only when copied', async t => {
  const inputs = { template: '<p>Older</p>', data: '{}', css: '' }
  const old = '#code=1.' + Buffer.from(JSON.stringify(inputs)).toString('base64url')
  const { el, until, window, copied } = page(t, old)
  await until(() => el('frame').srcdoc.includes('Older'))
  assert.match(el('requested').textContent, /unknown/)
  el('share').click()
  assert.deepEqual(readShare(new URL(copied()).hash), { inputs, requested: defaults })
  assert.equal(window.location.hash, old)
})

for (const report of reports) {
  test('Build with AI reopens the original and proposed ' + report.id + ' examples offline', async t => {
    const { original, proposed } = evidence(report.id)
    for (const url of [original, proposed]) {
      const initial = url === original
      const inputs = initial ? report.inputs : candidate(report)
      const { hash } = new URL(url)
      assert.deepEqual(readShare(hash), {
        inputs, requested: { compiler: release.version, previewRuntime: release.version },
      })
      const { el, until, window } = page(t, hash, 'file:///local/playground.html')
      for (const key of ['template', 'data', 'css']) {
        el('tab-' + key).click()
        assert.equal(el('input').value, inputs[key])
      }
      assert.equal(el('motion').checked, !!inputs.motion)
      el('tab-diagnostics').click()
      await until(() => el('result').textContent)
      const { diagnostics } = JSON.parse(el('result').textContent)
      const expected = initial && report.diagnostic
      if (expected) {
        for (const [field, value] of Object.entries(expected)) assert.equal(diagnostics[0][field], value)
      } else {
        assert.deepEqual(diagnostics, [])
      }
      if (initial) {
        el('report').click()
        el('steps').value = report.steps
        el('steps').dispatchEvent(new window.Event('input'))
        const draft = new URL(el('draft').href)
        assert.equal(draft.searchParams.get('playground'), original)
        assert.equal(draft.searchParams.get('reproduce'), report.steps)
        if (expected) assert.ok(draft.searchParams.get('actual').includes(expected.code))
        else assert.equal(draft.searchParams.has('actual'), false)
        el('close').click()
      }
      assert.equal(window.location.hash, hash)
      if (report.diagnostic) {
        if (!initial) assert.equal(JSDOM.fragment(el('frame').srcdoc).querySelector('h1').textContent, report.expected)
        continue
      }
      // Only run our checked-in counter fixture after verifying every input.
      // Passing validate_template alone cannot establish the interaction result.
      const preview = new JSDOM(el('frame').srcdoc, { runScripts: 'dangerously' })
      t.after(() => preview.window.close())
      await new Promise(resolve => preview.window.addEventListener('load', resolve, { once: true }))
      const doc = preview.window.document
      const count = doc.querySelector('output')
      assert.equal(count.textContent, '0')
      assert.equal(doc.querySelector('button').textContent, 'Add one')
      doc.querySelector('button').click()
      assert.equal(count.textContent, initial ? report.actual : report.expected)
    }
  })
}
