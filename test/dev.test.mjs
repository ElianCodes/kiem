import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { createDevServer } from '../lib/dev.js'

// Exercise Vite's real middleware stack without opening a listening socket.
async function send(server, url, method = 'GET') {
  const req = {
    url,
    method,
    socket: { localPort: 4321 },
    headers: { host: '127.0.0.1:4321', accept: 'text/html', 'x-demo': 'Kiem' },
  }
  const res = new PassThrough()
  const headers = {}
  res.setHeader = (key, value) => {
    headers[key] = value
  }
  res.getHeader = (key) => headers[key]
  res.writeHead = (status, values) => {
    res.statusCode = status
    Object.assign(headers, values)
    return res
  }
  server.middlewares(req, res, (error) => {
    if (error) res.destroy(error)
    else res.writeHead(404).end()
  })
  const body = await text(res)
  return { status: res.statusCode, headers, body }
}

test('Vite serves components, public assets, and updated source in middleware mode', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kiem-dev-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['public', 'src/pages', 'src/components'])
    await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, 'public/file.txt'), 'public asset')
  await writeFile(join(root, 'src/pages/index.kiem'), '<h1>Home</h1><Counter />')
  await writeFile(
    join(root, 'src/components/Counter.kiem'),
    `<div data-state='{"n":0}'><button data-on-click="n++">Add one</button></div>`,
  )
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())

  const home = await send(server, '/')
  assert.equal(home.status, 200)
  assert.match(home.body, /src="\/@vite\/client"/)
  assert.match(home.body, /src="\/_kiem\/client.js"/)
  assert.match(home.body, /Add one/)
  const runtime = await send(server, '/_kiem/client.js')
  assert.match(runtime.headers['Content-Type'], /javascript/)
  assert.match(runtime.body, /data-on-click/)
  assert.equal((await send(server, '/file.txt')).body, 'public asset')
  assert.equal((await send(server, '/missing')).status, 404)
  assert.equal((await send(server, '/', 'HEAD')).body, '')
  await writeFile(join(root, 'src/pages/index.kiem'), '<h1>Edited</h1>')
  const edited = await send(server, '/')
  assert.match(edited.body, /<h1>Edited<\/h1>/)
  assert.doesNotMatch(edited.body, /_kiem\/client.js/)
})

test('Vite distinguishes generated paths from request routes with TypeScript loaders', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kiem-pages-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['cities', 'profile']) await mkdir(join(root, 'src/pages', dir), { recursive: true })
  await writeFile(join(root, 'kiem.config.json'), '{"node":true,"markdown":true}')
  await writeFile(join(root, 'src/pages/readme.md'), '# Markdown works')
  await writeFile(join(root, 'src/pages/cities/[city].html'), '<h1>{{ place }}</h1>')
  await writeFile(
    join(root, 'src/pages/cities/[city].page.ts'),
    `
    export const paths = () => [{ city: 'gent' }]
    export function load({ params, request }) {
      const place: string = params.city
      if (request) throw new Error('Static loaders should not get a request')
      return { place }
    }
  `,
  )
  await writeFile(join(root, 'src/pages/profile/[user].kiem'), '<h1>{{ name }} {{ query }} {{ header }}</h1>')
  await writeFile(
    join(root, 'src/pages/profile/[user].page.ts'),
    `
    export const render = 'request'
    export function load({ params, request }) {
      return {
        name: params.user,
        query: new URL(request.url).searchParams.get('label'),
        header: request.headers.get('x-demo'),
      }
    }
  `,
  )
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  assert.match((await send(server, '/cities/gent/')).body, /<h1>gent<\/h1>/)
  assert.equal((await send(server, '/cities/missing')).status, 404)
  assert.equal((await send(server, '/src/pages/profile/[user].page.ts?raw')).status, 404)
  assert.match((await send(server, '/profile/Elian?label=%3Chello%3E')).body, /Elian &lt;hello&gt; Kiem/)
  assert.match((await send(server, '/readme')).body, /<h1>Markdown works<\/h1>/)
})

test('Vite keeps a generated 404 slug separate from the missing page', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kiem-dev-slug-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const pages = join(root, 'src/pages')
  await mkdir(pages, { recursive: true })
  await writeFile(join(pages, '[slug].kiem'), '<h1>Article</h1>')
  await writeFile(join(pages, '[slug].page.ts'), "export const paths = () => [{ slug: '404' }]")
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  assert.equal((await send(server, '/404/')).status, 200)
  const missing = await send(server, '/missing/')
  assert.equal(missing.status, 404)
  assert.doesNotMatch(missing.body, /Article/)
})

