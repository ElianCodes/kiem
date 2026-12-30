import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { get } from 'node:http'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { createApp, createNodeServer, serve } from '../lib/http.js'

const request = (path, method = 'GET') => new Request('http://localhost' + path, { method })
const noRoute = async () => undefined

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'kiem-http-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'public')
  await mkdir(join(root, 'guide'), { recursive: true })
  await writeFile(join(root, 'index.html'), 'home')
  await writeFile(join(root, 'guide', 'index.html'), 'guide')
  await writeFile(join(root, 'hello world.css'), 'body {}')
  return root
}

test('serves index files and assets with MIME type and HEAD metadata', async (t) => {
  const app = createApp(await fixture(t), noRoute)
  assert.equal(await (await app(request('/'))).text(), 'home')
  for (const path of ['/guide', '/guide/', '/guide?x=1']) {
    assert.equal(await (await app(request(path))).text(), 'guide')
  }
  const response = await app(request('/hello%20world.css'))
  assert.match(response.headers.get('content-type'), /^text\/css/)
  assert.equal(await response.text(), 'body {}')
  const head = await app(request('/guide', 'HEAD'))
  assert.equal(head.status, 200)
  assert.equal(head.body, null)
  assert.equal(head.headers.get('content-length'), '5')
})

test('prioritizes the request handler, preserving status, headers and query strings', async (t) => {
  const app = createApp(
    await fixture(t),
    async (req) =>
      new Response(new URL(req.url).search, {
        status: 201,
        headers: { 'x-kiem': 'server' },
      }),
  )
  const res = await app(request('/?preview=yes'))
  assert.equal(res.status, 201)
  assert.equal(res.headers.get('x-kiem'), 'server')
  assert.equal(await res.text(), '?preview=yes')
  assert.equal((await app(request('/', 'HEAD'))).body, null)
  const rejected = await app(request('/', 'POST'))
  assert.equal(rejected.status, 405)
  assert.equal(rejected.headers.get('allow'), 'GET, HEAD')
})

test('handler failures do not expose internal messages', async (t) => {
  const app = createApp(await fixture(t), async () => {
    throw new Error('private data')
  })
  const res = await app(request('/'))
  assert.equal(res.status, 500)
  assert.equal(await res.text(), 'Internal Server Error')
})

test('keeps malformed and out-of-root requests away from private files', async (t) => {
  const root = await fixture(t)
  const app = createApp(root, noRoute)
  await writeFile(join(root, '..', 'private.txt'), 'private data')
  await writeFile(join(root, '.secret'), 'private data')
  for (const path of ['/unknown', '/.secret', '/%2e%2e%2fprivate.txt', '/..%5cprivate.txt', '/%00', '/%']) {
    assert.equal((await app(request(path))).status, 404, path)
  }
  if (process.platform !== 'win32') {
    await symlink('../private.txt', join(root, 'file.txt'))
    await mkdir(join(root, 'nested'))
    await symlink('../../private.txt', join(root, 'nested', 'index.html'))
    assert.equal((await app(request('/file.txt'))).status, 404)
    assert.equal((await app(request('/nested'))).status, 404)
  }
})

test('Node request adapter forwards safe headers, uses the socket origin and streams output', async (t) => {
  const server = createNodeServer(await fixture(t), async (req) => {
    if (new URL(req.url).pathname !== '/now') return undefined
    const body = [req.url, req.headers.get('host'), req.headers.get('x-demo')].join(' ')
    return new Response(body, {
      status: 201,
      headers: [
        ['set-cookie', 'a=1'],
        ['set-cookie', 'b=2'],
      ],
    })
  })
  async function send(url, method = 'GET') {
    const req = {
      url,
      method,
      socket: { localAddress: '127.0.0.1', localPort: 4321 },
      headers: { host: 'spoofed.invalid', 'x-demo': 'works' },
    }
    const res = new PassThrough()
    let status, headers
    res.writeHead = (code, values) => {
      status = code
      headers = values
      return res
    }
    server.emit('request', req, res)
    const body = await text(res)
    return { status, headers, body }
  }
  const result = await send('/now?t=5')
  assert.equal(result.body, 'http://127.0.0.1:4321/now?t=5 127.0.0.1:4321 works')
  assert.equal(result.status, 201)
  assert.deepEqual(result.headers['set-cookie'], ['a=1', 'b=2'])
  assert.equal((await send('/')).body, 'home')
  assert.equal((await send('/guide', 'HEAD')).body, '')
  assert.equal((await send('/now', 'TRACE')).status, 405)
  assert.equal((await send('//spoofed.invalid/path')).status, 400)
  assert.equal((await send('/%2e%2e/private.txt')).status, 400)
})

