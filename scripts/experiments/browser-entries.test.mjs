// An explicit preparation experiment. Nothing here participates in a normal build.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'vite'
import { JSDOM } from 'jsdom'
import { buildSite } from '../../lib/build.js'
import { createDevServer } from '../../lib/dev.js'

const cli = fileURLToPath(new URL('../../bin/kiem.mjs', import.meta.url))
const read = path => readFileSync(path, 'utf8')
function put(file, source) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, source)
}

function fixtures(dir, compiled, revision) {
  const ext = compiled ? '.ts' : '.mjs'
  const root = join(dir, compiled ? 'src/browser' : 'public/assets')
  const trace = compiled ? '(globalThis as typeof globalThis & { kiemEntryEvents?: string[] })' : 'globalThis'
  const track = 'const events = ' + trace + '.kiemEntryEvents ??= []'
  put(join(root, 'shared' + ext), track + "\nevents.push('shared')\n" +
    'export function mark(name' + (compiled ? ': string' : '') + ') { events.push(name) }\n')
  const sources = {
    preferences: `document.querySelector('#width').addEventListener('click', () => document.body.toggleAttribute('data-wide'))`,
    form: `document.querySelector('form').addEventListener('submit', event => {
  event.preventDefault()
  document.querySelector('output').textContent = 'Saved ${revision}'
})`,
  }
  for (const [name, code] of Object.entries(sources)) {
    const id = name === 'form' ? name + '-' + revision : name
    put(join(root, name + ext), "import { mark } from './shared" + ext + "'\nmark('" + id + "')\n" + code + '\n')
  }
  return root
}

async function prepare(dir, compiled, revision) {
  const start = performance.now()
  const src = fixtures(dir, compiled, revision)
  const names = ['preferences', 'form']
  const entries = {}
  let common = 'shared.mjs'
  if (compiled) {
    const input = Object.fromEntries(names.map(name => [name, join(src, name + '.ts')]))
    const result = await build({ root: dir, configFile: false, publicDir: false, logLevel: 'error',
      build: { write: false, minify: false, modulePreload: false, rolldownOptions: { input, output: {
        format: 'es', entryFileNames: '[name]-[hash].mjs', chunkFileNames: '[name]-[hash].mjs',
      } } } })
    const chunks = result.output.filter(file => file.type === 'chunk')
    const shared = chunks.filter(c => !c.isEntry)
    assert.equal(shared.length, 1)
    common = shared[0].fileName
    for (const c of chunks) {
      assert.match(c.fileName, /^[\w-]+-[\w-]+\.mjs$/)
      if (c.isEntry) {
        assert.deepEqual(c.imports, [common])
        entries[c.name] = c.fileName
      }
      put(join(dir, 'public/assets', c.fileName), c.code)
    }
  } else {
    for (const name of names) entries[name] = name + '.mjs'
  }
  const tag = name => '<script type="module" src="/assets/' + entries[name] + '"></script>'
  const sharedLayout = ['preferences']
  const extra = ['preferences', 'form']
  const pageOnly = compiled ? [...new Set(extra)].filter(n => !sharedLayout.includes(n)) : extra
  put(join(dir, 'src/layouts/Notebook.kiem'), '<!doctype html><html lang="en"><head><title>Notebook</title></head>' +
    '<body><button id="width" type="button">Wide</button><main><slot /></main>' + sharedLayout.map(tag).join('') + '<slot name="scripts" /></body></html>')
  put(join(dir, 'src/pages/index.kiem'), '<Notebook><h1>Home</h1></Notebook>')
  put(join(dir, 'src/pages/contact.kiem'), '<Notebook><h1>Contact</h1><form><button>Save</button><output></output></form><template slot="scripts">' +
    pageOnly.map(tag).join('') + '</template></Notebook>')
  put(join(dir, 'src/pages/plain.kiem'), '<h1>About</h1>')
  // Only this disposable prototype owns the entire assets folder.
  const assets = join(dir, 'public/assets')
  const used = new Set([common, ...Object.values(entries)])
  for (const old of readdirSync(assets)) if (!used.has(old)) rmSync(join(assets, old))
  return { ...entries, common, prepareMs: Math.round(performance.now() - start) }
}

