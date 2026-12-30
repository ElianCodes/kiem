import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Miniflare } from 'miniflare'
import { checkTarget, checkRevision, published } from '../scripts/promotion.mjs'
import { smoke } from '../scripts/smoke.mjs'

const read = file => readFileSync(file, 'utf8')
const config = JSON.parse(read('wrangler.jsonc'))

test('reject a stale retry, stray routes, bindings or a partially published release', async () => {
  checkTarget(config)
  for (const change of [{ name: 'other' }, { routes: [] }, { vars: {} }, { workers_dev: true }])
    assert.throws(() => checkTarget({ ...config, ...change }))
  assert.throws(() => checkRevision('a'.repeat(40), 'b'.repeat(40)), /Superseded/)
  const version = '0.0.1-alpha.5'
  const release = { tag_name: 'v' + version, draft: false, published_at: '2026-12-28' }
  await assert.rejects(published(version, async () => ({ ...release, draft: true })), /Unpublished/)
  const get = async url => {
    if (url.includes('github.com')) return release
    return { version, name: url.includes('create-kiem') ? 'create-kiem' : '@kiemlabs/kiem', dist: { integrity: 'fixture' } }
  }
  await assert.rejects(published(version, url => url.includes('create-kiem') ? {} : get(url)), /Missing package/)
  await published(version, get)
})

test('rehearse the public smoke and exercise the Worker limits', async t => {
  const target = JSON.parse(read('dist/ready/wrangler.jsonc'))
  assert.deepEqual(target, { ...config, main: 'worker.js', no_bundle: true })
  const manifest = { mainModule: 'worker.js', modules: {
    'worker.js': { type: 'esm', contents: read('dist/ready/worker.js') },
  } }
  const { namespace_id, simple } = target.ratelimits[0]
  const mf = new Miniflare({ workers: [{ config: { name: target.name, manifest,
    compatibilityDate: target.compatibility_date,
    env: { DOCS_LIMIT: { type: 'rate-limit', namespace: namespace_id, simple } },
  } }], host: '127.0.0.1', port: 0 })
  t.after(() => mf.dispose())
  const url = new URL('/mcp', await mf.ready)
  const revision = read('dist/ready/revision').trim()
  await smoke(url, revision)
  const send = body => fetch(url, { method: 'POST', body,
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' } })
  assert.equal((await send('a'.repeat(16385))).status, 413)
  const batch = Array.from({ length: 20 }, (_, id) => ({
    jsonrpc: '2.0', id, method: 'tools/call',
    params: { name: 'get_docs', arguments: { topic: 'guide' } },
  }))
  const large = await send(JSON.stringify(batch))
  assert.equal(large.status, 413)
  assert.equal(await large.text(), '')
  // Miniflare resets the bucket at a wall-clock boundary. Count a full
  // window of requests even when this test starts just before that reset.
  const windowId = () => Math.floor(Date.now() / (simple.period * 1000))
  const first = windowId()
  let bucket = first
  let response
  for (let count = 0; count <= simple.limit; count++) {
    response = await send('{')
    await response.arrayBuffer()
    if (response.status === 429) break
    assert.equal(response.status, 400)
    const current = windowId()
    if (current !== bucket) {
      assert.equal(current, first + 1, 'Expected at most one rate-limit window rollover')
      bucket = current
      count = -1 // Discard the request that may have overlapped the boundary.
    }
  }
  assert.equal(response.status, 429)
  assert.equal(response.headers.get('retry-after'), '60')
  assert.equal(response.headers.get('x-kiem-revision'), revision)
})
