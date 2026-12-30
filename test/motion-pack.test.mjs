import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { presets } from '../lib/motion-presets.js'
import { motionCSS } from '../lib/motion.js'

const host = fileURLToPath(new URL('./fixtures/motion-pack.mjs', import.meta.url))
const run = (...args) => JSON.parse(execFileSync(process.execPath, [host, ...args], { encoding: 'utf8' }))

test('an isolated preset pack shares one stylesheet across the CLI, editor, worker and both render modes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-pack-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file, value) => writeFileSync(join(root, file), value)
  const read = file => readFileSync(join(root, 'dist/client', file), 'utf8')
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  const card = '<p data-scroll="drift">Read this</p>'
  write('src/pages/index.kiem', card.repeat(2))
  write('src/pages/live.kiem', '<p data-if="show" data-scroll="drift">Read this</p>')
  write('src/pages/live.page.ts', `export const render = 'request'
    export const load = ({ request }) => ({ show: request.url.endsWith('?show') })`)
  write('kiem.config.json', '{"node":true,"experimental":{"motion":true}}')

  write('src/pages/built-in.kiem', '<p data-scroll="fade-up">Read this</p>')
  const { routes } = run('build', '--root', root, '--json')
  const home = routes.find(page => page.path === '/')
  const live = routes.find(page => page.path === '/live')
  const { source } = home.motion
  const css = read(source)
  assert.ok(routes.every(page => page.jsBytes === 0))
  const standard = routes.find(page => page.path === '/built-in')
  assert.equal(read(standard.motion.source), motionCSS(standard.motion.uses))
  assert.equal(home.motion.presets.included, 1)
  assert.equal(home.motion.presets.available, Object.keys(presets).length + 1)
  assert.equal(live.motion.source, source)
  assert.equal(css.match(/@keyframes/g).length, 1)
  assert.match(css, /@media screen and \(prefers-reduced-motion: no-preference\)/)
  assert.match(css, /@supports \(animation-timeline: view\(\)\)/)
  assert.match(css, /:not\(:focus-within, :target, :has\(:target\)\)/)
  assert.doesNotMatch(css, /opacity:|display:|visibility:/)
  assert.ok(read('index.html').includes(card.repeat(2)))
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const get = async query => (await handler(new Request('https://example.test/live' + query))).text()
  assert.ok((await get('?show')).includes(source))
  assert.ok(!(await get('')).includes(source))

  const why = run('why', '/', '--motion', '--source', '--json', '--root', root)
  const { suggestions, tip, description, preview, disabled, missing } = run('tools')
  assert.equal(why.routes[0].motion.css, css)
  assert.ok(why.reasons['/'].some(line => line.includes(description)))
  assert.ok(suggestions.includes('drift'))
  assert.ok(tip.includes(description))
  assert.deepEqual(preview.diagnostics, [])
  assert.equal(preview.motion.css, css)
  assert.equal(preview.motion.presets.available, home.motion.presets.available)
  assert.deepEqual(disabled.diagnostics, [])
  assert.equal(disabled.html, card)
  assert.equal(disabled.motion, undefined)
  assert.equal(missing.diagnostics[0].code, 'BUILD_UNAVAILABLE')
  assert.equal(missing.html, undefined)

  // Kiem's ordinary host keeps its original catalog.
  await assert.rejects(buildSite(root), e => e.diagnostic?.code === 'INVALID_MOTION')
  write('kiem.config.json', '{"node":true}')
  await buildSite(root)
  assert.ok(read('index.html').includes(card.repeat(2)))
  assert.ok(!existsSync(join(root, 'dist/client', source)))
})
