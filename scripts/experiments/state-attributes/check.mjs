// Usage after npm run build:framework: node scripts/experiments/state-attributes/check.mjs [chromium]
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { JSDOM } from 'jsdom'
import { buildSite, bundleClient } from '../../../lib/build.js'
import { completions } from '../../../lib/editor-features.js'
import { parseState } from '../../../lib/client.js'
import { compile, render } from '../../../lib/template.js'
import { menu } from './menu.mjs'
import { bindLive } from './live.mjs'

const project = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = join(project, '.kiem')
mkdirSync(scratch, { recursive: true })
const root = mkdtempSync(join(scratch, 'state-attributes-'))
const read = file => readFileSync(file, 'utf8')

// The public build never interprets data-live-*. Reuse its exact feature
// selection, bundler, script hashing and measurements in a temporary copy.
async function prototype() {
  const local = join(root, 'lib')
  cpSync(join(project, 'lib'), local, { recursive: true })
  cpSync(join(project, 'package.json'), join(root, 'package.json'))
  const client = join(local, 'client.js')
  let source = read(client)
  function insert(anchor, extra) {
    assert.equal(source.split(anchor).length, 2, 'Check experiment insertion point ' + anchor)
    source = source.replace(anchor, () => extra + anchor)
  }
  insert('const directives = [', bindLive.toString() + '\n')
  insert("hasValue && '[data-value]'", "'[data-live-aria-expanded],[data-live-aria-pressed],[data-live-disabled],[data-live-class]', ")
  insert('if (value !== null) {', 'bindLive(node, state, effects);\n')
  writeFileSync(client, source)
  return (await import(pathToFileURL(join(local, 'build.js')).href)).buildSite
}

// Validate even an unsupported binding on an otherwise inert button.
function preflight(html) {
  const doc = JSDOM.fragment(html)
  for (const node of doc.querySelectorAll('*')) {
    if (!node.getAttributeNames().some(name => name.startsWith('data-live-'))) continue
    const scope = node.closest('[data-state]')
    assert.ok(scope, 'Missing scope')
    for (const name of node.getAttributeNames().filter(key => key.startsWith('data-live-')))
      assert.ok(!node.hasAttribute('data-bind-' + name.slice(10)), 'Conflicting render binding')
    bindLive(node, parseState(scope.dataset.state), [])
  }
}

function controls() {
  const sample = `<div data-state='{"open":false}'><button data-bind-aria-expanded="open">Menu</button></div>`
  const template = compile(sample, 'src/pages/index.kiem')
  assert.throws(() => render(template, {}), e => e.diagnostic.code === 'UNKNOWN_PROPERTY')
  assert.match(render(template, { open: false }), /aria-expanded="false"/)
  const suggestsOpen = attr => {
    const source = `<div data-state='{"open":false}'><button ${attr}="`
    return completions(source, source.length, new Map()).some(item => item.label === 'open')
  }
  assert.ok(suggestsOpen('data-show'))
  assert.ok(!suggestsOpen('data-bind-aria-expanded'))
  assert.ok(!suggestsOpen('data-live-aria-expanded'))
  for (const attr of ['onclick', 'href', 'src', 'style', 'innerhtml', 'aria-label'])
    assert.throws(() => preflight(menu(true).replace('data-live-disabled', 'data-live-' + attr)), /Unsupported/)
  for (const key of ['absent', 'open = true', 'constructor', '!open'])
    assert.throws(() => preflight(menu(true).replace('disabled="paused"', 'disabled="' + key + '"')), /local boolean/)
  assert.throws(() => preflight(menu(true).replace('"paused":false', '"paused":"false"')), /local boolean/)
  assert.throws(() => preflight(menu(true).replace('data-live-disabled', 'data-bind-disabled="x" data-live-disabled')), /Conflicting/)
  assert.throws(() => preflight(menu(true).replace('is-paused:paused', 'bad tokens:paused')), /class token/)
  assert.throws(() => preflight(menu(true).replace('<form ', '<form data-state=\'{"busy":true}\' ')), /local boolean/)
  assert.throws(() => preflight(menu(true).replace('<button id="refresh"', '<a id="refresh"')), /Unsupported/)
  console.log('PASS editor, render scope, local boolean keys, class syntax and excluded targets')
}

async function measure(name, source, build) {
  const dir = join(root, name)
  const pages = join(dir, 'src/pages')
  mkdirSync(pages, { recursive: true })
  writeFileSync(join(pages, 'index.kiem'), source)
  const [report] = await build(dir)
  assert.equal(report.unmeasuredScripts, false)
  const dist = join(dir, 'dist/client')
  const html = read(join(dist, 'index.html'))
  const dom = new JSDOM(html)
  const scripts = [...dom.window.document.scripts]
  const assets = scripts.filter(s => s.src).map(s => read(join(dist, s.getAttribute('src'))))
  const size = text => Buffer.byteLength(text)
  const sum = lengths => lengths.reduce((n, size) => n + size, 0)
  const inline = sum(scripts.map(s => size(s.textContent)))
  const runtime = sum(assets.map(size))
  assert.equal(inline + runtime, report.jsBytes)
  dom.window.close()
  return {
    html: size(html), inline, runtime, js: report.jsBytes, total: size(html) + runtime,
    gzip: sum([html, ...assets].map(text => gzipSync(text, { level: 9 }).length)),
  }
}

try {
  controls()
  preflight(menu(true))
  const ordinary = await measure('module', menu(false), buildSite)
  const unchanged = await measure('unchanged', menu(true), buildSite)
  const live = await measure('live', menu(true), await prototype())
  const baseline = (await bundleClient(root, new Set(['show', 'toggle']))).bytes.length
  assert.equal(unchanged.runtime, baseline)
  assert.ok(live.runtime > baseline)
  const native = await measure('native', '<details><summary>Menu</summary><nav><a href="/">Home</a></nav></details>', buildSite)
  assert.equal(native.js, 0)
  console.table({ module: ordinary, live, native })
  console.log({ baseline, extraRuntime: live.runtime - baseline, extraJS: live.js - ordinary.js })
  if (process.argv.length > 2) {
    assert.ok(process.argv[2], 'Set CHROMIUM to the local executable path')
    const test = fileURLToPath(new URL('./keyboard.py', import.meta.url))
    const result = spawnSync('python3', [test, root, process.argv[2]], {
      stdio: 'inherit', timeout: 90000, env: { ...process.env, TMPDIR: root, PYTHONDONTWRITEBYTECODE: '1' },
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0)
  } else console.log('SKIP keyboard and accessibility tree · supply the local Chromium executable')
} finally {
  rmSync(root, { force: true, recursive: true })
}
