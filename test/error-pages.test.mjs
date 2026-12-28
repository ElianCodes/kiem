import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { formatWhy } from '../lib/why.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-error-pages-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const write = (file, source) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  const page = (file, source) => write('src/pages/' + file, source)
  write('kiem.config.json', '{"node":true,"cloudflare":true,"site":"https://example.test"}')
  page('index.kiem', '<h1>Home</h1>')
  page('broken.kiem', '<h1>{{ title }}</h1>')
  page('broken.page.ts', `
    export const render = 'request'
    export async function load({ request, headers }) {
      if (request.url.endsWith('?json')) return Response.json({ retry: true }, { status: 500 })
      headers.set('set-cookie', 'private=value')
      headers.set('cache-control', 'public, max-age=3600')
      if (request.url.endsWith('?render')) return {}
      throw new Error('confidential')
    }
    export function POST() { throw new Error('confidential') }
  `)
  return { root, write, page, client: join(root, 'dist/client') }
}

async function adapters(root) {
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler, createApp } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const node = createApp(join(root, 'dist/client'), handler)
  return [node, req => worker.fetch(req, {})].map(run =>
    (path, method = 'GET') => run(new Request('https://example.test' + path, { method })))
}

test('Node and Workers serve the prebuilt 500 page only for unexpected page failures', async t => {
  const { root, page, client } = project(t)
  page('500.kiem', '<h1>{{ message }}</h1><a href="/">Home</a>')
  page('500.page.ts', "export const load = () => ({ message: 'Try again later' })")
  page('api/broken.ts', "export function GET() { throw new Error('confidential') }")
  const routes = await analyze(root, { links: true })
  const fallback = routes.find(r => r.path === '/500')
  assert.equal(fallback.errorStatus, 500)
  assert.match(formatWhy([fallback], { server: true }, 100), /HTTP 500 · 500.html/)
  assert.equal(fallback.links.find(link => link.target === '/').kind, 'page')
  await buildSite(root)
  const html = readFileSync(join(client, '500.html'), 'utf8')
  assert.match(html, /<h1>Try again later<\/h1>/)
  assert.ok(!existsSync(join(client, '500/index.html')))
  assert.doesNotMatch(readFileSync(join(client, 'sitemap.xml'), 'utf8'), /\/500/)

  for (const send of await adapters(root)) {
    for (const method of ['GET', 'HEAD']) {
      const result = await send('/broken', method)
      assert.equal(result.status, 500)
      assert.match(result.headers.get('content-type'), /text\/html/)
      assert.match(result.headers.get('cache-control'), /no-store/)
      assert.equal(result.headers.get('set-cookie'), null)
      assert.equal(await result.text(), method === 'HEAD' ? '' : html)
    }
    assert.equal(await (await send('/broken?render')).text(), html)
    const explicit = await send('/broken?json')
    assert.equal(explicit.status, 500)
    assert.deepEqual(await explicit.json(), { retry: true })
    for (const response of [await send('/api/broken'), await send('/broken', 'POST')]) {
      assert.equal(response.status, 500)
      assert.equal(await response.text(), 'Internal Server Error')
    }
  }
})

test('a generated /500 path and public/500.html do not opt into a custom error page', async t => {
  const { root, page, write, client } = project(t)
  page('[slug].kiem', '<h1>Article 500</h1>')
  page('[slug].page.ts', "export const paths = () => [{ slug: '500' }]")
  write('public/500.html', 'Public file')
  await buildSite(root)
  assert.match(readFileSync(join(client, '500/index.html'), 'utf8'), /Article 500/)
  assert.match(readFileSync(join(client, 'sitemap.xml'), 'utf8'), /\/500\//)
  for (const send of await adapters(root))
    assert.equal(await (await send('/broken')).text(), 'Internal Server Error')
})

test('a custom 500 page must be static', async t => {
  const { root, page } = project(t)
  page('500.kiem', '<h1>Unavailable</h1>')
  page('500.page.ts', "export const render = 'request'")
  await assert.rejects(buildSite(root), error => error.diagnostic?.code === 'STATIC_ERROR_PAGE')
})

test('development still reports the failing loader when a custom 500 page exists', async t => {
  const { root, page } = project(t)
  page('500.kiem', '<h1>Unavailable</h1>')
  const vite = await createDevServer(root, 5173, true)
  vite.config.logger.error = () => {}
  try {
    const req = { method: 'GET', url: '/broken', socket: { localPort: 5173 },
      headers: { host: '127.0.0.1:5173', accept: 'application/json' } }
    const res = new PassThrough()
    res.setHeader = () => {}
    res.getHeader = () => undefined
    res.writeHead = status => {
      res.statusCode = status
      return res
    }
    vite.middlewares(req, res, error => res.destroy(error ?? new Error('Unhandled request')))
    const result = JSON.parse(await text(res))
    assert.equal(res.statusCode, 500)
    assert.equal(result.error.code, 'LOADER_FAILED')
    assert.equal(result.diagnostics[0].file, 'src/pages/broken.page.ts')
  } finally {
    await vite.close()
  }
})
