import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { readConfig } from '../lib/scaffold.js'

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

for (const generator of [undefined, true, 'name', false]) {
  test('static, Node and Workers agree on generator mode ' + (generator ?? 'default'), async t => {
    const { root, write } = fixture(t)
    write('kiem.config.json', JSON.stringify({ generator, node: true, cloudflare: true }))
    write('src/pages/index.kiem', '<p>Home</p>')
    write('src/pages/implicit.kiem', '<!doctype html><html><title>Implicit</title><body>Hi</body></html>')
    write('src/layouts/Shell.kiem', '<!doctype html><html><head><slot name="head" /></head><body><slot /></body></html>')
    write('src/pages/custom.kiem', '<Shell><template slot="head"><meta name="GeNeRaToR" content="Author"></template>Text</Shell>')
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
    assert.deepEqual(generators(readFileSync(join(client, 'index.html'), 'utf8')), expected)
    const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
    const { handler } = await load('server/entry.mjs')
    const { default: worker } = await load('worker.mjs')
    const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
    for (const run of [createApp(client, handler), req => worker.fetch(req, env)]) {
      const get = path => run(new Request('https://kiem.test' + path))
      for (const path of ['/', '/implicit/', '/request']) {
        const response = await get(path)
        assert.equal(response.status, 200, path)
        assert.deepEqual(generators(await response.text()), expected, path)
      }
      assert.deepEqual(generators(await (await get('/custom/')).text()), ['Author'])
      assert.equal((await get('/request?redirect')).status, 302)
      assert.deepEqual(await (await get('/api/info')).json(), { ok: true })
    }
  })
}

test('invalid generator settings identify the option without echoing its value', t => {
  const { root, write } = fixture(t)
  for (const generator of [null, 0, 'private-value', [], {}]) {
    write('kiem.config.json', JSON.stringify({ generator }))
    assert.throws(() => readConfig(root), ({ diagnostic: d }) =>
      d.code === 'INVALID_GENERATOR' && d.file === 'kiem.config.json' &&
      /true.*"name".*false/.test(d.hint) && !JSON.stringify(d).includes('private-value'))
  }
})
