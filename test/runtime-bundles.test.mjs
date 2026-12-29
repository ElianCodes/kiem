import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { add } from '../lib/scaffold.js'

function project(t, sources) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-bundles-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [file, source] of Object.entries(sources)) {
    const path = join(root, 'src', file)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, source)
  }
  return root
}

// Execute exactly the bytes referenced by the page, including its automatic mount.
function open(t, root, report, html = readFileSync(join(root, 'dist/client', report.path, 'index.html'), 'utf8'), beforeMount) {
  const { window } = new JSDOM(html, { runScripts: 'outside-only' })
  t.after(() => window.close())
  const doc = window.document
  assert.equal(doc.scripts.length, 1)
  const src = doc.scripts[0].getAttribute('src')
  const bundle = readFileSync(join(root, 'dist/client', src))
  assert.equal(report.jsBytes, bundle.byteLength)
  assert.deepEqual(report.scripts, [{ source: src, bytes: bundle.byteLength }])
  const js = bundle.toString()
  beforeMount?.(doc)
  window.eval(js)
  doc.dispatchEvent(new window.Event('DOMContentLoaded'))
  return { doc, src, js }
}

const counter = key => `<div data-state='{"${key}":0}'>
  <output data-value="${key}">0</output><button data-on-click="${key}++">Add</button>
</div>`
const water = `<main data-state='{"drops":0}'>
  <output data-value="drops">0</output><h2 data-show="drops < 0">Negative</h2>
  <button data-on-click="drops++">Add</button><button data-on-click="drops--">Remove</button>
  <button data-on-click="drops = 0">Reset</button>
</main>`

test('static paths share bundles by rendered features, excluding inactive components', async t => {
  const root = project(t, {
    'components/Counter.kiem': counter('n'),
    'components/Water.kiem': water,
    'components/Name.kiem': `<form data-state='{"name":"Ada"}'>
      <input data-model="name"><output data-value="name"></output>
    </form>`,
    'pages/[view].kiem': `<Counter data-if="count" /><Water data-if="water" /><Name data-if="form" />`,
    'pages/[view].page.ts': `
      export const paths = () => ['count', 'water', 'form', 'plain'].map(view => ({view}))
      export const load = ({params: {view}}) => ({count: view === 'count', water: view === 'water', form: view === 'form'})
    `,
    'pages/other.kiem': counter('score'),
  })
  const routes = await buildSite(root)
  const route = path => routes.find(r => r.path === path)
  assert.equal(route('/plain').jsBytes, 0)
  assert.deepEqual(route('/plain').scripts, [])
  const simple = open(t, root, route('/count'))
  const drops = open(t, root, route('/water'))
  const form = open(t, root, route('/form'))
  const other = open(t, root, route('/other'))
  assert.equal(other.src, simple.src)
  assert.equal(new Set([simple.src, drops.src, form.src]).size, 3)
  assert.equal(readdirSync(join(root, 'dist/client/_kiem')).length, 3)
  assert.doesNotMatch(simple.js, /data-model|data-show|valueAsNumber|toggleAttribute/)
  assert.doesNotMatch(drops.js, /data-model|valueAsNumber/)
  assert.doesNotMatch(form.js, /data-show|data-on-click|toggleAttribute|defaultSelected|selectedIndex/)
  assert.ok(route('/count').jsBytes < route('/water').jsBytes)

  for (const { doc } of [simple, other]) {
    doc.querySelector('button').click()
    assert.equal(doc.querySelector('output').textContent, '1')
  }
  const [add, remove, reset] = drops.doc.querySelectorAll('button')
  for (const [button, n] of [[remove, -1], [add, 0], [add, 1], [reset, 0]]) {
    button.click()
    assert.equal(drops.doc.querySelector('output').textContent, String(n))
    assert.equal(drops.doc.querySelector('h2').hidden, n >= 0)
  }
  const input = form.doc.querySelector('input')
  assert.equal(input.value, 'Ada')
  input.value = 'Grace'
  input.dispatchEvent(new form.doc.defaultView.Event('input'))
  assert.equal(form.doc.querySelector('output').textContent, 'Grace')
  input.form.reset()
  await Promise.resolve()
  assert.equal(form.doc.querySelector('output').textContent, 'Ada')
})