async function check(t, dir, compiled, revision, files) {
  const start = performance.now()
  const routes = await buildSite(dir)
  const ms = Math.round(performance.now() - start)
  const client = join(dir, 'dist/client')
  const size = name => readFileSync(join(client, 'assets', name)).length
  assert.deepEqual(readdirSync(join(client, 'assets')).sort(), [files.preferences, files.form, files.common].sort())
  for (const [path, names, expected] of [['/', ['preferences'], ['shared', 'preferences']],
    ['/contact', ['preferences', 'form'], ['shared', 'preferences', 'form-' + revision]], ['/plain', [], []]]) {
    const route = routes.find(r => r.path === path)
    assert.equal(route.jsBytes, names.reduce((n, k) => n + size(files[k]), 0))
    assert.ok(!route.unmeasuredScripts)
    assert.deepEqual(route.scripts.map(s => s.source), names.map(n => '/assets/' + files[n]))
    const dom = new JSDOM(read(join(client, path, 'index.html')))
    const scripts = [...dom.window.document.scripts].map(s => s.getAttribute('src'))
    dom.window.close()
    assert.equal(scripts.length, names.length + Number(!compiled && path === '/contact'))
    assert.deepEqual([...new Set(scripts)], route.scripts.map(s => s.source))
    if (!scripts.length) continue
    // Each fresh process has an independent ESM module map, like a new document.
    const code = `
      import { JSDOM } from '${import.meta.resolve('jsdom')}'
      import { readFileSync } from 'node:fs'
      const file = process.argv[1] === '/contact' ? 'contact/index.html' : 'index.html'
      const { window } = new JSDOM(readFileSync(file, 'utf8'))
      globalThis.document = window.document
      for (const path of process.argv.slice(2)) await import('.' + path)
      document.getElementById('width').click()
      document.querySelector('form')?.dispatchEvent(new window.Event('submit', { cancelable: true }))
      console.log(JSON.stringify({ events: globalThis.kiemEntryEvents, wide: document.body.hasAttribute('data-wide'),
        status: document.querySelector('output')?.textContent }))
    `
    const report = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code, path, ...scripts], { cwd: client }))
    assert.deepEqual(report.events, expected)
    assert.equal(report.wide, true)
    assert.equal(report.status, path === '/contact' ? 'Saved ' + revision : undefined)
  }
  const data = execFileSync(process.execPath, [cli, 'check', '/plain', '--root', dir, '--static', '--max-js', '0', '--json'])
  assert.ok(JSON.parse(data).ok)
  if (!compiled) for (const file of [files.preferences, files.form, files.common])
    assert.equal(read(join(dir, 'public/assets', file)), read(join(client, 'assets', file)))
  t.diagnostic(JSON.stringify({ kind: compiled ? 'ts' : 'public', revision, ...files, buildMs: ms,
    direct: Object.fromEntries(routes.map(r => [r.path, r.jsBytes])), imported: size(files.common) }))
}

test('explicit browser entries share imports and invalidate the changed page only', async t => {
  for (const compiled of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), 'kiem-entry-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const before = await prepare(dir, compiled, 1)
    await check(t, dir, compiled, 1, before)
    const dev = await createDevServer(dir, 0)
    try {
      await dev.listen()
      const origin = 'http://127.0.0.1:' + dev.httpServer.address().port
      async function verify(files, revision) {
        for (let i = 0; i < 50; i++) {
          const page = await fetch(origin + '/contact/')
          const asset = await fetch(origin + '/assets/' + files.form)
          if (page.ok && asset.ok && (await page.text()).includes(files.form) &&
              (await asset.text()).includes('form-' + revision)) return
          await pause(80)
        }
        assert.fail('Dev still serves old page or module')
      }
      await verify(before, 1)
      const after = await prepare(dir, compiled, 2)
      assert.equal(before.common, after.common)
      assert.equal(before.preferences, after.preferences)
      assert.equal(before.form !== after.form, compiled)
      await verify(after, 2)
      await check(t, dir, compiled, 2, after)
    } finally { await dev.close() }
  }
})
