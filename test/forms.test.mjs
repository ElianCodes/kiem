import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'

test('the published signup example works without JS on Node and Workers', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-forms-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const file of ['src', 'kiem.config.json'])
    cpSync(new URL('../examples/forms/' + file, import.meta.url), join(root, file), { recursive: true })

  const reports = await buildSite(root)
  for (const path of ['/', '/signup', '/thanks']) {
    const report = reports.find(route => route.path === path)
    assert.equal(report.mode, 'static')
    assert.equal(report.jsBytes, 0)
  }
  const client = join(root, 'dist/client')
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
  const origin = 'https://blog.example'
  for (const run of [createApp(client, handler), req => worker.fetch(req, env)]) {
    const page = await run(new Request(origin + '/signup/'))
    const dom = new JSDOM(await page.text(), { url: origin + '/signup/' })
    const form = dom.window.document.querySelector('form')
    assert.equal(form.method, 'post')
    assert.ok(!form.checkValidity())
    form.elements.email.value = 'sam+blog@example.org'
    assert.ok(form.checkValidity())
    const submit = (url, body) => run(new Request(url, { method: form.method, body, headers: { origin } }))
    const fields = new dom.window.FormData(form)
    const result = await submit(form.action, new URLSearchParams(fields))
    assert.equal(result.status, 303)
    assert.equal(result.headers.get('location'), '/thanks/')
    const next = await run(new Request(new URL(result.headers.get('location'), origin)))
    assert.match(await next.text(), /Address accepted/)
    const api = origin + '/api/signup/'
    const multipart = new FormData()
    for (const [key, value] of fields) multipart.append(key, value)
    assert.deepEqual(await (await submit(api, multipart)).json(), { ok: true })
    for (const bad of [new URLSearchParams({ email: 'oops' }), new URLSearchParams('email=a@b.co&email=c@d.co'), 'not form data']) {
      assert.equal((await submit(form.action, bad)).status, 422)
      const error = await submit(api, bad)
      assert.equal(error.status, 422)
      assert.deepEqual(await error.json(), { ok: false, field: 'email' })
    }
    dom.window.close()
  }
})