test('the Node adapter selects the runtime belonging to each request route', async t => {
  const root = project(t, {
    'components/Water.kiem': water,
    'pages/water.kiem': '<Water />',
    'pages/count.kiem': counter('n'),
    'pages/water.page.ts': "export const render = 'request'",
    'pages/count.page.ts': "export const render = 'request'",
  })
  add(root, ['node'])
  const routes = await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  assert.notEqual(routes[0].scripts[0].source, routes[1].scripts[0].source)
  for (const route of routes) {
    const response = await handler(new Request('https://example.test' + route.path))
    const { doc, js } = open(t, root, route, await response.text())
    assert.doesNotMatch(js, /data-model|valueAsNumber/)
    if (route.path === '/count') assert.doesNotMatch(js, /data-show|toggleAttribute/)
    doc.querySelector('button').click()
    assert.equal(doc.querySelector('output').textContent, '1')
  }
})

test('inert state and initial visibility need no asset, even with directive examples in text', async t => {
  const root = project(t, {
    'pages/index.kiem': `<main data-state='{"n":1}'>
      <p data-show="n &lt; 0">Negative</p>
      <code>&lt;input data-model="n"&gt;</code>
      <!-- <button data-on-click="n++">Add</button> -->
    </main>`,
    'pages/empty.kiem': `<div data-state='{"flag":false}'></div>`,
  })
  const routes = await buildSite(root)
  for (const route of routes) {
    assert.equal(route.jsBytes, 0)
    assert.deepEqual(route.scripts, [])
  }
  assert.equal(JSDOM.fragment(readFileSync(join(root, 'dist/client/index.html'), 'utf8')).querySelector('p').hidden, true)
  assert.deepEqual(readdirSync(join(root, 'dist/client')).sort(), ['empty', 'index.html'])
})

test('literal toggles and text fields omit comparisons and numeric control code', async t => {
  const root = project(t, {
    'pages/index.kiem': `<div data-state='{"open":false,"label":"Hi"}'>
      <input data-model="label"><button data-on-click="open = !open">Show</button>
      <p data-show="open" data-value="label"></p>
    </div>`,
  })
  const [route] = await buildSite(root)
  const { doc, js } = open(t, root, route)
  assert.deepEqual(route.clientFeatures, ['modelText', 'show', 'toggle', 'value'])
  assert.doesNotMatch(js, /Cannot compare|Expected a number after|valueAsNumber|Invalid assignment to|queueMicrotask/)
  assert.equal(doc.querySelector('p').hidden, true)
  doc.querySelector('button').click()
  assert.equal(doc.querySelector('p').hidden, false)
  assert.equal(doc.querySelector('p').textContent, 'Hi')
})

test('both adapters keep dynamic bindings usable without running a request loader during build', async t => {
  const root = project(t, {
    'pages/live.kiem': `<section data-if="enabled" data-state='{"n":0}'>
      <input data-bind-type="kind" data-model="n">
      <button data-bind-data-on-click="action">Run</button>
      <p data-bind-data-show="condition" data-value="n"></p>
    </section>`,
    'pages/live.page.ts': `export const render = 'request'
      export function load({ request }) {
        const q = new URL(request.url).searchParams
        return { enabled: !q.has('off'), kind: 'number', action: q.has('reset') ? 'n = 0' : 'n--', condition: 'n < 0' }
      }`,
  })
  add(root, ['node', 'cloudflare'])
  const [route] = await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const { default: worker } = await import(pathToFileURL(join(root, 'dist/worker.mjs')).href)
  for (const get of [handler, request => worker.fetch(request, {})]) {
    const html = async query => (await get(new Request('https://example.test/live/' + query))).text()
    assert.doesNotMatch(await html('?off'), /<script/)
    for (const query of ['', '?reset']) {
      const { doc } = open(t, root, route, await html(query))
      const input = doc.querySelector('input')
      const msg = doc.querySelector('p')
      assert.equal(msg.hidden, true)
      input.value = '-2'
      input.dispatchEvent(new doc.defaultView.Event('input'))
      assert.equal(msg.hidden, false)
      doc.querySelector('button').click()
      assert.equal(msg.textContent, query ? '0' : '-3')
      assert.equal(msg.hidden, !!query)
    }
  }
})

