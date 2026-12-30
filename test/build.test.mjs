import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
  cpSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { JSDOM } from 'jsdom'
import { analyze, buildSite } from '../lib/build.js'
import { add, create, make } from '../lib/scaffold.js'

const repo = fileURLToPath(new URL('../', import.meta.url))
function directory(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-production-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
function page(root, name, html) {
  const path = join(root, 'src/pages', name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, html)
}
const text = (path) => readFileSync(path, 'utf8')
const request = (url) => new Request('https://example.test' + url)

function assertDocsLinks(doc) {
  assert.deepEqual([...doc.querySelectorAll('nav a')].map((link) => link.href), [
    'https://kiem.build/guide/', 'https://kiem.build/docs/cli/',
  ])
}

test('create-kiem defaults to one static page with external docs and zero client JS', async (t) => {
  const parent = directory(t)
  const result = spawnSync(
    process.execPath,
    [join(repo, 'packages/create-kiem/index.mjs'), 'first-site', '--json'],
    { encoding: 'utf8', cwd: parent },
  )
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const root = join(parent, 'first-site')
  const reports = await buildSite(root)
  assert.deepEqual(reports.map((r) => r.path), ['/'])
  assert.equal(reports[0].jsBytes, 0)
  const doc = JSDOM.fragment(text(join(root, 'dist/client/index.html')))
  assert.equal(doc.querySelector('script, [data-state]'), null)
  assertDocsLinks(doc)
})

test('the demo adds one working counter and can enable Tailwind at creation', async (t) => {
  const parent = directory(t)
  create(parent, 'demo', false, { template: 'demo', features: ['tailwind'] })
  const root = join(parent, 'demo')
  const dir = join(root, 'dist/client')
  const reports = await buildSite(root)
  assert.deepEqual(reports.map((r) => r.path), ['/'])
  const [home] = reports
  assert.deepEqual(home.clientSources, ['src/components/Counter.kiem'])
  const ui = new JSDOM(text(join(dir, 'index.html')), { runScripts: 'outside-only' })
  t.after(() => ui.window.close())
  const doc = ui.window.document
  assertDocsLinks(doc)
  const tailwind = home.stylesheets.find(item => item.source.startsWith('/_kiem/tailwind-'))
  assert.match(tailwind.source, /^\/_kiem\/tailwind-[0-9a-f]{12}\.css$/)
  for (const href of ['/style.css', tailwind.source]) {
    assert.ok(doc.querySelector(`link[rel="stylesheet"][href="${href}"]`))
    assert.ok(text(join(dir, href)).length > 0)
  }
  const bundle = readFileSync(join(dir, doc.querySelector('script').src))
  assert.equal(home.jsBytes, bundle.byteLength)
  assert.ok(home.jsBytes > 0)
  ui.window.eval(bundle.toString())
  doc.dispatchEvent(new ui.window.Event('DOMContentLoaded'))
  doc.querySelector('[data-on-click="count++"]').click()
  assert.equal(doc.querySelector('output').textContent, '1')
  doc.querySelector('[data-on-click="count = 0"]').click()
  assert.equal(doc.querySelector('output').textContent, '0')
  assert.ok(!existsSync(join(root, 'dist/server')))
})

test('Node output is portable, keeps static data out of the server and renders request data safely', async (t) => {
  const root = directory(t)
  cpSync(join(repo, 'examples/node/src'), join(root, 'src'), { recursive: true })
  await assert.rejects(buildSite(root), /kiem add node/)
  add(root, ['node'])
  page(root, 'index.page.ts', "export const load = () => ({unused: 'PRIVATE_BUILD_FIXTURE'})")
  page(root, 'rsvp/[slug].kiem', '<p>{{ slug }}</p>')
  page(
    root,
    'rsvp/[slug].page.ts',
    `export const render = 'request'
    export function load({params}: {params:{slug:string}}) {return {slug:params.slug}}`,
  )
  await buildSite(root)
  const deploy = directory(t)
  cpSync(join(root, 'dist'), deploy, { recursive: true })
  const client = join(deploy, 'client')
  assert.deepEqual(readdirSync(client), ['index.html'])
  const entry = join(deploy, 'server/entry.mjs')
  assert.doesNotMatch(text(entry), /PRIVATE_BUILD_FIXTURE/)
  assert.doesNotMatch(text(join(client, 'index.html')), /PRIVATE_BUILD_FIXTURE|<script/)
  const { createApp, handler } = await import(pathToFileURL(entry).href)
  const app = createApp(client, handler)
  const a = await app(request('/hello?name=Eli%26an'))
  assert.match(a.headers.get('cache-control'), /no-store/)
  assert.match(await a.text(), /Hello, Eli&amp;an!/)
  const b = await app(request('/hello?name=%3Cimg%3E'))
  assert.match(await b.text(), /Hello, &lt;img&gt;!/)
  assert.match(await (await app(request('/rsvp/gent'))).text(), /<p>gent<\/p>/)
  assert.equal((await app(request('/server/entry.mjs'))).status, 404)
  assert.equal((await app(request('/src/pages/hello.page.ts'))).status, 404)
  assert.equal((await app(request('/'))).status, 200)
})

test('static paths, optional Markdown and safe replacement of previous output', async (t) => {
  const root = directory(t)
  make(root, 'page', 'blog/[slug]')
  page(root, 'about.md', '# About Kiem')
  await assert.rejects(buildSite(root), /kiem add markdown/)
  add(root, ['markdown', 'node'])
  const result = await buildSite(root)
  assert.deepEqual(result.map((r) => r.path).sort(), ['/about', '/blog/hello'])
  assert.deepEqual(readdirSync(join(root, 'dist/client')).sort(), ['about', 'blog'])
  assert.ok(!existsSync(join(root, 'dist/server.mjs')))
  const post = join(root, 'dist/client/blog/hello/index.html')
  const before = text(post)
  assert.match(before, /<h1>hello<\/h1>/)
  page(root, 'blog/[slug].page.ts', `export const paths = () => [{slug:'../x'}]`)
  await assert.rejects(buildSite(root), /invalid or missing/)
  assert.equal(text(post), before)
  page(
    root,
    'blog/[slug].page.ts',
    `export const paths = () => [{slug:'two'}]
    export const load=()=>({ title:'Next' })`,
  )
  await buildSite(root)
  assert.ok(!existsSync(post))
  assert.match(text(join(root, 'dist/client/blog/two/index.html')), /<h1>Next<\/h1>/)
})

test('unknown scripts fail closed and user-owned output stays intact', async (t) => {
  const root = directory(t)
  page(root, 'index.html', '<main>Static</main><script src="https://example.org/a.js"></script>')
  assert.equal((await analyze(root))[0].unmeasuredScripts, true)
  const output = join(root, 'dist')
  mkdirSync(output)
  writeFileSync(join(output, 'data.txt'), 'saved')
  await assert.rejects(buildSite(root), /unrelated dist/)
  assert.equal(text(join(output, 'data.txt')), 'saved')
})

test('only emits the runtime when a conditional component actually rendered', async (t) => {
  const root = directory(t)
  make(root, 'component', 'Box')
  writeFileSync(
    join(root, 'src/components/Box.kiem'),
    `<div data-state='{"n":1}'><span data-value="n">1</span></div>`,
  )
  page(root, 'index.kiem', '<Box data-if="visible" />')
  page(root, 'index.page.ts', 'export const load=()=>({ visible:false })')
  const [route] = await buildSite(root)
  assert.equal(route.jsBytes, 0)
  assert.ok(!existsSync(join(root, 'dist/client/_kiem')))

  // A second active component must not bring the hidden Box back into the trace.
  make(root, 'component', 'Active')
  writeFileSync(join(root, 'src/components/Active.kiem'), '<div data-state=\'{"n":1}\'><span data-value="n">1</span></div>')
  page(root, 'index.kiem', '<Box data-if="visible" /><Active /><Active />')
  const [mixed] = await analyze(root)
  assert.deepEqual(mixed.clientSources, ['src/components/Active.kiem'])
  assert.deepEqual(mixed.clientPaths, [['src/pages/index.kiem', 'src/components/Active.kiem']])
})

test('static and request HTML start with the correct data-show visibility before JavaScript runs', async t => {
  const root = directory(t)
  add(root, ['node'])
  const body = `<main data-state='{"drops":0}'>
  <h2 data-show="drops < 0">Negative</h2>
  <h2 hidden data-show="drops === 0">Empty</h2>
  <button data-on-click="drops--">Remove</button>
</main>`
  page(root, 'index.kiem', body)
  page(root, 'live.kiem', body)
  page(root, 'live.page.ts', "export const render = 'request'")
  page(root, 'plain.kiem', '<p>No state</p>')
  const routes = await buildSite(root)
  assert.equal(routes.find(r => r.path === '/plain').jsBytes, 0)
  const client = join(root, 'dist/client')
  const { createApp, handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const app = createApp(client, handler)
  for (const path of ['/', '/live/']) {
    const response = await app(request(path))
    assert.equal(response.status, 200)
    const ui = new JSDOM(await response.text(), { runScripts: 'outside-only' })
    t.after(() => ui.window.close())
    const doc = ui.window.document
    const visible = () => [...doc.querySelectorAll('h2')].filter(node => !node.hidden).map(node => node.textContent)
    assert.deepEqual(visible(), ['Empty'])
    const js = text(join(client, doc.querySelector('script').src))
    assert.doesNotMatch(js, /\beval\(|new Function\(/)
    ui.window.eval(js)
    doc.dispatchEvent(new ui.window.Event('DOMContentLoaded'))
    assert.deepEqual(visible(), ['Empty'])
    doc.querySelector('button').click()
    assert.deepEqual(visible(), ['Negative'])
  }
})
