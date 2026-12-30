import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { analyzeProject, buildSite, clientBundles } from '../lib/build.js'
import { readConfig } from '../lib/scaffold.js'
import { SeoAudit } from '../lib/seo.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-parallel-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, value) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, value)
  }
  const config = (renderConcurrency, extra) => write('kiem.config.json', JSON.stringify({ renderConcurrency, ...extra }))
  const dist = join(root, 'dist')
  function output() {
    return Object.fromEntries(readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile()).map(f => {
        const path = join(f.parentPath, f.name)
        return [relative(dist, path), readFileSync(path)]
      }))
  }
  return { root, write, config, output }
}

test('renderConcurrency is a bounded integer, checked before project code runs', t => {
  const { root, config } = project(t)
  for (const limit of [undefined, 1, 4, 16]) {
    config(limit)
    assert.equal(readConfig(root).renderConcurrency, limit)
  }
  for (const limit of [0, -1, 1.5, 17, 1e9, '4', null, false, {}, []]) {
    config(limit)
    assert.throws(() => readConfig(root), e => e.diagnostic.code === 'INVALID_CONFIG' &&
      e.diagnostic.phase === 'config' && e.diagnostic.file === 'kiem.config.json' && /renderConcurrency/.test(e.message))
  }
})

test('one promise per build and feature set, including while the bundle is pending', async () => {
  const { promise, resolve } = Promise.withResolvers()
  let calls = 0
  const bundle = () => { calls++; return promise.then(() => 'done') }
  const first = clientBundles(bundle)
  const pending = first(new Set(['toggle', 'show']))
  assert.equal(first(new Set(['show', 'toggle'])), pending)
  assert.notEqual(first(new Set(['toggle'])), pending)
  assert.notEqual(clientBundles(bundle)(new Set(['toggle', 'show'])), pending)
  resolve()
  await pending
  assert.equal(first(new Set(['show', 'toggle'])), pending)
  assert.equal(calls, 3)
})

const logger = root => `
  import { appendFileSync, readFileSync } from 'node:fs'
  const parallel = JSON.parse(readFileSync(${JSON.stringify(join(root, 'kiem.config.json'))}, 'utf8')).renderConcurrency > 1
  const log = line => appendFileSync(${JSON.stringify(join(root, 'events'))}, line + '\\n')
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
`
const events = root => readFileSync(join(root, 'events'), 'utf8').trim().split('\n')

test('a single bound spans templates and paths, with serial default and a partial last batch', async t => {
  const { root, write, config, output } = project(t)
  for (const name of ['a', 'b', 'c']) {
    write(`src/pages/${name}/[id].kiem`, '<p>{{ path }}</p>')
    write(`src/pages/${name}/[id].page.ts`, logger(root) + `
      export const paths = () => [{ id: 'one' }, { id: 'two' }]
      export async function load({path}) {
        log('+' + path)
        await delay(4)
        log('-' + path)
        return { path }
      }
    `)
  }
  let expected
  for (const limit of [undefined, 1, 4, 16]) {
    config(limit)
    write('events', '')
    const reports = await buildSite(root)
    let active = 0, peak = 0
    const started = []
    for (const line of events(root)) {
      if (line.startsWith('+')) { active++; started.push(line.slice(1)) }
      else active--
      peak = Math.max(peak, active)
    }
    assert.equal(active, 0)
    assert.equal(peak, Math.min(6, limit ?? 1))
    assert.deepEqual(started, reports.map(r => r.path + '/'))
    const actual = { reports, files: output() }
    expected ??= actual
    assert.deepEqual(actual, expected)
  }
})