test('moving an underscore page and API to drafts removes them after a rebuild', async t => {
  const { rename, readFile, access } = await import('node:fs/promises')
  const { spawnSync } = await import('node:child_process')
  const { pathToFileURL } = await import('node:url')
  const { buildSite } = await import('../lib/build.js')
  const { createApp } = await import('../lib/http.js')
  const root = await mkdtemp(join(tmpdir(), 'kiem-drafts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['src/pages/api', 'src/pages/_blog', 'drafts'])
    await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, 'kiem.config.json'), '{"site":"https://example.test","node":true}')
  const pages = join(root, 'src/pages')
  await writeFile(join(pages, 'post.kiem'), '<h1>Published</h1>')
  await writeFile(join(pages, '_public.kiem'), '<p>Intentional</p>')
  await writeFile(join(pages, '_blog/index.kiem'), '<p>UNPUBLISHED_MARKER</p>')
  await writeFile(join(pages, 'api/_preview.ts'), 'export function GET(){ return new Response("UNPUBLISHED_MARKER") }')
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  const dist = join(root, 'dist')
  const client = join(dist, 'client')
  for (const published of [true, false]) {
    if (!published) {
      await rename(join(pages, '_blog'), join(root, 'drafts/_blog'))
      await rename(join(pages, 'api/_preview.ts'), join(root, 'drafts/_preview.ts'))
    }
    const result = spawnSync(process.execPath, ['bin/kiem.mjs', 'routes', '--root', root, '--json'], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr + result.stdout)
    const { diagnostics, routes } = JSON.parse(result.stdout)
    assert.deepEqual(diagnostics.map(d => d.route).sort(), published ? ['/_blog', '/_public', '/api/_preview'] : ['/_public'])
    assert.ok(diagnostics.every(d => d.code === 'UNDERSCORE_ROUTE' && d.severity === 'warning'))
    await buildSite(root)
    const manifest = JSON.parse(await readFile(join(dist, 'kiem-manifest.json'), 'utf8'))
    assert.deepEqual(manifest.routes.map(r => r.path), routes.map(r => r.path))
    const sitemap = await readFile(join(client, 'sitemap.xml'), 'utf8')
    assert.equal(sitemap.includes('/_blog/'), published)
    assert.ok(sitemap.includes('/_public/') && sitemap.includes('/post/') && !sitemap.includes('/api/'))
    const entry = join(dist, 'server/entry.mjs')
    if (!published) {
      await assert.rejects(access(entry), { code: 'ENOENT' })
      await assert.rejects(access(join(client, '_blog/index.html')), { code: 'ENOENT' })
    }
    const handler = published ? (await import(pathToFileURL(entry).href)).handler : async () => undefined
    const preview = createApp(client, handler)
    for (const path of ['/_blog/', '/api/_preview', '/_public/', '/post/']) {
      const draft = path === '/_blog/' || path === '/api/_preview'
      const expected = draft && !published ? 404 : 200
      const dev = await send(server, path)
      const built = await preview(new Request('https://example.test' + path))
      assert.equal(dev.status, expected, 'dev ' + path)
      assert.equal(built.status, expected, 'preview ' + path)
      for (const body of [dev.body, await built.text()])
        assert.equal(body.includes('UNPUBLISHED_MARKER'), draft && published)
    }
  }
})

test('dev matches encoded aliases before Vite and notices config changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kiem-dev-redirects-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'src/pages'), { recursive: true })
  await writeFile(join(root, 'src/pages/new.kiem'), '<h1>New</h1>')
  const config = join(root, 'kiem.config.json')
  await writeFile(config, JSON.stringify({
    node: true, trailingSlash: 'never', redirects: [{ from: '/old%20page', to: '/new', status: 301 }],
  }))
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  const result = await send(server, '/old%20page/?v=1', 'HEAD')
  assert.equal(result.status, 301)
  assert.equal(result.headers.location, '/new?v=1')
  assert.equal(result.headers['cache-control'], 'no-store')
  assert.equal(result.body, '')
  assert.equal((await send(server, '/new/')).headers.location, '/new')
  await writeFile(config, '{}')
  assert.equal((await send(server, '/old%20page')).status, 404)
})

test('dev keeps translations and their review baselines private', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kiem-message-inputs-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  await mkdir(join(root, 'src/pages'), { recursive: true })
  await mkdir(join(root, 'src/locales'), { recursive: true })
  await writeFile(join(root, 'kiem.config.json'), '{"i18n":{"default":"en","locales":["en","fr"]}}')
  await writeFile(join(root, 'src/pages/index.kiem'), '<h1 data-i18n="home">Home</h1>')
  await writeFile(join(root, 'src/locales/fr.json'), '{"home":"Accueil","draft":"Private"}')
  await writeFile(join(root, 'src/locales/_messages.json'), '{}')
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  for (const file of ['fr.json', '_messages.json']) {
    const response = await send(server, '/src/locales/' + file)
    assert.equal(response.status, 404)
    assert.doesNotMatch(response.body, /Private/)
  }
  assert.equal((await send(server, '/')).status, 200)
})
