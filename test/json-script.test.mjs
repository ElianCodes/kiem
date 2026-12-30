import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { compile, render } from '../lib/template.js'
import { hover, bindingReference, completions } from '../lib/editor-features.js'

const graph = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: '🌱 "A&B" </sCrIpT><img src=x><script>alert(1)</script><!-- %MODE%',
  author: { name: 'Élodie' },
  values: [true, false, 1, null, '\u2028\u2029', '&amp;', '{{ literal }}'],
}
const block = '<script type="application/ld+json" data-json="graph"></script>'

function project(t, request = false) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-json-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, value) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), value)
  }
  write('src/layouts/Article.kiem', `<!doctype html><html lang="en"><head><title>Articles</title>
    <slot name="head"><Metadata data-bind-value="props.graph" /></slot>
    </head><body><main><slot /></main></body></html>`)
  write('src/components/Metadata.kiem', block.replace('"graph"', '"props.value"'))
  write('src/pages/default.kiem', '<Article data-bind-graph="graph"><h1>Default</h1></Article>')
  write('src/pages/custom.kiem', `<Article><template slot="head">${block}</template><h1>Custom</h1></Article>`)
  if (request) write('kiem.config.json', '{"node":true,"cloudflare":true}')
  for (const name of ['custom', 'default']) {
    write(`src/pages/${name}.page.ts`, (request ? "export const render = 'request'\n" : '') +
      'export const load = () => ({ graph: ' + JSON.stringify(graph) + ' })')
  }
  return root
}

function verify(html, dev = false) {
  const { window } = new JSDOM(html)
  try {
    const { document } = window
    assert.deepEqual([...document.body.children].map(node => node.tagName), ['MAIN'])
    assert.equal(document.querySelectorAll('img, [data-json]').length, 0)
    if (!dev) assert.equal(document.scripts.length, 1)
    const blocks = document.head.querySelectorAll('script[type="application/ld+json"]')
    assert.equal(blocks.length, 1)
    assert.deepEqual(JSON.parse(blocks[0].textContent), graph)
    return Buffer.byteLength(blocks[0].textContent)
  } finally { window.close() }
}

test('layout fallback and named head slot round-trip loader data and pass a static zero-byte budget', async t => {
  const root = project(t)
  const reports = await buildSite(root)
  assert.equal(reports.length, 2)
  for (const route of reports) {
    const html = readFileSync(join(root, 'dist/client', route.path, 'index.html'), 'utf8')
    const bytes = verify(html)
    assert.equal(route.jsBytes, 0)
    assert.deepEqual(route.scripts, [])
    assert.deepEqual(route.dataBlocks, [{ type: 'application/ld+json', bytes }])
  }
  const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
  const { status, stderr, stdout } = spawnSync(process.execPath, [bin, 'check', '--static', '--max-js', '0', '--json'],
    { cwd: root, encoding: 'utf8', timeout: 30000 })
  assert.equal(status, 0, stderr + stdout)
  assert.deepEqual(JSON.parse(stdout).routes.map(r => r.jsBytes), [0, 0])
  assert.doesNotMatch(stdout, /Élodie|literal|alert\(1\)/)
})

test('Node and Workers request renderers preserve inert JSON', async t => {
  const root = project(t, true)
  const reports = await buildSite(root)
  assert.ok(reports.every(route => route.unmeasuredScripts))
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  for (const path of ['/default', '/custom']) {
    for (const get of [handler, request => worker.fetch(request, {})]) {
      const response = await get(new Request('https://example.test' + path))
      assert.equal(response.status, 200)
      verify(await response.text())
    }
  }
})

test('dev preserves literal environment placeholders in JSON', { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
  const dev = await createDevServer(project(t), 0)
  try {
    await dev.listen()
    for (const path of ['/default', '/custom']) {
      const response = await fetch('http://127.0.0.1:' + dev.httpServer.address().port + path)
      assert.equal(response.status, 200)
      verify(await response.text(), true)
    }
  } finally { await dev.close() }
})

test('invalid targets, interpolation and unsupported payloads report the source expression', () => {
  const file = 'article.kiem'
  for (const attr of ['src="/foo.js"', 'data-bind-src="url"', 'data-bind-type="type"', 'onclick="run()"']) {
    assert.throws(() => compile(block.replace('<script', '<script ' + attr), file),
      error => error.diagnostic.code === 'INVALID_JSON_SCRIPT')
  }
  for (const type of ['module', 'text/javascript', '{{ type }}']) {
    assert.throws(() => compile(block.replace('application/ld+json', type), file), /literal application\/json/)
  }
  assert.throws(() => compile(block.replace('></script>', '>{}</script>'), file), /empty body/)
  assert.throws(() => compile('<script type="application/ld+json">{{ jsonld }}</script>', file),
    error => error.diagnostic.code === 'JSON_SCRIPT_INTERPOLATION' && error.diagnostic.hint.includes('data-json'))
  assert.throws(() => compile(block.replace('data-json', 'data-text'), file),
    error => error.diagnostic.code === 'INVALID_TEXT_TARGET' && error.diagnostic.hint.includes('data-json'))
  const template = compile('\n' + block, file)
  let calls = 0
  const loop = {}
  loop.self = loop
  for (const value of [
    'serialized', undefined, 77, null, new Date(), new Map(), new Set(), loop,
    [undefined], [1n], [Infinity], [NaN], Array(2), [Symbol()], { nested: () => true },
    { toJSON() { calls++; return {} } }, { get foo() { calls++; return 'secret' } },
  ]) assert.throws(() => render(template, { graph: value }), error =>
    error.diagnostic?.code === 'INVALID_JSON_VALUE' && error.diagnostic.file === file &&
    error.diagnostic.line === 2 && error.diagnostic.column === block.indexOf('graph') + 1)
  assert.equal(calls, 0)
  const literal = '<script type="application/json">{"text":"{{ literal }}"}</script>'
  assert.equal(render(compile(literal, file), {}), literal)
  const ordinary = '<main data-json="widget"></main>'
  assert.equal(render(compile(ordinary, file), {}), ordinary)
  const array = compile('<script type="application/json" data-json="items" />', file)
  const item = { a: 1 }
  assert.equal(render(array, { items: [item, item] }), '<script type="application/json">[{"a":1},{"a":1}]</script>')
})

test('editor offers JSON data only on inert inline scripts and resolves the loader path', () => {
  const labels = source => completions(source, source.indexOf('data-') + 5, new Map()).map(item => item.label)
  assert.ok(labels('<script type="application/ld+json" data->').includes('data-json'))
  assert.ok(!labels('<script type="module" data->').includes('data-json'))
  assert.ok(!labels('<script type="application/json" src="/a" data->').includes('data-json'))
  assert.match(hover(block, block.indexOf('data-json') + 2, new Map()), /plain object/)
  assert.deepEqual(bindingReference(block, block.indexOf('graph') + 2).path, ['graph'])
})