test('only dropdowns need selection tracking in static and request bundles', async t => {
  const dropdown = `<form data-state='{"room":"Hall"}'>
    <select data-model="room"><option>Hall</option><option>Garden</option></select>
    <output data-value="room"></output>
  </form>`
  const root = project(t, {
    'pages/index.kiem': dropdown, 'pages/live.kiem': dropdown, 'pages/live.page.ts': "export const render = 'request'",
  })
  add(root, ['node'])
  const routes = await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  for (const route of routes) {
    assert.deepEqual(route.clientFeatures, ['modelReset', 'modelSelect', 'value'])
    const html = route.mode === 'request' ? await (await handler(new Request('https://example.test/live'))).text() : undefined
    const { doc } = open(t, root, route, html, doc => { doc.querySelector('select').selectedIndex = 1 })
    assert.equal(doc.querySelector('output').textContent, 'Garden')
    doc.querySelector('form').reset()
    await Promise.resolve()
    assert.equal(doc.querySelector('output').textContent, 'Hall')
  }
})

test('the production module adopts edits before its first render and resets to JSON defaults', async t => {
  const root = project(t, { 'pages/index.kiem': `<form data-state='{"name":"Sam","qty":2,"mail":true,"mode":"pickup","color":"red","note":"Hi","level":4}'>
    <output data-value="name"></output>
    <input data-model="name" value="Sam"><input data-model="name">
    <input type="number" value="2" data-model="qty">
    <input type="checkbox" checked data-model="mail">
    <input type="radio" name="mode" value="delivery" data-model="mode">
    <input type="radio" name="mode" value="pickup" data-model="mode" checked>
    <select data-model="color"><option>red</option><option>blue</option></select>
    <textarea data-model="note">Hi</textarea>
    <input type="range" min="1" max="9" value="4" data-model="level">
    <p data-show="mail"></p>${['qty','mail','mode','color','note','level'].map(key => `<output data-value="${key}"></output>`).join('')}
  </form>` })
  const [route] = await buildSite(root)
  function edit(doc) {
    const [name, , qty, mail, delivery, , color, note, level] = doc.querySelectorAll('[data-model]')
    name.value = 'Ada'
    qty.value = '5.0'
    mail.checked = false
    delivery.checked = true
    color.value = 'blue'
    note.value = ''
    level.value = '7'
  }
  async function snapshot(doc) {
    function read() {
      const [name, peer, qty, mail, delivery, pickup, color, note, level] = doc.querySelectorAll('[data-model]')
      return [
        [name.value, peer.value, qty.value, mail.checked, delivery.checked, pickup.checked,
          color.value, note.value, level.value, doc.querySelector('p').hidden],
        [...doc.querySelectorAll('output')].map(node => node.textContent),
      ]
    }
    const mounted = read()
    doc.querySelector('form').reset()
    await Promise.resolve()
    return [mounted, read()]
  }
  const expected = [
    [['Ada', 'Ada', '5.0', false, true, false, 'blue', '', '7', true], ['Ada', '5', 'false', 'delivery', 'blue', '', '7']],
    [['Sam', 'Sam', '2', true, false, true, 'red', 'Hi', '4', false], ['Sam', '2', 'true', 'pickup', 'red', 'Hi', '4']],
  ]
  const { doc } = open(t, root, route, undefined, edit)
  assert.deepEqual(await snapshot(doc), expected)

  // Run the same fixture in Chrome on the hosted Linux runner. A parser-blocking
  // edit runs before the deferred production module regardless of network speed.
  if (process.env.GITHUB_ACTIONS && process.platform === 'linux' && process.versions.node.startsWith('24.')
    && !globalThis.Bun && !globalThis.Deno) {
    const { serve } = await import('../lib/http.js')
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const client = join(root, 'dist/client')
    const file = join(client, 'index.html')
    const script = `<script>
      (${edit})(document)
      window.addEventListener('load', async () => {
        document.body.textContent = JSON.stringify(await (${snapshot})(document))
      })
    </script>`
    writeFileSync(file, readFileSync(file, 'utf8').replace('</body>', script + '</body>'))
    const server = await serve(client, async () => undefined, 0)
    try {
      const { stdout } = await promisify(execFile)('google-chrome', [
        '--headless', '--dump-dom', '--user-data-dir=' + join(root, 'profile'),
        'http://127.0.0.1:' + server.address().port + '/',
      ], { timeout: 20000 })
      assert.ok(stdout.includes(JSON.stringify(expected)), stdout)
      t.diagnostic('Chrome verified edits, dependent values and native reset')
    } finally {
      server.close()
    }
  }
})

