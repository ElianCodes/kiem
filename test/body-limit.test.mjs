import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { requestBodyLimit, runEndpoint } from '../lib/endpoint.js'
import { serve } from '../lib/http.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-limit-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages/api'), { recursive: true })
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true,"cloudflare":true}')
  return { root, page: (file, source) => writeFileSync(join(root, 'src/pages', file), source) }
}

test('bodyLimit requires a positive safe integer on actions and API modules', async t => {
  const validate = mod => requestBodyLimit(mod, 'src/pages/api/image.ts', '/api/image')
  assert.equal(validate({}), undefined)
  assert.equal(validate({ bodyLimit: 1 }), 1)
  for (const bodyLimit of [undefined, null, false, '1024', 0, -1, 0.5, NaN, Infinity, 2 ** 53, 1n, {}, []])
    assert.throws(() => validate({ bodyLimit }), e => e.diagnostic.code === 'INVALID_BODY_LIMIT')
  for (const [file, route] of [['image.page.ts', '/image'], ['api/image.ts', '/api/image']]) {
    const { root, page } = project(t)
    page('image.kiem', '<p>Photo</p>')
    page(file, 'export const bodyLimit = "2 MB"; export function POST() {}')
    await assert.rejects(analyze(root), error => {
      const d = error.diagnostic
      assert.deepEqual([d.code, d.phase, d.file, d.route], ['INVALID_BODY_LIMIT', 'loader', 'src/pages/' + file, route])
      assert.match(d.hint, /export const bodyLimit/)
      return true
    })
  }
})

test('an oversized declaration or actual stream rejects before any handler side effects', async () => {
  let calls = 0
  const route = { pattern: '/api/image', methods: ['POST'], bodyLimit: 3 }
  const mod = { POST() { calls++; return new Response('ok') } }
  const send = request => runEndpoint(route, mod, {}, request)
  const url = 'https://kiem.test/api/image/'
  const large = new Request(url, { method: 'POST', headers: { 'content-length': '4' }, body: 'x' })
  assert.equal((await send(large)).status, 413)
  assert.equal(large.bodyUsed, false)
  const understated = new Request(url, { method: 'POST', headers: { 'content-length': '1' }, body: '🌱' })
  assert.equal((await send(understated)).status, 413)
  let reads = 0
  const body = new ReadableStream({
    pull(controller) {
      if (++reads > 2) throw new Error('Already over the limit')
      controller.enqueue(new Uint8Array(2))
    },
  }, { highWaterMark: 0 })
  const stream = new Request(url, { method: 'POST', body, duplex: 'half' })
  assert.equal((await send(stream)).status, 413)
  assert.equal(reads, 2)
  assert.equal(calls, 0)
})

const mib = 1024 * 1024
const routes = [
  ['/signup/', 'POST', mib],
  ['/api/contact/', 'POST', mib],
  ['/photos/', 'POST', mib + 128],
  ['/api/images/one/', 'PUT', mib + 128],
  ['/feedback/', 'POST', 8],
]

async function matrix(send) {
  for (const [path, method, limit] of routes) {
    for (const declared of [true, false]) {
      for (const size of [limit - 1, limit, limit + 1]) {
        const bytes = new Uint8Array(size)
        const body = declared ? bytes : new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.subarray(0, -1))
            controller.enqueue(bytes.subarray(-1))
            controller.close()
          },
        })
        const headers = declared ? { 'content-length': String(size) } : {}
        const response = await send(path, { method, headers, body, duplex: 'half', signal: AbortSignal.timeout(10000) })
        const detail = [method, path, declared ? 'fixed' : 'stream', size].join(' ')
        assert.equal(response.status, size > limit ? 413 : 200, detail)
        assert.equal(await response.text(), size > limit ? 'Payload Too Large' : String(size), detail)
      }
    }
  }
}

test('action and API byte boundaries agree in dev, Node and the generated Worker', async t => {
  const { root, page } = project(t)
  const post = `export async function POST({ request }) {
    return new Response(String((await request.arrayBuffer()).byteLength))
  }`
  const large = 'export const bodyLimit = 1024 * 1024 + 128\n'
  for (const name of ['signup', 'photos', 'feedback']) page(name + '.kiem', '<p>Form</p>')
  page('signup.page.ts', post)
  page('photos.page.ts', large + post)
  page('feedback.page.ts', "export const render = 'request'\nexport const bodyLimit = 8\n" + post)
  page('api/contact.ts', post)
  mkdirSync(join(root, 'src/pages/api/images'))
  page('api/images/[id].ts', large + post.replace('POST', 'PUT'))
  await buildSite(root)
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { default: worker } = await load('worker.mjs')
  await matrix((path, init) => worker.fetch(new Request('https://kiem.test' + path, init), {}))
  if (globalThis.Deno || globalThis.Bun) return
  // Keep the connection pool alive between requests. A rejected upload must
  // not prevent the next request from being served on a healthy socket.
  const http = origin => matrix((path, init) => fetch(origin + path, init))
  const { handler } = await load('server/entry.mjs')
  const server = await serve(join(root, 'dist/client'), handler, 0)
  try {
    await http('http://127.0.0.1:' + server.address().port)
  } finally { server.close() }
  const dev = await createDevServer(root, 0)
  try {
    await dev.listen()
    await http('http://127.0.0.1:' + dev.httpServer.address().port)
  } finally { await dev.close() }
  if (process.env.KIEM_MINIFLARE_TOOLS) {
    const { workerd } = await import('../scripts/compatibility/routes/http.mjs')
    await workerd(root, process.env.KIEM_MINIFLARE_TOOLS, http)
  }
})
