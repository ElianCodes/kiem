// Run with the intended executable after building the framework, e.g.
// bun scripts/runtime-smoke.mjs bun    or    deno run -A scripts/runtime-smoke.mjs deno
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { argv, versions } from 'node:process'
import { pathToFileURL } from 'node:url'

const runtime = globalThis.Deno ? 'deno' : globalThis.Bun ? 'bun' : 'node'
const version = globalThis.Deno?.version.deno ?? globalThis.Bun?.version ?? versions.node
console.log(`Running Kiem on ${runtime} ${version}`)
assert.equal(runtime, argv[2], 'Pass the expected runtime (node, bun or deno) and use that executable')

const { buildSite } = await import('../lib/build.js')
const { createApp } = await import('../lib/http.js')
const request = (path) => new Request('https://kiem.test' + path)
const scratch = mkdtempSync(join(tmpdir(), 'kiem-runtime-'))

async function check(project, verify) {
  const root = join(scratch, project)
  for (const file of ['src', 'public', 'kiem.config.json', 'package.json']) {
    const source = new URL(`../${project}/${file}`, import.meta.url)
    if (existsSync(source)) cpSync(source, join(root, file), { recursive: true })
  }
  const routes = await buildSite(root)
  const client = join(root, 'dist/client')
  const entry = (file) => import(pathToFileURL(join(root, 'dist', file)).href)
  await verify({ client, routes, entry })
  console.log(`PASS ${project} · ${routes.map((r) => r.path + ' ' + r.jsBytes + ' B JS').join(' · ')}`)
}

try {
  await check('site', async ({ client, routes }) => {
    const app = createApp(client, async () => undefined)
    const guide = await app(request('/guide/'))
    assert.equal(guide.status, 200)
    assert.doesNotMatch(await guide.text(), /<script\b/i)
    assert.equal(routes.find((r) => r.path === '/guide').jsBytes, 0)
    assert.ok(routes.every((r) => r.mode === 'static' && !r.unmeasuredScripts))
    const home = routes.find((r) => r.path === '/')
    assert.ok(home.jsBytes > 0 && home.jsBytes <= 3000)
    const js = await app(request(home.scripts[0].source))
    assert.equal(js.status, 200)
    assert.equal((await js.arrayBuffer()).byteLength, home.jsBytes)
  })

  await check('examples/node', async ({ client, entry }) => {
    const { createApp, handler } = await entry('server/entry.mjs')
    const app = createApp(client, handler)
    const response = await app(request('/hello?name=Eli%26an'))
    assert.equal(response.status, 200)
    assert.match(await response.text(), /Hello, Eli&amp;an!/)
  })

  await check('examples/cloudflare', async ({ client, entry, routes }) => {
    const { default: worker } = await entry('worker.mjs')
    const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
    const response = await worker.fetch(request('/plant?seed=Peas%20%26%20beans'), env)
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /Peas &amp; beans is in the ground\./)
    const sheet = routes.find(route => route.path === '/plant').stylesheets[0]
    assert.match(sheet.source, /^\/_kiem\/tailwind-[0-9a-f]{12}\.css$/)
    assert.ok(html.includes('href="' + sheet.source + '"'))
    const css = await worker.fetch(request(sheet.source), env)
    assert.equal(css.status, 200)
    assert.match(await css.text(), /\.text-4xl\b/)
  })
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
