import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createApp, nodeRequest } from '../lib/http.js'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-endpoints-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, source) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  write('kiem.config.json', JSON.stringify({ node: true, cloudflare: true, markdown: true }))
  const page = (file, source) => write('src/pages/' + file, source)
  page('index.md', '# Blog')
  page('host.kiem', '<p>{{ host }}</p>')
  page('host.page.ts', `
    export const render = 'request'
    export function load({ env, headers }) {
      const host = env.HOST_LABEL ?? (Object.keys(env).length ? 'unexpected bindings' : 'local')
      headers.set('x-host', host)
      return { host }
    }
  `)
  page('signup.kiem', '<form method="post"><button>Submit</button></form>')
  page('signup.page.ts', `
    export function load(context) {
      if ('env' in context) throw new Error('Static loaders must not receive request bindings')
      return { secret: 'BUILD_TIME_ONLY' }
    }
    export async function POST({request}) {
      const form = await request.formData()
      if (!form.get('email')) return new Response('Email required', {status: 422})
      return new Response(null, {status: 303, headers: {location: '/thanks/'}})
    }
  `)
  page('api/list/[id].ts', `
    export async function POST({request, params, headers, env}) {
      const form = await request.formData()
      headers.set('x-list', params.id)
      return Response.json({ email: form.get('email'), host: env.HOST_LABEL ?? 'local' }, {status: 201})
    }
    export function GET({ request }) {
      return new Response(new URL(request.url).search, {headers: {'cache-control': 'public'}})
    }
  `)
  page('api/only.mjs', 'export const POST = () => new Response(null, {status: 204})')
  page('api/broken.js', 'export const POST = () => { throw new Error("secret") }')
  return { root, page, write }
}

const form = 'email=a%2Bb%40example.org'
const content = { 'content-type': 'application/x-www-form-urlencoded' }
async function exercise(send, host) {
  const page = await send('/host/')
  assert.equal(page.status, 200)
  assert.ok((await page.text()).includes('<p>' + host + '</p>'))
  const head = await send('/host/', 'HEAD')
  assert.equal(head.headers.get('x-host'), host)
  assert.equal(await head.text(), '')
  const url = '/api/list/news/'
  const post = await send(url, 'POST', form)
  assert.equal(post.status, 201)
  assert.equal(post.headers.get('x-list'), 'news')
  assert.match(post.headers.get('cache-control'), /no-store/)
  assert.deepEqual(await post.json(), { email: 'a+b@example.org', host })
  const get = await send(url + '?name=hello')
  assert.equal(await get.text(), '?name=hello')
  assert.equal(get.headers.get('cache-control'), 'public')
  assert.equal(await (await send(url, 'HEAD')).text(), '')
  const denied = await send('/api/only')
  assert.equal(denied.status, 405)
  assert.equal(denied.headers.get('allow'), 'POST')
  assert.equal((await send('/api/only', 'POST')).status, 204)
  assert.equal((await send(url, 'DELETE')).headers.get('allow'), 'GET, HEAD, POST')
  assert.equal((await send('/', 'POST')).status, 405)
  assert.match(await (await send('/')).text(), /<h1>Blog/)
  assert.match(await (await send('/signup')).text(), /<form method="post">/)
  const redirect = await send('/signup/', 'POST', form)
  assert.equal(redirect.status, 303)
  assert.equal(redirect.headers.get('location'), '/thanks/')
  assert.equal((await send('/signup', 'POST', 'email=')).status, 422)
  assert.equal((await send(url, 'POST', form, { origin: 'https://other.invalid' })).status, 403)
  assert.equal((await send(url, 'POST', 'a'.repeat(1024 * 1024 + 1))).status, 413)
}

