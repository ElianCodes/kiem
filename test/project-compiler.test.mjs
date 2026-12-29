import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSite } from '../lib/build.js'
import { jsCompiler } from '../lib/compiler.js'
import { discover } from '../lib/project.js'
import { renderPage } from '../lib/route.js'
import { possibleFeatures } from '../lib/template.js'

const copy = value => JSON.parse(JSON.stringify(value))
const bridge = input => copy(jsCompiler(copy(input)))

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-compiler-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const dir of ['layouts', 'components', 'pages']) mkdirSync(join(root, 'src', dir), { recursive: true })
  const write = (file, source) => writeFileSync(join(root, 'src', file), source)
  writeFileSync(join(root, 'kiem.config.json'), '{"experimental":{"motion":true},"markdown":true,"node":true}')
  return { root, write }
}

test('discovery through a JSON backend preserves the built layout, component CSS and request features', async t => {
  const { root, write } = project(t)
  write('layouts/Shell.kiem', '<!doctype html><html><head><title>Test</title></head><body><slot /></body></html>')
  write('components/Card.kiem', '<article data-scroll="fade-up"><slot /></article>')
  write('components/Counter.kiem', `<button data-state='{"n":0}' data-on-click="n++">Add</button>`)
  write('pages/index.kiem', '<Shell><Card>First</Card><Card>Second</Card></Shell>')
  write('pages/live.kiem', '<Shell><Counter /></Shell>')
  write('pages/live.page.ts', "export const render = 'request'")
  write('pages/post.md', '# Notes')
  const seen = new Map()
  const routes = await discover(root, async () => ({ render: 'request' }), input => {
    seen.set(input.file, copy(input))
    return bridge(input)
  })
  assert.equal(seen.size, 6)
  assert.equal(seen.get('src/layouts/Shell.kiem').kind, 'layout')
  assert.equal(seen.get('src/components/Card.kiem').kind, 'component')
  assert.deepEqual(seen.get('src/pages/index.kiem').layouts, ['Shell'])
  assert.match(seen.get('src/pages/post.md').source, /<h1[^>]*>Notes/)
  const index = routes.find(page => page.pattern === '/')
  const motionTrace = index.motionPlan(index.mode)
  const html = await renderPage({ ...index, motionTrace }, index.mod, {}, '')
  const { css, report } = motionTrace.finish()
  const built = await buildSite(root)
  const page = built.find(route => route.path === '/')
  assert.deepEqual(Object.keys(index.components), page.components)
  assert.equal(report.uses[0].count, 2)
  assert.deepEqual(report, page.motion)
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  assert.equal(html, read('index.html'))
  assert.equal(css, read(report.source))
  const live = routes.find(page => page.pattern === '/live')
  const features = possibleFeatures([live.template, ...Object.values(live.components)])
  assert.ok(features.has('step'))
  assert.deepEqual([...features].sort(), built.find(route => route.path === '/live').clientFeatures)
})

test('project errors survive a JSON backend and stop discovery before any loader runs', async t => {
  const { root, write } = project(t)
  write('pages/index.kiem', '<Card />')
  write('pages/index.page.ts', 'export function load() {}')
  let loads = 0
  async function failure(backend) {
    try {
      await discover(root, async () => { loads++; return {} }, backend)
    } catch (error) {
      return copy(error.diagnostic)
    }
    assert.fail('Expected a project diagnostic')
  }
  write('components/Card.kiem', '<Card />')
  const cycle = await failure(bridge)
  assert.equal(cycle.code, 'COMPONENT_CYCLE')
  assert.deepEqual(cycle, await failure())
  write('components/Card.kiem', '<p>Fixed</p>')
  write('pages/bad.md', '<div title="one" title="two"></div>')
  const generated = await failure(bridge)
  assert.equal(generated.origin, 'generated')
  assert.equal(generated.file, 'src/pages/bad.md')
  assert.equal(generated.route, '/bad')
  assert.deepEqual(generated, await failure())
  assert.equal(loads, 0)
})
