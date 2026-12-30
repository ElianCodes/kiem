import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import { fileURLToPath } from 'node:url'
import { formatWhy } from '../lib/why.js'

const repo = fileURLToPath(new URL('../', import.meta.url))
const page = {
  path: '/', file: 'src/pages/index.kiem', mode: 'static', components: [],
  clientSources: [], scripts: [], stylesheets: [], jsBytes: 0, unmeasuredScripts: false,
}
const interactive = {
  ...page, jsBytes: 2500, scripts: [{ source: '/_kiem/client-123.js', bytes: 2500 }],
  clientSources: ['src/components/Counter.kiem'],
  clientPaths: [[page.file, 'src/components/Demo.kiem', 'src/components/Counter.kiem']],
  stylesheets: [{ source: '/style.css', bytes: 1200 }, { source: 'inline <style>', bytes: 72 }],
}
const plain = (...args) => stripVTControlCharacters(formatWhy(...args))

test('why attributes the shared runtime once and keeps combined filters independent', () => {
  const report = plain([interactive], {})
  assert.match(report, /Page +src\/pages\/index.kiem/)
  assert.match(report, /Render +At build time without a loader/)
  assert.match(report, /JavaScript +2,500 B\n +Source +Kiem runtime/)
  assert.match(report, /Bindings +src\/components\/Demo.kiem → src\/components\/Counter.kiem/)
  assert.equal(report.match(/src\/pages\/index.kiem/g).length, 1)
  assert.match(report, /CSS +1,272 B\n +1,200 B +public\/style.css\n +72 B +inline <style>/)
  assert.doesNotMatch(plain([interactive], { css: true }), /Bindings|Render|JavaScript|Links/)
  const js = plain([interactive], { js: true })
  assert.match(js, /Bindings +src\/pages\/index.kiem →/)
  assert.doesNotMatch(js, /Render|CSS|Links/)
  assert.doesNotMatch(plain([interactive], { js: true, server: true }), /CSS|Links/)
})

test('why lists only the runtime features used by the selected route', () => {
  const route = { ...interactive, clientFeatures: ['compare', 'modelCheckbox', 'modelReset', 'show', 'toggle'] }
  const features = /Features +data-show \(comparison\) · data-on-click \(toggle\) · data-model \(checkbox, reset\)/
  assert.match(plain([route], {}, 120), features)
  assert.match(plain([route], { js: true }, 120), features)
  for (const filter of ['css', 'server', 'links'])
    assert.doesNotMatch(plain([route], { [filter]: true }), /Features/)
  assert.doesNotMatch(plain([page], {}), /Features/)
})

test('why distinguishes form actions, request rendering and endpoints', () => {
  const form = { ...page, loader: 'src/pages/index.page.ts', methods: ['GET', 'HEAD', 'POST'] }
  const request = { ...interactive, mode: 'request', loader: form.loader, clientPaths: undefined,
    stylesheets: [{ source: '/_kiem/tailwind-abc123def456.css', bytes: 1300 }] }
  const api = { ...page, file: 'src/pages/api/join.ts', loader: 'src/pages/api/join.ts', methods: ['POST'], mode: 'request' }
  const action = plain([form], { server: true })
  assert.match(action, /static \+ POST/)
  assert.match(action, /Action +The loader handles POST on the server/)
  assert.doesNotMatch(action, /CSS|JavaScript/)
  const report = plain([request], {})
  assert.match(report, /On each request · render = "request"/)
  assert.match(report, /No request was made/)
  assert.match(report, /Bindings +src\/components\/Counter.kiem/)
  assert.match(report, /CSS +1,300 B \+ unknown/)
  assert.match(report, /Tailwind · \/_kiem\/tailwind-abc123def456\.css/)
  const endpoint = plain([api], {})
  assert.match(endpoint, /API · POST\n +Handler +src\/pages\/api\/join.ts/)
  assert.doesNotMatch(endpoint, /0 B|Page|Bindings/)
})