test('Node and Worker keep GET static and dispatch form/API handlers with real Web requests', async t => {
  const { root } = fixture(t)
  const reports = await buildSite(root)
  const signup = reports.find(r => r.path === '/signup')
  assert.equal(signup.mode, 'static')
  assert.equal(signup.jsBytes, 0)
  assert.deepEqual(signup.methods, ['GET', 'HEAD', 'POST'])
  assert.deepEqual(reports.find(r => r.path === '/api/only').methods, ['POST'])
  const client = join(root, 'dist/client')
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const env = { HOST_LABEL: 'edge', ASSETS: { fetch: createApp(client, async () => undefined) } }
  assert.equal(JSON.parse(readFileSync(join(root, 'dist/wrangler.jsonc'), 'utf8')).assets.run_worker_first, true)
  for (const [run, host] of [[createApp(client, handler), 'local'], [req => worker.fetch(req, env), 'edge']]) {
    const send = (path, method = 'GET', body, headers = {}) => run(new Request('https://kiem.test' + path, {
      method, body, headers: { ...content, ...headers },
    }))
    await exercise(send, host)
    const error = await send('/api/broken', 'POST')
    assert.equal(error.status, 500)
    assert.doesNotMatch(await error.text(), /secret/)
  }
})

test('only an exact localhost alias on the bound loopback port changes the socket origin', () => {
  function origin(localAddress, host, port = 4321) {
    const url = 'http://' + (localAddress === '::1' ? '[::1]' : localAddress) + ':' + port
    const req = { url: '/signup/', method: 'GET', socket: { localAddress, localPort: port },
      headers: { host, 'x-forwarded-host': 'localhost:' + port } }
    const request = nodeRequest(req, url)
    assert.equal(request.headers.get('host'), new URL(request.url).host)
    return new URL(request.url).origin
  }
  assert.equal(origin('127.0.0.1', 'localhost:4321'), 'http://localhost:4321')
  assert.equal(origin('::1', 'localhost:4321'), 'http://localhost:4321')
  assert.equal(origin('127.0.0.1', 'localhost', 80), 'http://localhost')
  assert.equal(origin('192.0.2.1', 'localhost:4321'), 'http://192.0.2.1:4321')
  for (const host of ['localhost:8888', 'localhost', 'other.invalid:4321', 'localhost.example:4321'])
    assert.equal(origin('127.0.0.1', host), 'http://127.0.0.1:4321')
})

test('development middleware forwards request bodies and keeps endpoint source private', async t => {
  const { root } = fixture(t)
  const server = await createDevServer(root, 4321, true)
  t.after(() => server.close())
  async function send(url, method = 'GET', body, extra) {
    const req = Readable.from(body ? [Buffer.from(body)] : [], { objectMode: false })
    Object.assign(req, {
      url, method, socket: { localAddress: '127.0.0.1', localPort: 4321 }, headers: {
        ...content, ...(body && { 'transfer-encoding': 'chunked' }), ...extra,
      },
    })
    const res = new PassThrough()
    const headers = new Headers()
    res.setHeader = (key, value) => headers.set(key, value)
    res.getHeader = key => headers.get(key)
    res.writeHead = (status, values) => {
      res.statusCode = status
      for (const [key, value] of Object.entries(values ?? {})) headers.set(key, value)
      return res
    }
    server.middlewares(req, res, error => res.destroy(error ?? new Error('Unhandled ' + url)))
    const data = await text(res)
    return new Response(data || null, { status: res.statusCode, headers })
  }
  await exercise(send, 'local')
  const host = 'localhost:4321'
  assert.equal((await send('/signup/', 'POST', form, { host, origin: 'http://' + host })).status, 303)
  assert.equal((await send('/signup/', 'POST', form, { host, origin: 'http://localhost:4322' })).status, 403)
  assert.equal((await send('/signup/', 'POST', form, { host: 'other.invalid:4321', origin: 'http://other.invalid:4321' })).status, 403)
  assert.equal((await send('/src/pages/api/list/[id].ts?raw')).status, 404)
})

