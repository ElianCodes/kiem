// Reuse this workspace's pinned Wrangler for a local replay of the bindings
// guide. Neither the framework nor a generated site needs a Wrangler dependency.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { unstable_dev } from 'wrangler'
import { buildSite } from '../../../lib/build.js'

test('the generated Worker uses local assets, KV and waitUntil in Wrangler', { timeout: 60000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-local-kv-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const file of ['src', 'bindings/src', 'bindings/kiem.config.json'])
    cpSync(new URL('../../../examples/forms/' + file, import.meta.url), join(root, file.replace('bindings/', '')), { recursive: true })
  writeFileSync(join(root, 'src/pages/404.kiem'), '<h1>No such article</h1>')
  await buildSite(root)
  const dist = join(root, 'dist')
  const worker = await unstable_dev(join(dist, 'worker.mjs'), {
    config: join(dist, 'wrangler.jsonc'), ip: '127.0.0.1', port: 0,
    local: true, persist: false, logLevel: 'error',
    experimental: { disableExperimentalWarning: true, watch: false, showInteractiveDevSession: false },
  })
  try {
    const send = (path, email) => fetch('http://127.0.0.1:' + worker.port + path, {
      redirect: 'manual', signal: AbortSignal.timeout(5000),
      ...(email && { method: 'POST', body: new URLSearchParams({ email }) }),
    })
    const status = async () => {
      const result = await send('/api/signup/')
      assert.equal(result.status, 200)
      return result.json()
    }
    const form = await send('/signup/')
    assert.equal(form.status, 200)
    assert.match(await form.text(), /name="email"/)
    const missing = await send('/missing/')
    assert.equal(missing.status, 404)
    assert.match(await missing.text(), /No such article/)
    assert.equal((await send('/signup/', 'invalid')).status, 422)
    assert.deepEqual(await status(), { pending: false, recorded: false })
    const signup = await send('/signup/', 'reader@example.test')
    assert.equal(signup.status, 303)
    assert.equal(signup.headers.get('location'), '/thanks/')
    assert.equal((await send('/thanks/')).status, 200)
    const duplicate = await send('/api/signup/', 'reader@example.test')
    assert.equal(duplicate.status, 200)
    assert.deepEqual(await duplicate.json(), { ok: true })
    let result = await status()
    for (let i = 0; i < 50 && !result.recorded; i++) {
      await delay(100)
      result = await status()
    }
    assert.deepEqual(result, { pending: true, recorded: true })
  } finally {
    await worker.stop()
  }
})