test('out-of-order completion preserves assets, reports, request boundaries and diagnostics', async t => {
  const { root, write, config, output } = project(t)
  write('src/pages/a/[id].kiem', `<!doctype html><html><head><title>Shared</title></head>
    <body><a href="/z/">Last</a><p data-reveal="fade-up">{{ id }}</p>
    <form data-state='{"n":0}'><button data-on-click="n++">Add</button>
    <output data-if="show" data-value="n">0</output></form></body></html>`)
  write('src/pages/a/[id].page.ts', logger(root) + `
    export const paths = () => ['slow', 'fast', 'third'].map(id => ({ id }))
    export async function load({params: {id}}) {
      if (parallel && id === 'slow') await delay(4)
      log(id)
      return { id, show: id !== 'third' }
    }
  `)
  write('src/pages/m.kiem', '<p>Request</p>')
  write('src/pages/m.page.ts', "export const render = 'request'; export function load() { throw Error('unexpected') }")
  write('src/pages/z.kiem', '<p>Last</p>')
  write('src/pages/api/status.ts', "export function GET() { return new Response('ok') }")
  const run = async limit => {
    config(limit, { node: true, site: 'https://example.test', experimental: { motion: true } })
    write('events', '')
    const reports = await buildSite(root)
    assert.equal(events(root)[0], limit === 1 ? 'slow' : 'fast')
    const warnings = new Map()
    const seo = new SeoAudit()
    const analysis = await analyzeProject(root, { seo, warnings, links: true, inspect: true })
    const audit = seo.report(analysis.reports)
    assert.ok(audit.warnings.some(w => w.code === 'SEO_DUPLICATE_TITLE'))
    assert.deepEqual([...warnings.keys()], ['/a/slow', '/a/fast', '/a/third'])
    assert.equal(reports.filter(r => r.mode === 'request').length, 2)
    assert.equal(new Set(reports.flatMap(r => r.scripts.map(s => s.source))).size, 2)
    return { reports, analysis, audit, warnings: [...warnings], files: output() }
  }
  const serial = await run(1)
  assert.deepEqual(await run(4), serial)
})

test('first failing path wins even if a later one throws sooner, all started work drains and dist is preserved', async t => {
  const { root, write, config, output } = project(t)
  write('src/pages/index.kiem', '<p>Good</p>')
  await buildSite(root)
  const prior = output()
  rmSync(join(root, 'src/pages/index.kiem'))
  write('src/pages/a/[id].kiem', '<p>Page</p>')
  write('src/pages/a/[id].page.ts', logger(root) + `
    export const paths = () => ['first', 'second', 'finish', 'never'].map(id => ({ id }))
    let resume
    const second = new Promise(resolve => { resume = resolve })
    export async function load({ params: { id } }) {
      log('start ' + id)
      if (parallel && id === 'first') await second
      if (id === 'second') { await Promise.resolve(); resume() }
      if (id === 'finish') await delay(10)
      log('end ' + id)
      if (id === 'first' || id === 'second') throw Error('failure ' + id)
      return {}
    }
  `)
  let priorError
  for (const limit of [1, 3]) {
    config(limit)
    write('events', '')
    await assert.rejects(buildSite(root), e => {
      assert.equal(e.diagnostic.code, 'LOADER_FAILED')
      assert.equal(e.diagnostic.route, '/a/first')
      priorError ??= e.diagnostic
      assert.deepEqual(e.diagnostic, priorError)
      return true
    })
    assert.deepEqual(events(root), limit === 1 ? ['start first', 'end first'] :
      ['start first', 'start second', 'start finish', 'end second', 'end first', 'end finish'])
    assert.deepEqual(output(), prior)
  }
})

test('a single loader failure has the same CLI location in a later batch', t => {
  const { root, write, config } = project(t)
  write('src/pages/[id].kiem', '<p>Page</p>')
  write('src/pages/[id].page.ts', `
    export const paths = () => Array.from({length: 30}, (_, i) => ({ id: String(i) }))
    export async function load({ params }) {
      if (params.id === '19') throw Error('missing record')
      return {}
    }
  `)
  const cli = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
  const check = limit => {
    config(limit)
    const result = spawnSync(process.execPath, [cli, 'check', '--json'], { cwd: root, encoding: 'utf8', timeout: 60000 })
    assert.ifError(result.error)
    assert.equal(result.status, 1, result.stdout + result.stderr)
    const { diagnostics } = JSON.parse(result.stdout)
    assert.equal(diagnostics.length, 1)
    assert.equal(diagnostics[0].code, 'LOADER_FAILED')
    assert.equal(diagnostics[0].route, '/19')
    assert.equal(diagnostics[0].file, 'src/pages/[id].page.ts')
    assert.equal(diagnostics[0].line, 4)
    return diagnostics
  }
  assert.deepEqual(check(4), check(1))
})
