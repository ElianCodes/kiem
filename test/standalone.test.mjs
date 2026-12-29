import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'

async function exercise(root, mode, signal) {
  const env = { ...process.env, HOST: '127.0.0.1', PORT: '0' }
  if (mode === 'idle') env.KIEM_ORIGIN = 'https://notes.example.test'
  else delete env.KIEM_ORIGIN
  if (mode === 'hang') env.KIEM_SHUTDOWN_TIMEOUT_MS = '500'
  else delete env.KIEM_SHUTDOWN_TIMEOUT_MS
  const child = spawn(process.execPath, ['dist/server.mjs'], {
    cwd: root, env, timeout: 10000, killSignal: 'SIGKILL',
  })
  const closed = once(child, 'close')
  const stderr = text(child.stderr)
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  try {
    const line = (await output.next()).value
    assert.match(line, /^Kiem running at http:\/\/127\.0\.0\.1:\d+$/)
    const origin = line.split(' ').pop()
    if (mode === 'idle') {
      // Exercise the configured public origin, then leave the socket idle.
      const post = from => fetch(origin + '/?save', {
        method: 'POST', headers: { Origin: from }, body: new URLSearchParams({ title: 'Draft' }),
      })
      const allowed = await post(env.KIEM_ORIGIN)
      assert.equal(allowed.status, 200)
      assert.equal(await allowed.text(), 'https://notes.example.test/?save')
      const rejected = await post('https://other.example.test')
      assert.equal(rejected.status, 403)
      await rejected.text()
    }
    let pending
    if (mode === 'slow' || mode === 'hang') {
      // Wait until the loader is active before sending a real process signal.
      pending = fetch(origin + '/?' + mode).then(async response => [response.status, await response.text()])
        .catch(error => error)
      assert.equal((await output.next()).value, 'started')
    }
    const start = performance.now()
    assert.ok(child.kill(signal))
    if (mode === 'hang') {
      assert.equal((await output.next()).value, 'draining')
      await assert.rejects(fetch(origin), error => error.cause?.code === 'ECONNREFUSED')
      assert.ok(child.kill('SIGINT'))
    }
    assert.deepEqual(await closed, [mode === 'hang' ? 1 : 0, null], mode)
    const elapsed = performance.now() - start
    assert.ok(elapsed < 4000, mode + ' took ' + elapsed + ' ms')
    if (mode === 'hang') {
      assert.ok(elapsed >= 475)
      assert.ok((await pending) instanceof Error)
      assert.match(await stderr, /shutdown timed out after 500 ms/)
    } else {
      if (mode === 'slow') assert.deepEqual(await pending, [200, 'done'])
      assert.equal(await stderr, '')
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await closed
  }
}

test('standalone Node server honors the public origin and drains requests within the shutdown deadline',
  { skip: !!globalThis.Deno || !!globalThis.Bun || process.platform === 'win32' }, async t => {
    const root = mkdtempSync(join(tmpdir(), 'kiem-shutdown-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(join(root, 'src/pages'), { recursive: true })
    writeFileSync(join(root, 'kiem.config.json'), '{"node":true}')
    writeFileSync(join(root, 'src/pages/index.kiem'), '<h1>Home</h1>')
    writeFileSync(join(root, 'src/pages/index.page.ts'), `
      export const render = 'request'
      export function POST({ request }) {
        return new Response(request.url)
      }
      export async function load({ request }) {
        const mode = new URL(request.url).search
        if (!mode) return new Response('ready')
        if (mode === '?hang') {
          process.once('SIGTERM', () => console.log('draining'))
          console.log('started')
          await new Promise(() => {})
        }
        console.log('started')
        await new Promise(resolve => setTimeout(resolve, 250))
        return new Response('done')
      }
    `)
    await buildSite(root)
    const invalid = spawnSync(process.execPath, ['dist/server.mjs'], {
      cwd: root, env: { ...process.env, PORT: '0', KIEM_SHUTDOWN_TIMEOUT_MS: '2147483648' },
      encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL',
    })
    assert.equal(invalid.status, 1)
    assert.match(invalid.stderr, /KIEM_SHUTDOWN_TIMEOUT_MS must be an integer/)

    const listeners = () => ['SIGINT', 'SIGTERM'].map(signal => process.listeners(signal))
    const before = listeners()
    const { serve, handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
    let server
    try {
      server = await serve(join(root, 'dist/client'), handler, 0)
    } catch (error) {
      if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Loopback sockets unavailable')
      throw error
    }
    try {
      assert.deepEqual(listeners(), before)
    } finally { server.close() }

    await exercise(root, 'empty', 'SIGTERM')
    await exercise(root, 'idle', 'SIGTERM')
    await exercise(root, 'slow', 'SIGTERM')
    await exercise(root, 'slow', 'SIGINT')
    await exercise(root, 'hang', 'SIGTERM')
  })