test('API modules require explicit handlers and a server adapter', async t => {
  const { root, page, write } = fixture(t)
  page('api/missing.ts', 'export const value = true')
  await assert.rejects(analyze(root), err => err.diagnostic.code === 'MISSING_HANDLER')
  page('api/missing.ts', 'export const POST = false')
  await assert.rejects(analyze(root), err => err.diagnostic.code === 'INVALID_HANDLER')
  write('kiem.config.json', '{"markdown":true}')
  await assert.rejects(analyze(root), err => err.diagnostic.code === 'MISSING_ADAPTER')
})

test('Node uses one public origin for the request URL, redirects and write checks', async t => {
  const { root, page, write } = fixture(t)
  const site = 'https://canonical.example.test'
  write('kiem.config.json', JSON.stringify({ node: true, cloudflare: true, markdown: true, site }))
  page('origin.kiem', '<p>{{ url }}</p>')
  page('origin.page.ts', `
    export const render = 'request'
    export function load({ request }) { return { url: request.url } }
    export function POST({ request }) { return Response.redirect(new URL('/thanks/', request.url), 303) }
  `)
  await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const { default: worker } = await import(pathToFileURL(join(root, 'dist/worker.mjs')).href)
  const { createNodeServer } = await import('../lib/http.js')
  const client = join(root, 'dist/client')
  const socket = 'http://127.0.0.1:4321'
  const proxy = 'https://preview.example.test:8443'
  const spoof = 'https://spoof.invalid'
  const forwarded = {
    host: 'localhost:4321', forwarded: 'host=spoof.invalid;proto=https',
    'x-forwarded-host': 'spoof.invalid', 'x-forwarded-proto': 'https',
  }
  async function send(publicOrigin, method, headers = {}) {
    let url
    const inspect = Object.assign(async request => {
      url = request.url
      assert.equal(request.headers.get('host'), new URL(url).host)
      return handler(request)
    }, { acceptsWrites: true })
    const server = createNodeServer(client, inspect, publicOrigin)
    const req = { method, url: '/origin/?q=two%20words', socket: { localAddress: '127.0.0.1', localPort: 4321 }, headers }
    const res = new PassThrough()
    res.writeHead = (status, values) => {
      res.statusCode = status
      res.headers = values
      return res
    }
    server.emit('request', req, res)
    const body = await text(res)
    return { status: res.statusCode, location: res.headers?.location, url, body }
  }
  for (const [setting, expected, headers] of [
    [undefined, socket, { ...forwarded, host: 'spoof.invalid' }],
    [proxy + '/', proxy, forwarded],
    ['http://example.test:4321', 'http://example.test:4321', forwarded],
  ]) {
    const get = await send(setting, 'GET', headers)
    assert.equal(get.status, 200)
    assert.equal(get.url, expected + '/origin/?q=two%20words')
    assert.ok(get.body.includes(get.url))
    const post = await send(setting, 'POST', { ...headers, origin: expected })
    assert.equal(post.status, 303)
    assert.equal(post.url, get.url)
    assert.equal(post.location, expected + '/thanks/')
    for (const extra of [{ origin: spoof }, { origin: site }, { origin: expected, 'sec-fetch-site': 'cross-site' }]) {
      const denied = await send(setting, 'POST', { ...headers, ...extra })
      assert.equal(denied.status, 403)
      assert.equal(denied.url, get.url)
    }
  }
  for (const origin of [proxy, site]) {
    const response = await worker.fetch(new Request(proxy + '/origin/', { method: 'POST', headers: { origin } }), {})
    assert.equal(response.status, origin === proxy ? 303 : 403)
  }
  for (const invalid of ['', 'null', 'https://example.test/sub', 'https://example.test?test', 'https://example.test#',
    'https://user:secret@example.test', 'https://example.test/..', 'file:///local', 'http:example.test'])
    assert.throws(() => createNodeServer(client, handler, invalid), /KIEM_ORIGIN must be an HTTP\(S\) origin/)
})
