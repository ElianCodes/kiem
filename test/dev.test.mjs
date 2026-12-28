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
