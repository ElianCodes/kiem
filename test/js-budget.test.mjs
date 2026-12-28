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
  const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [bin, 'check', '/', '--max-js', '0', '--json'], {
    cwd: root, encoding: 'utf8', timeout: 20000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.equal(JSON.parse(result.stdout).routes[0].jsBytes, 0)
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
