import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { readConfig } from '../lib/scaffold.js'
import { validate } from '../lib/template.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-generator-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, source) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  return { root, write }
}

function generators(html) {
  const { document } = new JSDOM(html).window
  return Array.from(document.head.querySelectorAll('meta[name="generator" i]'), tag => tag.content)
}

function inspect(root, ...args) {
  const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [bin, 'inspect', '--root', root, ...args], { encoding: 'utf8', timeout: 30000 })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  return result.stdout
}

for (const generator of [undefined, true, 'name', false]) {
  test('static, Node and Workers agree on generator mode ' + (generator ?? 'default'), async t => {
    const { root, write } = fixture(t)
    write('kiem.config.json', JSON.stringify({ generator, node: true, cloudflare: true }))
    write('src/pages/index.kiem', '<p>Home</p>')
    write('src/pages/implicit.kiem', '<!doctype html><html><title>Implicit</title><body>Hi</body></html>')
    write('src/layouts/Shell.kiem', '<!doctype html><html><head><slot name="head" /></head><body><slot /></body></html>')
    write('src/pages/custom.kiem', '<Shell><template slot="head"><meta name="GeNeRaToR" content="Author"></template>Text</Shell>')
    write('src/pages/override.kiem', '<Shell><template slot="head"><meta name="Generator" content="Été &amp; 🌱"></template>{{ title }}</Shell>')
    write('src/pages/override.page.ts', `export const render = 'request'
      export function load({ request }) {
        if (!request) throw Error('A request is required')
        return { title: 'The garden' }
      }`)
    write('src/pages/request.kiem', `<!doctype html><html><head>
      <!-- <meta name="generator"> --><script type="application/json">"<meta name='generator'>"</script>
      </head><body><meta name="generator" content="Body">Hello</body></html>`)
    write('src/pages/request.page.ts', `export const render = 'request'
      export function load({ request }) {
        if (request.url.endsWith('?redirect')) return Response.redirect('https://example.test/')
        return {}
      }`)
    write('src/pages/api/info.ts', 'export function GET() { return Response.json({ ok: true }) }')
    const reports = await buildSite(root)
    assert.ok(reports.filter(r => r.mode === 'static').every(r => r.jsBytes === 0))
    const expected = generator === false ? [] : [generator === 'name' ? 'Kiem' : 'Kiem v' + version]
    const client = join(root, 'dist/client')
    const output = readFileSync(join(client, 'index.html'), 'utf8')
    assert.deepEqual(generators(output), expected)
    const injected = output.match(/<meta name="generator" content="[^"]+">/)?.[0] ?? ''
    const htmlBytes = Buffer.byteLength(injected)
    const cli = JSON.parse(inspect(root, '--json'))
    assert.deepEqual(cli.diagnostics, [])
    assert.deepEqual(cli.routes, JSON.parse(JSON.stringify(reports)))
    assert.deepEqual(cli.routes, JSON.parse(readFileSync(join(root, 'dist/kiem-manifest.json'), 'utf8')).routes)
    const text = inspect(root)
    const setting = generator ?? true
    for (const route of cli.routes) {
      if (route.file === route.loader) {
        assert.equal(route.generator, undefined)
        continue
      }
      const authored = { '/custom': 'Author', '/override': 'Été & 🌱' }[route.path]
      const bytes = authored ? 0 : htmlBytes
      assert.deepEqual(route.generator, {
        scope: route.mode === 'static' ? 'rendered' : 'possible',
        setting, origin: authored ? 'author' : setting ? 'framework' : 'disabled',
        value: authored ?? expected[0] ?? null, htmlBytes: bytes,
      })
      assert.equal(route.jsBytes, 0)
      const reasons = cli.reasons[route.path]
      assert.ok(reasons.every(line => text.includes(line)))
      assert.ok(reasons[0].includes(bytes + ' B of HTML added by Kiem'))
      assert.ok(reasons[0].includes(authored ?? expected[0] ?? 'disabled'))
      assert.match(reasons[1], /identifies the software/)
      assert.match(reasons[2], /"generator": "name".*"generator": false.*Authored tags stay intact/)
    }
    if (generator === 'name') assert.match(text, /name only/)
    const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
    const { handler } = await load('server/entry.mjs')
    const { default: worker } = await load('worker.mjs')
    const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
    for (const run of [createApp(client, handler), req => worker.fetch(req, env)]) {
      const get = path => run(new Request('https://kiem.test' + path))
      for (const path of ['/', '/implicit/', '/request']) {
        const response = await get(path)
        assert.equal(response.status, 200, path)
        const html = await response.text()
        assert.deepEqual(generators(html), expected, path)
        if (injected) assert.ok(html.includes(injected))
      }
      assert.deepEqual(generators(await (await get('/custom/')).text()), ['Author'])
      assert.deepEqual(generators(await (await get('/override/')).text()), ['Été & 🌱'])
      assert.equal((await get('/request?redirect')).status, 302)
      assert.deepEqual(await (await get('/api/info')).json(), { ok: true })
    }
  })
}

test('generator bytes count the exact escaped tag without adjacent motion markup', () => {
  let info
  const source = '<!doctype html><html><head></head><body></body></html>'
  const output = validate(source, 'index.kiem', { generator: 'Été & 🌱', traceGenerator: g => { info = g } }, undefined, '/styles.css')
  const tag = '<meta name="generator" content="Été &amp; 🌱">'
  assert.ok(output.includes(tag + '<link rel="stylesheet" href="/styles.css">'))
  assert.equal(info.htmlBytes, Buffer.byteLength(tag))
  assert.notEqual(info.htmlBytes, tag.length)
})

test('request-dependent generator markup stays uncertain without running a request loader', t => {
  const { root, write } = fixture(t)
  write('kiem.config.json', '{"node":true}')
  write('src/pages/index.kiem', '<!doctype html><html><head><meta data-if="show" name="generator" content="Garden"></head><body></body></html>')
  write('src/pages/index.page.ts', 'export const render = "request"; export function load() { throw Error("Never call me") }')
  const [route] = JSON.parse(inspect(root, '--json')).routes
  assert.deepEqual(route.generator, { scope: 'possible', setting: true, origin: 'dynamic', value: null, htmlBytes: null })
})

test('invalid generator settings identify the option without echoing its value', t => {
  const { root, write } = fixture(t)
  for (const generator of [null, 0, 'private-value', [], {}]) {
    write('kiem.config.json', JSON.stringify({ generator }))
    assert.throws(() => readConfig(root), ({ diagnostic: d }) =>
      d.code === 'INVALID_GENERATOR' && d.file === 'kiem.config.json' &&
      /true.*"name".*false/.test(d.hint) && !JSON.stringify(d).includes('private-value'))
  }
})
