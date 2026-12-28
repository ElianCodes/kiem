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
function open(t, root, report, html = readFileSync(join(root, 'dist/client', report.path, 'index.html'), 'utf8')) {
  const { window } = new JSDOM(html, { runScripts: 'outside-only' })
  t.after(() => window.close())
  const doc = window.document
  assert.equal(doc.scripts.length, 1)
  const src = doc.scripts[0].getAttribute('src')
  const bundle = readFileSync(join(root, 'dist/client', src))
  assert.equal(report.jsBytes, bundle.byteLength)
  assert.deepEqual(report.scripts, [{ source: src, bytes: bundle.byteLength }])
  const js = bundle.toString()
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
  assert.doesNotMatch(form.js, /data-show|data-on-click|toggleAttribute/)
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
