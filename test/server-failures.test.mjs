import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { analyze, buildSite } from '../lib/build.js'
import { renderPage } from '../lib/route.js'
import { compile } from '../lib/template.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-failures-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true,"cloudflare":true}')
  function page(name, source) {
    const file = join(root, 'src/pages', name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }
  return { root, page }
}

async function adapters(root) {
  await buildSite(root)
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler, createApp } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  return [createApp(join(root, 'dist/client'), handler), request => worker.fetch(request, {})]
}

// Capture only the request under test. Builds may use the same console.
async function capture(send, path, method = 'GET') {
  const request = new Request('https://example.test' + path + '?key=private-query', {
    method, headers: { 'x-value': 'private-header' }, body: method === 'POST' ? 'private-body' : undefined,
  })
  const logs = []
  const original = console.error
  try {
    console.error = (...args) => logs.push(args)
    const response = await send(request)
    assert.doesNotMatch(JSON.stringify(logs), /private-|DB_DOWN|secret/)
    return { response, logs: logs.map(args => JSON.parse(args.join(' '))) }
  } finally {
    console.error = original
  }
}

for (const custom of [false, true]) {
  test('Node and Workers log one sanitized failure per request ' + (custom ? 'with' : 'without') + ' 500.kiem', async t => {
    const { root, page } = project(t)
    if (custom) page('500.kiem', '<p>Please try again</p>')
    const failure = `
      async function fail({ request }) {
        throw new Error(['DB_DOWN', request.url, request.headers.get('x-value'), await request.text()].join('\\n'))
      }`
    page('notes/[slug].kiem', '<h1>{{ title }}</h1>')
    page('notes/[slug].page.ts', `
      ${failure}
      export const render = 'request'
      export function load(ctx) {
        if (ctx.params.slug === 'render') return {}
        if (ctx.params.slug === 'structured') throw Object.assign(new Error('secret'), { stack: [] })
        if (ctx.params.slug === 'explicit') return new Response('Expected', { status: 500 })
        return fail(ctx)
      }
    `)
    page('join.kiem', '<form method="post"><button>Go</button></form>')
    page('join.page.ts', failure + '\nexport const POST = fail')
    page('api/[id].ts', failure + '\nexport const POST = fail')
    const built = await adapters(root)
    const plain = 'Internal Server Error'
    const html = custom ? readFileSync(join(root, 'dist/client/500.html'), 'utf8') : plain
    for (const send of built) {
      for (const [path, method, pattern, code, body] of [
        ['/notes/private-slug', 'GET', '/notes/[slug]', 'LOADER_FAILED', html],
        ['/notes/private-slug', 'HEAD', '/notes/[slug]', 'LOADER_FAILED', ''],
        ['/notes/render', 'GET', '/notes/[slug]', 'UNKNOWN_PROPERTY', html],
        ['/join/', 'POST', '/join', 'HANDLER_FAILED', plain],
        ['/api/private-id/', 'POST', '/api/[id]', 'HANDLER_FAILED', plain],
      ]) {
        const { response, logs } = await capture(send, path, method)
        assert.equal(response.status, 500)
        assert.equal(await response.text(), body)
        assert.equal(logs.length, 1, method + ' ' + pattern)
        const [log] = logs
        assert.equal(log.method, method)
        assert.equal(log.route, pattern)
        assert.equal(log.code, code)
        assert.match(log.stack, /\.m?js:\d+:\d+/)
      }
      const structured = await capture(send, '/notes/structured')
      assert.equal(structured.response.status, 500)
      assert.deepEqual(structured.logs.map(log => log.code), ['LOADER_FAILED'])
      const explicit = await capture(send, '/notes/explicit')
      assert.equal(await explicit.response.text(), 'Expected')
      assert.deepEqual(explicit.logs, [])
      const original = console.error
      try {
        console.error = () => { throw new Error('logger failed') }
        const res = await send(new Request('https://example.test/notes/broken'))
        assert.equal(res.status, 500)
        assert.equal(await res.text(), html)
      } finally {
        console.error = original
      }
    }
  })
}

const links = '<a data-each="item of items" data-bind-id="item.id" data-bind-href="item.url">{{ item.title }}</a>'
const rows = [
  { id: 'one', url: '/ok/', title: 'First' },
  { id: 'one', url: 'whatsapp://private-data', title: 'Second' },
  { id: 'one', url: 'java\nscript:private-data', title: 'Third' },
]

test('built pages keep valid records and report each omitted binding once per request', async t => {
  const { root, page } = project(t)
  page('links/[slug].kiem', links)
  page('links/[slug].page.ts', `
    export const render = 'request'
    export function load({ params }) {
      const items = ${JSON.stringify(rows)}
      return { items: params.slug === 'valid' ? items.slice(0, 1) : items }
    }
  `)
  page('form.kiem', '<form method="post" data-bind-action="url"></form>')
  page('form.page.ts', "export const render = 'request'; export const load = () => ({ url: 'javascript:private-data' })")
  page('literal.kiem', '<p id="one">A</p><p id="one">B</p>')
  page('literal.page.ts', "export const render = 'request'")
  for (const send of await adapters(root)) {
    for (const slug of ['valid', 'private-list', 'private-retry']) {
      const { response, logs } = await capture(send, '/links/' + slug)
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.match(html, /<a id="one" href="\/ok\/">First<\/a>/)
      assert.doesNotMatch(html, /private-|whatsapp|script:/i)
      if (slug === 'valid') assert.deepEqual(logs, [])
      else {
        assert.match(html, /<a>Second<\/a><a>Third<\/a>/)
        assert.deepEqual(logs.map(log => log.code).sort(), ['DUPLICATE_ID', 'UNSAFE_URL'])
        for (const log of logs) {
          assert.equal(log.recovery, 'omitted')
          assert.equal(log.route, '/links/[slug]')
          assert.equal(log.file, 'src/pages/links/[slug].kiem')
          assert.equal(log.line, 1)
          assert.equal(log.column, links.indexOf(log.code === 'UNSAFE_URL' ? 'item.url' : 'item.id') + 1)
        }
      }
    }
    for (const [path, code] of [['/form', 'UNSAFE_URL'], ['/literal', 'DUPLICATE_ID']]) {
      const { response, logs } = await capture(send, path)
      assert.equal(response.status, 500)
      assert.equal(await response.text(), 'Internal Server Error')
      assert.deepEqual(logs.map(log => log.code), [code])
    }
  }
})

test('development rendering, static checks and builds keep rejecting invalid records', async t => {
  const { root, page } = project(t)
  page('index.kiem', links)
  const template = compile(links, 'src/pages/index.kiem')
  for (const [second, code] of [
    [{ ...rows[1], url: '/ok/' }, 'DUPLICATE_ID'],
    [{ ...rows[1], id: 'two' }, 'UNSAFE_URL'],
  ]) {
    const items = [rows[0], second]
    page('index.page.ts', 'export const load = () => (' + JSON.stringify({ items }) + ')')
    const failure = error => error.diagnostic?.code === code
    await assert.rejects(analyze(root), failure)
    await assert.rejects(buildSite(root), failure)
    const route = { template, components: {}, pattern: '/', clientSources: [] }
    await assert.rejects(renderPage(route, { load: () => ({ items }) }, {}, '', new Request('https://example.test/')), failure)
  }
})