test('unknown sizes never appear as zero or a verified budget', () => {
  const external = { ...page, scripts: [{ source: 'https://example.org/a.js', bytes: null }],
    stylesheets: [{ source: '/missing.css', bytes: null }], unmeasuredScripts: true }
  const report = plain([external], {})
  assert.match(report, /JavaScript +unknown/)
  assert.match(report, /CSS +unknown/)
  assert.match(report, /Cannot verify JS size/)
  assert.doesNotMatch(report, /0 B/)
  const mixed = { ...external, jsBytes: 83, scripts: [{ source: '/app.js', bytes: 83 }, ...external.scripts] }
  assert.match(plain([mixed], { js: true }), /83 B \+ unknown\n +83 B +public\/app.js\n +unknown +https:/)
})

test('why prioritizes broken local URLs and shows generated line numbers in both views', () => {
  const links = [{ line: 2, kind: 'page', target: '/ok' },
    { line: 17, kind: 'broken', target: '/oops', problem: 'missing page or file' }]
  const route = { ...page, path: '/test', links }
  const report = plain([route], { links: true })
  assert.match(report, /2 local references in generated HTML · 1 broken/)
  assert.match(report, /Line 17 +\/oops · missing page or file\n +Line 2 +\/ok · page/)
  const summary = plain([page, route], { links: true, root: 'my site' })
  assert.match(summary, /Line 17 +\/oops/)
  assert.match(summary, /kiem why \/test --links --root 'my site'/)
  assert.doesNotMatch(summary, /\/ok|JS|CSS/)
})

test('why aligns the route overview and wraps narrow terminals without hiding causes', () => {
  const guide = { ...page, path: '/guide' }
  assert.match(plain([guide, interactive], {}), /Route +Render +JS +CSS +JS source\n\/guide +static +0 B +0 B\n\/ +static +2,500 B +1,272 B +Counter.kiem/)
  const combined = plain([guide, interactive], { js: true, server: true, css: true }, 160)
  assert.match(combined, /Render +JS +CSS +Source +JS source +CSS source/)
  assert.match(combined, /src\/pages\/index.kiem +Counter.kiem +\/style.css, inline <style>/)
  assert.match(combined, /kiem why \/ --js --css --server/)
  for (const routes of [[interactive], [guide, interactive]]) {
    const report = plain(routes, {}, 38)
    assert.ok(report.split('\n').every(line => line.length <= 38 && line === line.trimEnd()), report)
    assert.match(report, /Counter.kiem/)
  }
  assert.match(plain([], {}), /No routes/)
  assert.doesNotMatch(formatWhy([{ ...page, path: '/bad\x1b]52;ignore\x07' }], {}), /\x1b\]52|\x07/)
})

test('CLI pipes stay plain, forced color preserves layout, JSON remains machine-readable', () => {
  function run(env, ...args) {
    const result = spawnSync(process.execPath, ['bin/kiem.mjs', 'why', '/', '--root', 'starter', '--js', ...args], {
      cwd: repo, encoding: 'utf8', timeout: 20000,
      env: { ...process.env, TERM: 'xterm', FORCE_COLOR: '', NO_COLOR: '', NODE_DISABLE_COLORS: '', ...env },
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
  }
  const piped = run({})
  assert.match(piped, /Bindings +src\/pages\/index.kiem/)
  assert.match(piped, /Features +data-value · data-on-click \(\+\+\/--, assign\)/)
  assert.doesNotMatch(piped, /\x1b|CSS/)
  const colored = run({ FORCE_COLOR: '1' })
  assert.match(colored, /\x1b\[/)
  assert.equal(stripVTControlCharacters(colored), piped)
  assert.equal(run({ FORCE_COLOR: '1', NO_COLOR: '1' }), piped)
  assert.equal(run({ FORCE_COLOR: '1', TERM: 'dumb' }), piped)
  const json = run({ FORCE_COLOR: '1' }, '--json')
  assert.doesNotMatch(json, /\x1b/)
  const { routes, reasons } = JSON.parse(json)
  assert.deepEqual(routes[0].clientFeatures, ['assign', 'step', 'value'])
  assert.ok(reasons['/'].includes('Runtime features · data-value · data-on-click (++/--, assign)'))
  assert.match(reasons['/'][0], /^Client bindings · src\/pages\/index.kiem →/)
})
