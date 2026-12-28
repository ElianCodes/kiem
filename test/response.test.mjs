import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createApp } from '../lib/http.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-responses-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const client = join(root, 'dist/client')
  const write = (file, contents) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), contents)
  }
  const config = (value) => write('kiem.config.json', JSON.stringify(value))
  const page = (file, contents) => write('src/pages/' + file, contents)
  const read = (file) => readFileSync(join(client, file), 'utf8')
  page('index.kiem', '<h1>Home</h1>')
  return { root, client, write, page, config, read }
}

function responses(t) {
  const fixture = project(t)
  const { config, page } = fixture
  config({ node: true, cloudflare: true })
  page('404.kiem', '<h1>Page missing</h1>')
  page('post/help.kiem', '<h1>Static help</h1>')
  page('post/[slug].kiem', '<p>{{ title }}</p>')
  page('post/[slug].page.ts', `
    export const render = 'request'
    export async function load({ params, request, headers }) {
      if (params.slug === 'old') return Response.redirect(new URL('/post/new/', request.url), 307)
      if (params.slug === 'gone') return new Response('Post missing', { status: 404 })
      if (params.slug === 'data') return Response.json({ slug: params.slug }, {
        status: 202, headers: { 'x-format': 'json' },
      })
      headers.set('x-post', params.slug)
      headers.set('cache-control', 'public, max-age=60')
      return { title: new URL(request.url).searchParams.get('title') }
    }
  `)
  return fixture
}

async function exercise(send, dev = false) {
  const html = await send('/post/new/?title=Code%20%26%20coffee')
  assert.equal(html.status, 200)
  assert.equal(html.headers.get('x-post'), 'new')
  assert.equal(html.headers.get('cache-control'), 'public, max-age=60')
  assert.match(html.headers.get('content-type'), /text\/html/)
  assert.match(html.body, /<p>Code &amp; coffee<\/p>/)
  assert.equal(html.body.includes('/@vite/client'), dev)
  assert.match((await send('/post/help')).body, /Static help/)

  const redirect = await send('/post/old')
  assert.equal(redirect.status, 307)
  assert.equal(new URL(redirect.headers.get('location')).pathname, '/post/new/')
  assert.equal(redirect.body, '')
  const json = await send('/post/data')
  assert.equal(json.status, 202)
  assert.match(json.headers.get('content-type'), /application\/json/)
  assert.equal(json.headers.get('x-format'), 'json')
  assert.deepEqual(JSON.parse(json.body), { slug: 'data' })

  // Keep the loader's response intact. Only an unmatched route gets the site's fallback.
  const gone = await send('/post/gone')
  assert.equal(gone.status, 404)
  assert.equal(gone.body, 'Post missing')
  const missing = await send('/nowhere')
  assert.equal(missing.status, 404)
  assert.match(missing.body, /<h1>Page missing<\/h1>/)
  for (const [url, get] of [
    ['/post/new/', html], ['/post/old', redirect], ['/post/data', json],
    ['/post/gone', gone], ['/nowhere', missing],
  ]) {
    const head = await send(url, 'HEAD')
    assert.equal(head.status, get.status, url)
    assert.equal(head.body, '', url)
    for (const name of ['content-type', 'location', 'x-format', 'x-post', 'cache-control'])
      assert.equal(head.headers.get(name), get.headers.get(name), url + ' ' + name)
  }
}

test('built Node and Worker adapters return HTML, redirects, JSON, 404 and HEAD consistently', async (t) => {
  const { root, client } = responses(t)
  await buildSite(root)
  assert.ok(existsSync(join(client, '404.html')))
  assert.ok(!existsSync(join(client, '404/index.html')))
  const load = (file) => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler, createApp: nodeApp } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
  for (const run of [nodeApp(client, handler), (req) => worker.fetch(req, env)]) {
    await exercise(async (url, method = 'GET') => {
      const response = await run(new Request('https://example.test' + url, { method }))
      return { status: response.status, headers: response.headers, body: await response.text() }
    })
  }
})

test('the Vite middleware preserves request responses and only transforms rendered HTML', async (t) => {
  const { root } = responses(t)
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  await exercise(async (url, method = 'GET') => {
    const req = {
      url, method, socket: { localPort: 4321 },
      headers: { host: '127.0.0.1:4321', accept: 'text/html' },
    }
    const res = new PassThrough()
    const headers = new Headers()
    res.setHeader = (key, value) => headers.set(key, value)
    res.getHeader = (key) => headers.get(key)
    res.writeHead = (status, values) => {
      res.statusCode = status
      for (const [key, value] of Object.entries(values ?? {})) headers.set(key, value)
      return res
    }
    server.middlewares(req, res, (error) => res.destroy(error ?? new Error('Unhandled ' + url)))
    const body = await text(res)
    return { status: res.statusCode, headers, body }
  }, true)
})

test('static loaders reject Response with the source file and required render mode', async (t) => {
  const { root, page } = project(t)
  page('index.page.ts', 'export function load() { return Response.json({ value: 1 }) }')
  await assert.rejects(buildSite(root), /index\.page\.ts.*Response.*render = "request"/)
})

test('site opts into a sitemap of concrete static URLs and respects user-supplied public files', async (t) => {
  const { root, client, page, config, read, write } = project(t)
  page('404.kiem', 'Missing')
  page('places/[city].kiem', '<h1>Place</h1>')
  page('places/[city].page.ts', "export const paths = () => [{city: 'Gent'}, {city: 'Liège'}]")
  page('profile.kiem', '<h1>Private</h1>')
  page('profile.page.ts', "export const render = 'request'")
  config({ node: true })
  await buildSite(root)
  assert.ok(!existsSync(join(client, 'sitemap.xml')))
  assert.ok(!existsSync(join(client, 'robots.txt')))

  config({ node: true, site: 'https://example.test/' })
  await buildSite(root)
  const xml = read('sitemap.xml')
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), [
    'https://example.test/', 'https://example.test/places/Gent/', 'https://example.test/places/Li%C3%A8ge/',
  ])
  assert.match(read('robots.txt'), /^Sitemap: https:\/\/example\.test\/sitemap\.xml$/m)
  write('public/sitemap.xml', '<urlset />')
  write('public/robots.txt', 'User-agent: *\nDisallow: /')
  await buildSite(root)
  assert.equal(read('sitemap.xml'), '<urlset />')
  assert.equal(read('robots.txt'), 'User-agent: *\nDisallow: /')
})

test('site must be an HTTP(S) origin', async (t) => {
  const { root, config } = project(t)
  for (const site of [
    '', null, true, 'example.test', 'ftp://example.test', 'https://example.test/page',
    'https://example.test/?q=1', 'https://example.test/#top', 'https://demo@example.test',
  ]) {
    config({ site })
    await assert.rejects(buildSite(root), /kiem\.config\.json.*site.*origin/, String(site))
  }
})