test('Node server uses the bound address and rejects conflicts', async (t) => {
  const root = await fixture(t)
  let server
  try {
    server = await serve(root, async (req) => new Response(req.url + ' ' + req.headers.get('x-demo')), 0)
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') {
      // Deno 2.9 counts a dynamic node:test skip as a pass. Keep the missing coverage visible.
      t.diagnostic(`SKIP: loopback sockets unavailable (${error.code})`)
      return t.skip('Loopback sockets unavailable')
    }
    throw error
  }
  t.after(() => server.close())
  const { port } = server.address()
  const origin = 'http://127.0.0.1:' + port
  const body = await new Promise((resolve, reject) => {
    get(origin + '/?ok', { headers: { Host: 'spoofed.invalid', 'x-demo': 'works' } }, (res) => {
      let text = ''
      res
        .setEncoding('utf8')
        .on('data', (chunk) => {
          text += chunk
        })
        .on('end', () => resolve(text))
    }).on('error', reject)
  })
  assert.equal(body, origin + '/?ok works')
  await assert.rejects(serve(root, noRoute, port), { code: 'EADDRINUSE' })
})

test('public discovery files reach preview without exposing other hidden entries', async t => {
  const { buildSite, analyze } = await import('../lib/build.js')
  const root = await mkdtemp(join(tmpdir(), 'kiem-discovery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['public/.well-known/acme-challenge', 'public/.hidden', 'public/nested/.well-known', 'src/pages/.well-known'])
    await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, 'src/pages/index.kiem'), '<a href="/.well-known/api-catalog">Catalog</a><a href="/note.md">Note</a>')
  await writeFile(join(root, 'src/pages/.well-known/skip.kiem'), 'hidden')
  const hidden = ['.env', '.hidden/file', '.well-known/.private', 'nested/.well-known/ignore']
  for (const file of hidden) await writeFile(join(root, 'public', file), 'hidden')
  const catalog = join(root, 'public/.well-known/api-catalog')
  await writeFile(join(root, 'public/note.md'), '# Café')
  await writeFile(join(root, 'public/.well-known/acme-challenge/token'), 'proof')
  const [before] = await analyze(root, { links: true })
  assert.ok(before.links.some(link => link.target === '/.well-known/api-catalog' && link.kind === 'broken'))
  await writeFile(catalog, '{"linkset":[]}')
  const [after] = await analyze(root, { links: true })
  assert.deepEqual(after.links.map(link => link.kind), ['file', 'file'])
  assert.deepEqual((await buildSite(root)).map(route => route.path), ['/'])
  const dir = join(root, 'dist/client')
  for (const path of hidden) {
    await assert.rejects(stat(join(dir, path)), { code: 'ENOENT' })
  }
  await writeFile(join(root, 'kiem.config.json'), '{"node":true}')
  await writeFile(join(root, 'src/pages/live.kiem'), '<h1>Live</h1>')
  await writeFile(join(root, 'src/pages/live.page.ts'), 'export const render = "request"')
  await buildSite(root)
  const node = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  // Keep the HTTP boundary intact even if a deploy copies extra hidden files.
  await mkdir(join(dir, 'nested/.well-known'), { recursive: true })
  await writeFile(join(dir, 'nested/.well-known/ignore'), 'hidden')
  for (const app of [createApp(dir, noRoute), node.createApp(dir, node.handler)]) {
    for (const path of [...hidden, '.well-known/missing'])
      assert.equal((await app(request('/' + path))).status, 404)
    assert.equal(await (await app(request('/.well-known/acme-challenge/token'))).text(), 'proof')
    for (const [path, type, body] of [
      ['/note.md', 'text/markdown; charset=utf-8', '# Café'],
      ['/.well-known/api-catalog', 'application/linkset+json', '{"linkset":[]}'],
    ]) {
      const response = await app(request(path))
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), type)
      assert.equal(await response.text(), body)
      const head = await app(request(path, 'HEAD'))
      assert.equal(head.status, 200)
      assert.equal(head.headers.get('content-type'), type)
      assert.equal(head.body, null)
    }
  }
})
