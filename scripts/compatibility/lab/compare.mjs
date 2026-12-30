import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const archives = process.argv.slice(2).map(file => resolve(file))
assert.equal(archives.length, 2, 'Pass the baseline and candidate framework tarballs.')
const parent = fileURLToPath(new URL('../../../.kiem/web-lab/', import.meta.url))
mkdirSync(parent, { recursive: true })
const work = mkdtempSync(join(parent, 'run-'))
const root = join(work, 'site')
cpSync(new URL('./site/', import.meta.url), root, { recursive: true })
const read = file => readFileSync(join(root, file), 'utf8')
const exec = (command, args) => execFileSync(command, args, {
  cwd: root, encoding: 'utf8', timeout: 120000, env: { ...process.env, npm_config_offline: 'true' },
})
const cli = (...args) => JSON.parse(exec(process.execPath, ['node_modules/kiem/bin/kiem.mjs', ...args, '--json']))
const output = 'dist/client/'
const files = () => Object.fromEntries(readdirSync(join(root, output), { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => {
    const name = join(entry.parentPath, entry.name).slice(join(root, output).length).replaceAll('\\', '/')
    return [name, read(output + name)]
  }))

function verify(routes) {
  assert.deepEqual(routes.map(r => r.path).sort(), ['/', '/archive', '/contact'])
  for (const route of routes) {
    const { window } = new JSDOM(read(output + route.path + '/index.html'))
    const doc = window.document
    assert.ok(doc.title && doc.querySelector('meta[name=description]').content)
    const modules = [...doc.querySelectorAll('script[src]')].map(el => el.getAttribute('src'))
    const expected = route.path === '/archive' ? [] : route.path === '/' ? ['/preference.js'] : ['/preference.js', '/contact.js']
    assert.deepEqual(modules, expected)
    assert.equal(route.jsBytes, modules.reduce((bytes, path) => bytes + Buffer.byteLength(read(output + path)), 0))
    assert.equal(route.unmeasuredScripts, false)
    if (route.path === '/archive') {
      const block = doc.head.querySelector('script[type="application/json"]').textContent
      const entries = [{ title: 'Notes from the coast' }, { title: 'Sand & stone' }]
      assert.deepEqual(JSON.parse(block), entries)
      assert.deepEqual([...doc.querySelectorAll('li')].map(item => item.textContent), entries.map(item => item.title))
      assert.deepEqual(route.dataBlocks, [{ type: 'application/json', bytes: Buffer.byteLength(block) }])
    }
    window.close()
  }
  const assets = files()
  for (const text of Object.values(assets)) assert.doesNotMatch(text, /Unpublished interview/)
  for (const width of [400, 800]) assert.ok(assets['coast-' + width + '.svg'])
  return assets
}

const reports = []
let baseline
for (const [index, archive] of archives.entries()) {
  const label = index ? 'candidate' : 'baseline'
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64')
  exec('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', 'kiem@file:' + archive])
  const installed = JSON.parse(read('node_modules/kiem/package.json'))
  const { version } = installed
  assert.equal(installed.name, '@kiemlabs/kiem')
  assert.equal(JSON.parse(read('package-lock.json')).packages['node_modules/kiem'].integrity, integrity)
  console.error(label, version, integrity)
  const prepared = JSON.parse(exec('npm', ['run', '--silent', 'build']))
  assert.deepEqual(prepared.diagnostics, [])
  const assets = verify(prepared.routes)
  const bare = cli('build')
  assert.deepEqual(bare.routes, prepared.routes)
  assert.deepEqual(verify(bare.routes), assets)
  const budget = cli('check', '--static', '--max-js', '3000')
  assert.deepEqual(budget.diagnostics, [])
  const zero = cli('check', '/archive', '--max-js', '0')
  assert.deepEqual(zero.routes.map(r => r.jsBytes), [0])
  const normalized = Object.fromEntries(Object.entries(assets).map(([name, text]) =>
    [name, text.replace('content="Kiem v' + version + '"', 'content="Kiem"')]))
  if (baseline) assert.deepEqual(normalized, baseline)
  else baseline = normalized
  cpSync(join(root, output), join(work, label), { recursive: true })
  exec(process.execPath, [fileURLToPath(new URL('./measure.mjs', import.meta.url))])
  reports.push({
    label, version, integrity, files: Object.keys(assets).sort(), milliseconds: JSON.parse(read('timings.json')),
    routes: bare.routes.map(({ path, jsBytes, dataBlocks }) => ({ path, jsBytes, dataBlocks })),
  })
}
rmSync(root, { force: true, recursive: true })
writeFileSync(join(work, 'comparison.json'), JSON.stringify({ node: process.version, reports }, null, 2))
console.log(work)
