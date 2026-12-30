import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createApp } from '../lib/http.js'
import { formatWhy } from '../lib/why.js'

// Exercise Vite's middleware with the same Web Requests used by the built adapters.
async function devFetch(server, request) {
  const url = new URL(request.url)
  const body = request.body ? [Buffer.from(await request.arrayBuffer())] : []
  const req = Object.assign(Readable.from(body, { objectMode: false }), {
    url: url.pathname + url.search, method: request.method,
    socket: { localAddress: url.hostname, localPort: Number(url.port) },
    headers: { host: url.host, ...Object.fromEntries(request.headers),
      ...(body.length && { 'content-length': String(body[0].length) }) },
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
  server.middlewares(req, res, error => res.destroy(error ?? new Error('Unhandled ' + req.url)))
  return new Response(await text(res) || null, { status: res.statusCode, headers })
}

async function exercise(run, dev = false) {
  const origin = dev ? 'http://127.0.0.1:4321' : 'https://blog.example'
  const send = (path, method = 'GET', body) => run(new Request(new URL(path, origin), {
    method, body, headers: { origin, accept: 'text/html' },
  }))
  const post = (path, body) => send(path, 'POST', body)
  const api = '/api/signup/'
  for (const [path, status, match] of [
    ['/', 200, /href="\/signup\/"/],
    ['/signup/', 200, /Email address/],
    ['/missing/', 404, /Article missing/],
    ['/status/', 202, /^Open$/],
  ]) {
    const get = await send(path)
    assert.equal(get.status, status, path)
    assert.match(get.headers.get('content-type'), path === '/status/' ? /text\/plain/ : /text\/html/)
    const body = await get.text()
    assert.match(body, match)
    assert.equal(body.includes('/@vite/client'), dev && path !== '/status/')
    const head = await send(path, 'HEAD')
    assert.equal(head.status, status, path)
    assert.equal(head.headers.get('content-type'), get.headers.get('content-type'))
    assert.equal(await head.text(), '')
  }
  for (const [path, method, allow] of [
    ['/signup/', 'DELETE', 'GET, HEAD, POST'], ['/', 'POST', 'GET, HEAD'],
    [api, 'GET', 'POST'], [api, 'HEAD', 'POST'], [api, 'PUT', 'POST'],
  ]) {
    const denied = await send(path, method)
    assert.equal(denied.status, 405)
    assert.equal(denied.headers.get('allow'), allow)
    assert.equal(await denied.text(), method === 'HEAD' ? '' : 'Method Not Allowed')
  }

  // No scripts run. Use the actual forms, including the replacement sent with 422.
  const signup = origin + '/signup/'
  const first = new JSDOM(await (await send(signup)).text(), { url: signup }).window
  const form = first.document.querySelector('form')
  assert.equal(form.method, 'post')
  assert.equal(form.action, signup)
  assert.ok(!form.checkValidity())
  form.elements.email.value = 'sam@example'
  assert.ok(form.checkValidity(), 'a single-label domain reaches server validation')
  const invalid = await post(form.action, new URLSearchParams(new first.FormData(form)))
  assert.equal(invalid.status, 422)
  assert.match(invalid.headers.get('content-type'), /text\/html/)
  assert.match(invalid.headers.get('cache-control'), /no-store/)
  const retry = new JSDOM(await invalid.text(), { url: signup }).window
  const doc = retry.document
  assert.equal(doc.scripts.length, 0)
  assert.match(doc.title, /Check your email/)
  const input = doc.querySelector('input[name=email]')
  assert.equal(input.value, 'sam@example')
  assert.equal(input.labels[0].textContent, form.elements.email.labels[0].textContent)
  assert.equal(input.autocomplete, 'email')
  assert.ok(input.required && input.type === 'email')
  assert.equal(input.getAttribute('aria-invalid'), 'true')
  const error = doc.getElementById(input.getAttribute('aria-describedby'))
  assert.match(error.textContent, /sam@example.org/)
  assert.equal(error.querySelector('a').hash, '#' + input.id)
  assert.equal(input.form.method, form.method)
  assert.equal(input.form.action, form.action)
  input.value = 'sam+blog@example.org'
  assert.ok(input.form.checkValidity())
  const fields = new retry.FormData(input.form)
  const result = await post(input.form.action, new URLSearchParams(fields))
  assert.equal(result.status, 303)
  assert.equal(result.headers.get('location'), '/thanks/')
  assert.equal(await result.text(), '')
  const next = await send(result.headers.get('location'))
  assert.equal(next.status, 200)
  assert.match(await next.text(), /Address accepted/)

  const multipart = new FormData()
  for (const [key, value] of fields) multipart.append(key, value)
  for (const body of [new URLSearchParams(fields), multipart]) {
    const response = await post(api, body)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /application\/json/)
    assert.deepEqual(await response.json(), { ok: true })
  }
  first.close()
  retry.close()

  const quoted = 'a&b"><b>oops</b>'
  for (const [body, retained] of [
    [new URLSearchParams({ email: quoted }), quoted],
    [new URLSearchParams('email=a@b.co&email=c@d.co'), ''],
    [new URLSearchParams({ email: 'a'.repeat(255) }), ''],
    ['not form data', ''],
  ]) {
    const bad = await post('/signup/', body)
    assert.equal(bad.status, 422)
    const page = JSDOM.fragment(await bad.text())
    assert.equal(page.querySelector('input').value, retained)
    assert.equal(page.querySelector('b'), null)
    const json = await post(api, body)
    assert.equal(json.status, 422)
    assert.deepEqual(await json.json(), { ok: false, field: 'email' })
  }

  const failure = await send('/status/?fail')
  assert.equal(failure.status, 500)
  if (dev) assert.match(await failure.text(), /LOADER_FAILED/)
  else assert.equal(await failure.text(), 'Internal Server Error')
}

test('the native signup, correction and JSON paths work in dev, Node and a Worker with local assets', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-forms-'))
  // Vite or a Chrome child can finish a cache write during recursive cleanup.
  t.after(() => rmSync(root, { force: true, recursive: true, maxRetries: 5 }))
  for (const file of ['src', 'kiem.config.json'])
    cpSync(new URL('../examples/forms/' + file, import.meta.url), join(root, file), { recursive: true })

  // Keep the failure probes out of the public example.
  const pages = join(root, 'src/pages')
  writeFileSync(join(pages, '404.kiem'), '<h1>Article missing</h1>')
  writeFileSync(join(pages, 'status.kiem'), '<h1>Unexpected fallback</h1>')
  writeFileSync(join(pages, 'status.page.ts'), `
    export const render = 'request'
    export function load({ request }) {
      if (new URL(request.url).searchParams.has('fail')) throw Error('Unavailable')
      return new Response('Open', { status: 202, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    }`)
  const reports = await buildSite(root)
  for (const path of ['/', '/signup', '/thanks']) {
    const report = reports.find(route => route.path === path)
    assert.equal(report.mode, 'static')
    assert.equal(report.jsBytes, 0)
  }
  const why = formatWhy(reports.filter(route => route.path === '/signup'), { server: true })
  assert.match(why, /static \+ POST/)
  assert.match(why, /src\/pages\/signup\.page\.ts/)

  const dev = await createDevServer(root, 4321, true)
  try {
    dev.config.logger.error = () => {}
    await exercise(request => devFetch(dev, request), true)
  } finally {
    await dev.close()
  }
  const client = join(root, 'dist/client')
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler, createApp: nodeApp } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
  await exercise(nodeApp(client, handler))
  await exercise(request => worker.fetch(request, env))

  if (process.env.GITHUB_ACTIONS && process.platform === 'linux' && process.versions.node.startsWith('24.')
    && !globalThis.Bun && !globalThis.Deno) {
    const { checkSignupKeyboard } = await import('./fixtures/signup-chrome.mjs')
    await checkSignupKeyboard(root, client, handler)
    t.diagnostic('Chrome verified keyboard correction, the accessibility tree and the no-JS redirect')
  }
})
