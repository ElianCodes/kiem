import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { JSDOM } from 'jsdom'
import { examples } from '../browser/examples.js'
import { decodeShare, encodeShare } from '../browser/share.js'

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
  const html = read('playground.html')
  assert.doesNotMatch(html, /<script src=|<link rel="stylesheet"/)
})

// Run the actual inline compiler in a worker thread. Only the browser messaging
// boundary and clipboard need a small adapter for this DOM harness.
function page(t, hash = '', base = 'https://play.kiem.build/') {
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
})
