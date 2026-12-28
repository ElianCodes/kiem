// CI requires real loopback sockets. A failed listen must fail the job.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { serve } from '../lib/http.js'

const root = mkdtempSync(join(tmpdir(), 'kiem-live-'))

async function exercise(server, mode) {
  const address = server.address()
  assert.ok(address && typeof address === 'object' && address.port > 0, mode + ' did not bind a port')
  const origin = 'http://127.0.0.1:' + address.port
  async function send(path, method = 'GET') {
    // Deno can keep the preview socket pooled while server.close() waits for it.
    const response = await fetch(origin + path, {
      method, headers: { connection: 'close' }, redirect: 'manual', signal: AbortSignal.timeout(10000),
    })
    const body = await response.text()
    assert.equal(response.status, 200, `${mode} ${method} ${path} returned ${response.status} · ${body.slice(0, 200)}`)
    return { body, headers: response.headers }
  }
  const home = await send('/')
  assert.match(home.body, /<h1>Live site<\/h1>/)
  assert.equal(home.body.includes('/@vite/client'), mode === 'dev')
  assert.equal((await send('/hello.txt')).body, 'Static asset')
  const path = '/hello?name=Eli%26an'
  const page = await send(path)
  assert.match(page.body, /<h1>Hello, Eli&amp;an!<\/h1>/)
  assert.equal(page.headers.get('x-method'), 'GET')
  const head = await send(path, 'HEAD')
  assert.equal(head.headers.get('x-method'), 'HEAD')
  assert.equal(head.headers.get('content-type'), page.headers.get('content-type'))
  assert.equal(head.body, '')
  console.log(`PASS ${mode} · ${origin} · static HTML, public asset, SSR and HEAD`)
}

async function dev() {
  const vite = await createDevServer(root, 0)
  try {
    await vite.listen()
    await exercise(vite.httpServer, 'dev')
  } finally {
    await vite.close()
  }
}

async function preview() {
  await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const server = await serve(join(root, 'dist/client'), handler, 0)
  try {
    await exercise(server, 'preview')
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

try {
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  mkdirSync(join(root, 'public'))
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true}')
  writeFileSync(join(root, 'public/hello.txt'), 'Static asset')
  writeFileSync(join(pages, 'index.kiem'), '<h1>Live site</h1>')
  writeFileSync(join(pages, 'hello.kiem'), '<h1>Hello, {{ name }}!</h1>')
  writeFileSync(join(pages, 'hello.page.ts'), `
    export const render = 'request'
    export function load({ request, headers }) {
      headers.set('x-method', request.method)
      return { name: new URL(request.url).searchParams.get('name') }
    }
  `)
  const failures = []
  for (const run of [dev, preview]) {
    try {
      await run()
    } catch (error) {
      failures.push(new Error(`${run.name} failed: ${error.message}`, { cause: error }))
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Kiem live HTTP checks failed')
} finally {
  rmSync(root, { recursive: true, force: true })
}
