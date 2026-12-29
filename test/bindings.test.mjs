import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { analyze, buildSite } from '../lib/build.js'
import { files } from '../lib/route-files.js'
import { readConfig } from '../lib/scaffold.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-bindings-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const dist = join(root, 'dist')
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  const load = file => import(pathToFileURL(join(dist, file)).href)
  const config = value => writeFileSync(join(root, 'kiem.config.json'), JSON.stringify(value))
  return { root, dist, pages, load, config }
}

test('the signup action and API share an injected store and only write fixed sample data', async t => {
  const { root, dist, load } = project(t)
  for (const file of ['src', 'bindings/src', 'bindings/kiem.config.json'])
    cpSync(new URL('../examples/forms/' + file, import.meta.url), join(root, file.replace('bindings/', '')), { recursive: true })
  await buildSite(root)
  const { handler } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const sample = 'reader@example.test'
  const post = (path, email = sample) => new Request('https://kiem.test' + path, {
    method: 'POST', body: new URLSearchParams({ email }),
  })
  const status = () => new Request('https://kiem.test/api/signup/')
  for (const run of [handler, request => worker.fetch(request, { OTHER: 'private-marker' })]) {
    for (const req of [post('/signup/'), post('/api/signup/'), status()]) {
      const response = await run(req)
      assert.equal(response.status, 503)
      const message = await response.text()
      assert.match(message, /Bind SIGNUPS/)
      assert.doesNotMatch(message, /private-marker/)
    }
  }
  for (const edge of [false, true]) {
    const writes = []
    const values = new Map()
    const env = {
      SIGNUPS: {
        async get(key) { return values.get(key) ?? null },
        async put(key, value) { writes.push(key); values.set(key, value) },
      },
    }
    const tasks = []
    const run = request => edge
      ? worker.fetch(request, env, { waitUntil(task) { tasks.push(task) } })
      : handler(request, env)
    assert.equal((await run(post('/signup/', 'someone@example.org'))).status, 422)
    assert.deepEqual(writes, [])
    const form = await run(post('/signup/'))
    assert.equal(form.status, 303)
    assert.equal(form.headers.get('location'), '/thanks/')
    assert.equal(values.get(sample), 'pending')
    assert.deepEqual(await (await run(post('/api/signup/'))).json(), { ok: true })
    assert.equal(tasks.length, edge ? 1 : 0)
    await Promise.all(tasks)
    assert.deepEqual(writes, edge ? [sample, 'demo-receipt'] : [sample])
    assert.deepEqual(await (await run(status())).json(), { pending: true, recorded: edge })
  }
  const client = join(dist, 'client')
  for (const file of files(client)) {
    assert.doesNotMatch(readFileSync(join(client, file), 'utf8'),
      /SIGNUPS|reader@example\.test|demo-receipt|00000000000000000000000000000000/)
  }
})

test('the Worker forwards its own execution context to a loader, action and API', async t => {
  const { root, pages, config, load } = project(t)
  config({ cloudflare: true, node: true })
  writeFileSync(join(pages, 'index.kiem'), '<h1>Home</h1>')
  writeFileSync(join(pages, 'index.page.ts'), `
    export function load(ctx) {
      if ('executionContext' in ctx || 'env' in ctx) throw new Error('Static loader received runtime bindings')
      return {}
    }`)
  writeFileSync(join(pages, 'note.kiem'), '<h1>Note</h1>')
  const handler = `
    export function POST({ env, executionContext, request }) {
      executionContext?.waitUntil(Promise.resolve(request.method + ' ' + env.LABEL))
      return Response.json({ worker: !!executionContext, label: env.LABEL })
    }`
  writeFileSync(join(pages, 'note.page.ts'), handler + "\nexport const render = 'request'; export const load = POST")
  mkdirSync(join(pages, 'api'))
  writeFileSync(join(pages, 'api/note.ts'), handler)
  await buildSite(root)
  const { default: worker } = await load('worker.mjs')
  const { handler: node } = await load('server/entry.mjs')
  await Promise.all([['/note', 'GET'], ['/note', 'POST'], ['/api/note', 'POST']].map(async ([path, method]) => {
    const request = new Request('https://kiem.test' + path, { method })
    const ctx = { tasks: [], waitUntil(promise) { this.tasks.push(promise) } }
    const result = await worker.fetch(request, { LABEL: path }, ctx)
    assert.deepEqual(await result.json(), { worker: true, label: path })
    assert.deepEqual(await Promise.all(ctx.tasks), [method + ' ' + path])
    assert.deepEqual(await (await node(request)).json(), { worker: false })
  }))
})

test('Worker resources survive rebuilds and cannot replace generated settings', async t => {
  const { root, dist, pages, config } = project(t)
  const kv = { binding: 'SIGNUPS', id: '00000000000000000000000000000000' }
  const fields = {
    kv_namespaces: [kv],
    d1_databases: [{ binding: 'DB', database_name: 'notes', database_id: '00000000-0000-0000-0000-000000000000' }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'uploads' }],
  }
  const set = cloudflareBindings => config({ cloudflare: true, cloudflareBindings })
  set(fields)
  assert.doesNotMatch(JSON.stringify(readConfig(root)), /SIGNUPS/)
  writeFileSync(join(pages, 'index.kiem'), '<h1>Page</h1>')
  const invalid = error => error.diagnostic?.code === 'INVALID_CLOUDFLARE_BINDINGS' &&
    error.diagnostic.file === 'kiem.config.json' && !JSON.stringify(error.diagnostic).includes('private-marker')
  await assert.rejects(buildSite(root), invalid)
  writeFileSync(join(pages, 'index.page.ts'), "export const render = 'request'")
  for (let i = 0; i < 2; i++) {
    await buildSite(root)
    const out = JSON.parse(readFileSync(join(dist, 'wrangler.jsonc'), 'utf8'))
    assert.equal(out.main, './worker.mjs')
    assert.equal(out.assets.binding, 'ASSETS')
    for (const [kind, declarations] of Object.entries(fields)) assert.deepEqual(out[kind], declarations)
  }
  for (const input of [
    null, [], { assets: {} }, { main: 'private-marker' }, { routes: [] }, { build: {} }, { vars: {} },
    { kv_namespaces: {} }, { kv_namespaces: [null] }, { kv_namespaces: [{ ...kv, binding: 'ASSETS' }] },
    { kv_namespaces: [{ ...kv, id: ' ' }] }, { kv_namespaces: [{ ...kv, remote: true }] },
    { ...fields, r2_buckets: [{ binding: 'SIGNUPS', bucket_name: 'private-marker' }] },
  ]) {
    set(input)
    assert.throws(() => readConfig(root), invalid)
  }
  await assert.rejects(analyze(root), invalid)
  await assert.rejects(buildSite(root), invalid)
  config({ cloudflareBindings: fields })
  assert.throws(() => readConfig(root), invalid)
})
