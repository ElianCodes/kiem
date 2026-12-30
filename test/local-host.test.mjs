import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createNodeServer } from '../lib/http.js'
import { listenHost, serverAddresses } from '../lib/local-host.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const page = '<form method="post"><input name="name"><button>Save</button></form><p>{{ url }}</p>'
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-local-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true}')
  writeFileSync(join(root, 'src/pages/index.kiem'), page)
  writeFileSync(join(root, 'src/pages/index.page.ts'), `
    export const render = 'request'
    export const load = ({ request }) => ({ url: request.url })
    export async function POST({ request }) {
      const form = await request.formData()
      return new Response(form.get('name') + ' ' + request.url + ' ' + request.headers.get('host'))
    }
  `)
  return root
}

test('host selection prints usable URLs for the active address family and assigned port', () => {
  const interfaces = () => ({
    lo: [{ address: '127.0.0.1', internal: true, family: 'IPv4' }],
    wifi: [{ address: '192.0.2.2', family: 'IPv4' }, { address: '2001:db8::1', family: 'IPv6' }],
    wired: [{ address: '192.0.2.3', family: 'IPv4' }, { address: '192.0.2.2', family: 'IPv4' }],
  })
  const wildcard = serverAddresses('dev', '0.0.0.0', interfaces)
  assert.match(wildcard.warning, /Other devices/)
  assert.deepEqual(wildcard.urls(54321), [
    'http://127.0.0.1:54321/', 'http://192.0.2.2:54321/', 'http://192.0.2.3:54321/',
  ])
  for (const [input, host] of [['localhost', '127.0.0.1'], ['192.0.2.2', '192.0.2.2'], ['2001:db8::1', '[2001:db8::1]']])
    assert.deepEqual(serverAddresses('preview', listenHost(input), interfaces).urls(4173), ['http://' + host + ':4173/'])
  const blocked = () => { throw Error('unavailable') }
  assert.equal(serverAddresses('dev', '127.0.0.1', blocked).warning, undefined)
  assert.match(serverAddresses('preview', '192.0.2.2', blocked).warning, /Other devices/)
  for (const command of ['dev', 'preview'])
    assert.throws(() => serverAddresses(command, '0.0.0.0', blocked), e => e.diagnostic.code === 'NETWORK_INTERFACES')
  for (const invalid of ['', 'example.test', '127.0.0.1:8080', 'http://192.0.2.2', '::', '::ffff:127.0.0.1'])
    assert.equal(listenHost(invalid), undefined)
})

test('only dev and preview accept a bare host or a single address', t => {
  const root = fixture(t)
  const run = (...args) => {
    const result = spawnSync(process.execPath, [bin, ...args, '--root', root], { encoding: 'utf8', timeout: 20000 })
    assert.ifError(result.error)
    assert.equal(result.status, 1)
    return result.stderr
  }
  // With no build, preview stops before listening.
  for (const flags of [['--host', '--port', '0'], ['--host=192.0.2.2'], ['--host', '::1']])
    assert.match(run('preview', ...flags), /Run kiem build before preview/)
  assert.match(run('build', '--host'), /--host is not valid/)
  assert.match(run('preview', '--host='), /Use --host once/)
  assert.match(run('preview', '--host', '--host', 'localhost'), /Use --host once/)
})

// Supply a synthetic accepted socket. No wildcard or LAN listener is opened.
async function send(dispatch, ip, method, extra) {
  const body = method === 'POST' ? 'name=Mint' : ''
  const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : [], { objectMode: false }), {
    url: '/?test=1', method, socket: { localAddress: ip, localPort: 4321 },
    headers: {
      host: ip + ':4321', origin: 'http://' + ip + ':4321',
      forwarded: 'host=other.invalid', 'x-forwarded-host': 'other.invalid',
      ...(body && { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(body.length) }), ...extra,
    },
  })
  const res = new PassThrough()
  const headers = new Headers()
  res.setHeader = (key, value) => headers.set(key, value)
  res.getHeader = key => headers.get(key)
  res.writeHead = status => { res.statusCode = status; return res }
  dispatch(req, res, error => res.destroy(error ?? new Error('Unhandled request')))
  return { body: await text(res), status: res.statusCode }
}

test('dev and preview use the accepted interface for request URLs and native form writes', async t => {
  const root = fixture(t)
  const dev = await createDevServer(root, 0, true, undefined, '0.0.0.0')
  t.after(() => dev.close())
  assert.equal(dev.config.server.host, '0.0.0.0')
  assert.notEqual(dev.config.server.allowedHosts, true)
  assert.notEqual(dev.config.server.cors, true)
  await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const preview = createNodeServer(join(root, 'dist/client'), handler, undefined, true)
  const ip = '192.0.2.2'
  for (const dispatch of [dev.middlewares, (req, res) => preview.emit('request', req, res)]) {
    const home = await send(dispatch, ip, 'GET')
    assert.equal(home.status, 200)
    assert.ok(home.body.includes('<p>http://192.0.2.2:4321/?test=1</p>'))
    assert.deepEqual(await send(dispatch, ip, 'POST'), { status: 200, body: 'Mint http://192.0.2.2:4321/?test=1 192.0.2.2:4321' })
    for (const host of ['localhost:4321', 'other.invalid:4321', ip + ':9999', '192.0.2.3:4321']) {
      assert.equal((await send(dispatch, ip, 'GET', { host })).status, 403)
      assert.equal((await send(dispatch, ip, 'POST', { host, origin: 'http://' + host })).status, 403)
    }
    for (const headers of [{ origin: 'http://192.0.2.3:4321' }, { origin: 'http://192.0.2.2:9999' }, { 'sec-fetch-site': 'cross-site' }])
      assert.equal((await send(dispatch, ip, 'POST', headers)).status, 403)
  }
})

test('default dev listens only on loopback and sends a reload on the page socket', async t => {
  const root = fixture(t)
  const dev = await createDevServer(root, 0)
  t.after(() => dev.close())
  await dev.listen()
  const { address, port } = dev.httpServer.address()
  assert.equal(address, '127.0.0.1')
  const url = new URL('http://' + address + ':' + port + '/')
  const html = await (await fetch(url)).text()
  assert.ok(html.includes('src="/@vite/client"'))
  assert.ok(html.includes('<p>' + url.href + '</p>'))
  const ws = new WebSocket('ws://' + url.host + '/?token=' + dev.config.webSocketToken, 'vite-hmr')
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('No live reload')), 15000)
      t.after(() => clearTimeout(timeout))
      ws.onerror = () => reject(new Error('WebSocket failed'))
      ws.onmessage = ({ data }) => {
        const message = JSON.parse(data)
        if (message.type === 'connected') writeFileSync(join(root, 'src/pages/index.kiem'), page + '<p>Edited</p>')
        if (message.type === 'full-reload' && message.path === '*') resolve()
      }
    })
    assert.ok((await (await fetch(url)).text()).includes('<p>Edited</p>'))
  } finally { ws.close() }
})