test('the shipped module preserves a decimal while typing and still syncs peers and reset', async t => {
  const root = project(t, { 'pages/index.kiem': `<form data-state='{"price":4.5,"gift":false}'>
    <input type="number" step="0.01" name="price" value="4.5" data-model="price">
    <input type="number" step="0.01" data-model="price">
    <input type="checkbox" data-model="gift">
    <output data-value="price"></output>
  </form>` })
  const [route] = await buildSite(root)
  const { doc } = open(t, root, route, undefined, doc => { doc.querySelector('input').value = '2.0' })
  const [price, peer, gift] = doc.querySelectorAll('input')
  const values = () => [price.value, peer.value, doc.querySelector('output').textContent]
  gift.click()
  assert.deepEqual(values(), ['2.0', '2', '2'])
  const input = () => price.dispatchEvent(new doc.defaultView.Event('input'))
  price.value = '12.0'
  input()
  assert.deepEqual(values(), ['12.0', '12', '12'])
  price.value += '5'
  input()
  assert.deepEqual(values(), ['12.05', '12.05', '12.05'])
  assert.equal(new doc.defaultView.FormData(price.form).get('price'), '12.05')
  price.form.reset()
  await Promise.resolve()
  assert.deepEqual(values(), ['4.5', '4.5', '4.5'])
})

test('a model associated by form id keeps native reset even outside the form', async t => {
  const root = project(t, {
    'pages/index.kiem': `<form id="settings"></form><section data-state='{"on":true}'>
      <input type="checkbox" form="settings" data-model="on">
      <p data-show="on">On</p>
    </section>`,
  })
  const [route] = await buildSite(root)
  const { doc, js } = open(t, root, route)
  assert.deepEqual(route.clientFeatures, ['modelCheckbox', 'modelReset', 'show'])
  assert.doesNotMatch(js, /data-on-click|data-value|valueAsNumber/)
  const input = doc.querySelector('input')
  input.click()
  assert.equal(doc.querySelector('p').hidden, true)
  input.form.reset()
  await Promise.resolve()
  assert.equal(input.checked, true)
  assert.equal(doc.querySelector('p').hidden, false)
})

test('trusted Markdown fragments can supply a counter without activating fenced examples', async t => {
  const post = counter('visits') + '\n\n~~~kiem\n' + water + '\n~~~'
  const root = project(t, {
    'pages/index.kiem': '<article data-markdown="post" />',
    'pages/index.page.ts': `export const load = ({markdown}) => ({post: markdown(${JSON.stringify(post)})})`,
  })
  add(root, ['markdown'])
  const [route] = await buildSite(root)
  assert.deepEqual(route.clientFeatures, ['step', 'value'])
  assert.deepEqual(route.clientSources, ['src/pages/index.page.ts'])
  const { doc } = open(t, root, route)
  doc.querySelector('button').click()
  assert.equal(doc.querySelector('output').textContent, '1')
})
