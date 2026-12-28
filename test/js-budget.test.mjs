import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { analyze, buildSite } from '../lib/build.js'
import { formatWhy } from '../lib/why.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
function cli(root, status, ...args) {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8', timeout: 20000 })
  assert.ifError(result.error)
  assert.equal(result.status, status, result.stderr + result.stdout)
  return stripVTControlCharacters(result.stdout)
}

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-budget-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const write = (file, source) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  return { root, write }
}

test('inline JSON and JSON-LD survive the build and pass a zero-JS budget', async t => {
  const { root, write } = project(t)
  const graph = '<script type="application/ld+json">{"@type":"WebPage","name":"🌱"}</script>'
  const data = '<script type=" Application/JSON ; charset=utf-8">{"items":[1,2]}</script>'
  write('src/components/Metadata.kiem', graph)
  write('src/pages/index.kiem', `<Metadata /><h1>Home</h1>${data}`)
  const [route] = await buildSite(root)
  const html = readFileSync(join(root, 'dist/client/index.html'), 'utf8')
  assert.ok(html.includes(graph) && html.includes(data))
  assert.deepEqual(route.scripts, [])
  assert.equal(route.jsBytes, 0)
  assert.equal(route.unmeasuredScripts, false)
  assert.match(stripVTControlCharacters(formatWhy([route], { js: true })), /JavaScript\s+0 B/)
  const report = JSON.parse(cli(root, 0, 'check', '/', '--max-js', '0', '--json'))
  assert.equal(report.routes[0].jsBytes, 0)
  assert.deepEqual(report.routes[0].dataBlocks, [
    { type: 'application/ld+json', bytes: Buffer.byteLength('{"@type":"WebPage","name":"🌱"}') },
    { type: 'application/json', bytes: Buffer.byteLength('{"items":[1,2]}') },
  ])
  assert.doesNotMatch(JSON.stringify(report), /WebPage|🌱/)
  assert.match(cli(root, 0, 'why', '/', '--js'), /application\/ld\+json .*excluded from JS/)
})

test('inline sizes preserve the emitted CRLF bytes of scripts and data', async t => {
  const { root, write } = project(t)
  const data = '[\r\n"hi"\r\n]'
  const script = '\r\nconsole.log("🌱")\r\n'
  const source = `<script type="application/json">${data}</script><script>${script}</script>`
  write('src/pages/index.kiem', source)
  const [route] = await buildSite(root)
  assert.ok(readFileSync(join(root, 'dist/client/index.html'), 'utf8').includes(source))
  assert.equal(route.dataBlocks[0].bytes, Buffer.byteLength(data))
  assert.equal(route.jsBytes, Buffer.byteLength(script))
})

test('direct JS budgets do not follow module imports or count a shared file twice on a page', async t => {
  const { root, write } = project(t)
  const entry = 'import "./other.js"; '
  const other = '// ' + 'a'.repeat(5000)
  assert.equal(Buffer.byteLength(entry + other), 5024)
  write('public/a.js', entry)
  write('public/other.js', other)
  const tag = '<script type="module" src="/a.js"></script>'
  write('src/pages/index.kiem', tag + tag)
  write('src/pages/shared.kiem', tag)
  const expected = { scope: 'direct', unit: 'bytes', compression: 'none', followsImports: false, executesScripts: false }
  await buildSite(root)
  const manifest = JSON.parse(readFileSync(join(root, 'dist/kiem-manifest.json'), 'utf8'))
  assert.deepEqual(manifest.jsMeasurement, expected)
  assert.deepEqual(manifest.routes.map(r => r.jsBytes), [21, 21])
  assert.match(cli(root, 0, 'check', '/', '--max-js', '50'), /21 B direct JS[\s\S]*uncompressed bytes/i)
  assert.match(cli(root, 0, 'why', '/', '--js'), /Direct JavaScript\s+21 B[\s\S]*public\/a.js[\s\S]*Uncompressed/)
  assert.match(cli(root, 0, 'why', '--js'), /direct, uncompressed bytes/i)
  for (const [status, ...args] of [
    [0, 'check', '/', '--max-js', '50'], [1, 'check', '/', '--max-js', '20'],
    [0, 'why', '/', '--js'], [0, 'inspect', '/'], [0, 'routes'],
  ]) {
    const report = JSON.parse(cli(root, status, ...args, '--json'))
    assert.deepEqual(report.jsMeasurement, expected)
    if (status) assert.equal(report.diagnostics[0].code, 'JS_BUDGET')
    assert.equal(report.routes[0].jsBytes, 21)
    assert.deepEqual(report.routes[0].scripts, [{ source: '/a.js', bytes: 21 }])
    assert.equal(report.routes[0].unmeasuredScripts, false)
  }
})

test('scripts inserted at runtime stay outside direct bytes and external sources fail closed', t => {
  const { root, write } = project(t)
  const code = 'const s=document.createElement("script");s.src="/extra.js";document.head.append(s)'
  write('public/extra.js', 'console.log("extra")')
  write('src/pages/index.kiem', '<script>' + code + '</script>')
  const report = JSON.parse(cli(root, 0, 'check', '/', '--max-js', String(Buffer.byteLength(code)), '--json'))
  assert.equal(report.routes[0].jsBytes, Buffer.byteLength(code))
  assert.equal(report.jsMeasurement.executesScripts, false)
  write('src/pages/index.kiem', '<script src="https://example.invalid/widget.js"></script>')
  const failure = JSON.parse(cli(root, 1, 'check', '/', '--max-js', '1mb', '--json'))
  assert.equal(failure.diagnostics[0].code, 'UNMEASURED_JS')
  assert.equal(failure.routes[0].unmeasuredScripts, true)
  assert.deepEqual(failure.jsMeasurement, report.jsMeasurement)
  assert.match(cli(root, 0, 'why', '/', '--js'), /Cannot verify JS size/)
})

test('the emitted script type determines the budget and inline handlers still count', async t => {
  const { root, write } = project(t)
  write('src/pages/index.page.ts', 'export const load = () => ({ type: "module" })')
  write('src/pages/index.kiem', `
    <script type="application/json" onclick="run()">{}</script>
    <script type="application/ld+json" data-bind-type="type">go()</script>
    <script>start()</script>
    <script type="application/javascript">init()</script>
    <script src="/app.js"></script>`)
  write('public/app.js', 'load()')
  const [route] = await analyze(root)
  assert.deepEqual(route.scripts, [
    { source: 'onclick', bytes: 5 },
    { source: 'inline <script>', bytes: 4 },
    { source: 'inline <script>', bytes: 7 },
    { source: 'inline <script>', bytes: 6 },
    { source: '/app.js', bytes: 6 },
  ])
  assert.equal(route.jsBytes, 28)
})

test('external scripts and request-dependent script types keep budgets unverifiable', async t => {
  const { root, write } = project(t)
  write('kiem.config.json', '{"node":true}')
  write('src/pages/index.kiem', '<script type="application/json" src="https://example.test/data"></script>')
  write('src/pages/live.kiem', '<script type="application/json" data-bind-type="type">{}</script>')
  write('src/pages/live.page.ts', `
    export const render = 'request'
    export function load() { throw new Error('must not fake a request') }`)
  const reports = await analyze(root)
  assert.equal(reports.length, 2)
  for (const route of reports) assert.equal(route.unmeasuredScripts, true, route.path)
})
