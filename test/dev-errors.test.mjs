import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { JSDOM } from 'jsdom'
import { createDevServer } from '../lib/dev.js'

// Exercise the real Vite middleware, including content negotiation, without a socket.
async function fixture(t, template, loader) {
  const root = await mkdtemp(join(tmpdir(), 'kiem-dev-errors-'))
  const page = join(root, 'src/pages/blog.kiem')
  await mkdir(join(root, 'src/pages'), { recursive: true })
  await writeFile(page, template)
  await writeFile(join(root, '.env'), 'TOKEN=private-env-value')
  if (loader) {
    await writeFile(join(root, 'kiem.config.json'), '{"node":true}')
    await writeFile(join(root, 'src/pages/blog.page.ts'), loader)
  }
  const vite = await createDevServer(root, 5173, true)
  t.after(async () => {
    await vite.close()
    await rm(root, { force: true, recursive: true })
  })
  const logs = []
  vite.config.logger.error = (msg) => logs.push(msg)
  async function send(accept = 'text/html', method = 'GET') {
    const req = {
      method, url: '/blog/?token=private-query-value', socket: { localPort: 5173 },
      headers: { host: '127.0.0.1:5173', accept, authorization: 'Bearer private-header-value' },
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
    vite.middlewares(req, res, (error) => res.destroy(error ?? new Error('Unhandled request')))
    return { body: await text(res), status: res.statusCode, headers }
  }
  return { send, logs, page, root }
}

test('dev errors share a source frame and JSON with agents, escape markup and recover after editing', async (t) => {
  const { send, logs, page, root } = await fixture(t,
    '<main>\n  <h1>{{ missing }}</h1><!-- </pre><script>alert(1)</script> -->\n</main>',
  )
  const html = await send()
  assert.equal(html.status, 500)
  assert.match(html.headers.get('content-type'), /text\/html/)
  assert.equal(html.headers.get('cache-control'), 'no-store')
  assert.equal(html.headers.get('vary'), 'Accept')
  const dom = new JSDOM(html.body)
  const doc = dom.window.document
  assert.deepEqual([...doc.scripts].map((s) => s.getAttribute('src')), ['/@vite/client'])
  assert.match(doc.querySelector('article pre').textContent, /<h1>\{\{ missing \}\}<\/h1>/)
  assert.match(doc.querySelector('article pre').textContent, /\^/)
  assert.match(doc.querySelector('article h2').textContent, /missing/)
  const embedded = JSON.parse(doc.querySelector('details code').textContent)
  dom.window.close()

  const json = await send('application/json; charset=utf-8')
  assert.equal(json.status, 500)
  assert.match(json.headers.get('content-type'), /application\/json/)
  const payload = JSON.parse(json.body)
  assert.deepEqual(payload, embedded)
  assert.equal(payload.command, 'dev')
  assert.equal(payload.ok, false)
  assert.equal(payload.diagnosticsVersion, 1)
  const [diagnostic] = payload.diagnostics
  assert.equal(diagnostic.code, payload.error.code)
  assert.equal(diagnostic.file, 'src/pages/blog.kiem')
  assert.equal(diagnostic.line, 2)
  assert.equal(diagnostic.route, '/blog')
  assert.ok(diagnostic.hint)
  assert.ok(logs[0].includes(diagnostic.code))
  assert.ok(!html.body.includes(root))
  assert.doesNotMatch(html.body + json.body + logs.join(''), /private-\w+-value|node_modules|node:internal/)

  const head = await send('application/json', 'HEAD')
  assert.equal(head.status, 500)
  assert.equal(head.body, '')
  assert.equal(head.headers.get('content-type'), json.headers.get('content-type'))
  assert.match((await send('text/html, application/json;q=0')).headers.get('content-type'), /text\/html/)
  await writeFile(page, '<h1>Fixed</h1>')
  const fixed = await send()
  assert.equal(fixed.status, 200)
  assert.match(fixed.body, /<h1>Fixed<\/h1>/)
})

test('a failed loader cannot turn request data or arbitrary files into dev code frames', async (t) => {
  const { send, logs } = await fixture(t, '<p>Blog</p>', `
    export const render = 'request'
    export function load({ request }) {
      throw new Error('.env:1:1 ' + request.url + ' ' + request.headers.get('authorization'))
    }
  `)
  const html = await send()
  const json = await send('application/json')
  assert.equal(json.status, 500)
  const [d] = JSON.parse(json.body).diagnostics
  assert.equal(d.file, 'src/pages/blog.page.ts')
  assert.equal(d.route, '/blog')
  assert.doesNotMatch(html.body + json.body + logs.join(''), /private-\w+-value|node_modules|node:internal/)
})

test('dev diagnostics replace Vite’s duplicate raw loader evaluation error', async (t) => {
  const { send, logs } = await fixture(t, '<p>Blog</p>', 'throw new Error("private-module-value")')
  const json = await send('application/json')
  assert.equal(json.status, 500)
  const [d] = JSON.parse(json.body).diagnostics
  assert.equal(d.code, 'LOADER_IMPORT')
  assert.equal(d.file, 'src/pages/blog.page.ts')
  assert.equal(logs.length, 1)
  assert.doesNotMatch(json.body + logs.join(''), /private-\w+-value|node_modules|node:internal/)
})

test('independent source errors keep the route of each broken page', async (t) => {
  const { root, send } = await fixture(t, '<MissingBlog />')
  await writeFile(join(root, 'src/pages/about.kiem'), '<MissingAbout />')
  const { body } = await send()
  const dom = new JSDOM(body)
  const doc = dom.window.document
  assert.equal(doc.querySelectorAll('article').length, 2)
  const { diagnostics } = JSON.parse(doc.querySelector('details code').textContent)
  assert.deepEqual(diagnostics.map((d) => d.route).sort(), ['/about', '/blog'])
  dom.window.close()
})
