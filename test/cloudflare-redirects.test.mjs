import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { assetRedirects, planRedirects, redirectConfig, redirectHandler } from '../lib/redirects.js'
import { fixture, verify } from '../scripts/cloudflare-redirects.mjs'

const origin = 'https://preview.invalid'
const revision = 'a'.repeat(40)
const options = { origin, expectOrigin: origin, mode: 'worker', revision }

test('a change in dispatch needs consent and explicit owner choices cannot be silently ignored', () => {
  const request = { mode: 'request', pattern: '/blog/[tag]', template: {}, loader: 'blog/[tag].page.ts' }
  const api = { mode: 'request', pattern: '/api/message', methods: ['POST'], loader: 'api/message.ts' }
  const config = { node: false, cloudflare: true, trailingSlash: 'never' }
  const choose = (routes, redirectsInWorker) =>
    planRedirects({ ...config, ...redirectConfig({ redirectsInWorker }) }, routes, [])
  assert.equal(choose([]).executor, 'cloudflare-assets')
  assert.equal(choose([], false).executor, 'cloudflare-assets')
  assert.throws(() => choose([], true), /no Cloudflare Worker/)
  assert.throws(() => choose([request]), /Worker invocations/)
  assert.throws(() => choose([request], false), /Worker invocations/)
  assert.equal(choose([request], true).executor, 'cloudflare-worker')
  assert.equal(choose([api]).executor, 'cloudflare-worker')
  assert.equal(choose([api], true).executor, 'cloudflare-worker')
  assert.throws(() => choose([api], false), e => e.diagnostic.code === 'REDIRECT_INVALID_POLICY')
})

test('asset limits count both spellings and protect an expanded source delegated to a host POST', () => {
  const page = { mode: 'static', paths: ['/home'], template: { file: 'home.kiem' } }
  const redirects = Array.from({ length: 1001 }, (_, i) => ({ from: '/old-' + i, to: '/home', status: 301 }))
  const config = { node: false, cloudflare: true, trailingSlash: 'never', redirects }
  const full = planRedirects(config, [page], [])
  assert.equal(full.rules.length, 2002)
  assert.throws(() => assetRedirects(full), e => e.diagnostic.code === 'REDIRECT_LIMIT')
  assert.ok(assetRedirects({ ...full, rules: full.rules.slice(0, 2000) }))
  assert.throws(() => planRedirects({ ...config, hostActions: ['/old-0/'] }, [page], []),
    e => e.diagnostic.code === 'REDIRECT_CONFLICT')
})

test('the preview origin and revision must match before the matrix or any POST', async () => {
  const calls = []
  const send = async (url, init) => {
    calls.push([url, init.method])
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'manual')
    return Response.json({ mode: 'worker', revision: 'b'.repeat(40) })
  }
  for (const extra of [
    { revision: 'bad' }, { local: true }, { expectOrigin: undefined }, { origin: 'https://other.invalid' },
    ...['http://plain.invalid', 'https://user@site.invalid', 'https://site.invalid/a', 'https://site.invalid?q']
      .map(value => ({ origin: value, expectOrigin: value })),
  ]) await assert.rejects(verify({ ...options, ...extra }, send))
  assert.equal(calls.length, 0)
  await assert.rejects(verify(options, send), /mismatch/)
  assert.deepEqual(calls, [[origin + '/kiem-redirect-probe.json', 'GET']])
})

for (const mode of ['static', 'control', 'worker']) {
  test(mode + ' fixture assigns one owner and preserves the custom 404', async t => {
    const scratch = mkdtempSync(join(tmpdir(), 'kiem-probe-'))
    t.after(() => rmSync(scratch, { recursive: true, force: true }))
    const root = join(scratch, mode)
    await fixture(root, mode, revision)
    const dist = join(root, 'dist')
    const read = path => readFileSync(join(dist, path), 'utf8')
    const plan = JSON.parse(read('kiem-manifest.json')).redirects
    const client = join(dist, 'client')
    const assets = createApp(client, async () => undefined)
    const nativeRules = mode !== 'worker'
    assert.equal(existsSync(join(client, '_redirects')), nativeRules)
    if (nativeRules) {
      // The unmodified static fixture owns all 17 entries in native assets.
      const lines = read('client/_redirects').trim().split('\n')
      assert.equal(new Set(lines).size, 17)
      if (mode === 'static') {
        const redirect = redirectHandler(plan)
        assert.equal((await redirect(new Request(origin + '/rss.xml', { method: 'POST' }))).status, 405)
      }
    }
    const worker = mode === 'static' ? null : (await import(pathToFileURL(join(dist, 'worker.mjs')).href)).default
    const dispatch = (url, init) => {
      const request = new Request(url, init)
      return worker ? worker.fetch(request, { ASSETS: { fetch: assets } }) : assets(request)
    }
    const missing = await dispatch(origin + '/absent-fixture-page')
    assert.equal(missing.status, 404)
    assert.match(await missing.text(), /Missing fixture page/)
    if (worker) {
      const post = await dispatch(origin + '/api/redirect-probe/', { method: 'POST', body: 'fixture' })
      assert.equal(post.status, 201)
      assert.equal(await post.text(), 'POST reached Kiem')
    }
    // A direct module call exercises Worker code only. CI checks the native router.
    if (mode !== 'worker') return
    const report = await verify(options, dispatch)
    assert.equal(report.passed, 104)
    assert.equal(report.extraHops, 0)
    assert.equal(report.aliasPost, 405)
    const manifest = read('kiem-manifest.json')
    const config = JSON.parse(readFileSync(join(root, 'kiem.config.json')))
    for (const [from, to, code] of [
      ['/api/redirect-probe/', '/blog.xml', 'CONFLICT'],
      ['/former', '/api/redirect-probe', 'UNSUPPORTED'],
    ]) {
      const redirects = [...config.redirects, { from, to, status: 301 }]
      writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ ...config, redirects }))
      await assert.rejects(buildSite(root), e => e.diagnostic.code === 'REDIRECT_' + code)
      assert.equal(read('kiem-manifest.json'), manifest)
    }
  })
}

test('request-page redirects only enable Worker-first after an explicit opt-in', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'kiem-consent-'))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const root = join(scratch, 'site')
  await fixture(root, 'static', revision)
  const config = JSON.parse(readFileSync(join(root, 'kiem.config.json')))
  const write = (file, value) => writeFileSync(join(root, file), value)
  const read = file => readFileSync(join(root, 'dist', file), 'utf8')
  write('src/pages/live.kiem', '<p>Live</p>')
  write('src/pages/live.page.ts', "export const render = 'request'")
  write('kiem.config.json', '{"cloudflare":true}')
  await buildSite(root)
  const previous = read('wrangler.jsonc')
  assert.equal(JSON.parse(previous).assets.run_worker_first, undefined)
  for (const redirectsInWorker of [undefined, false]) {
    write('kiem.config.json', JSON.stringify({ ...config, redirectsInWorker }))
    await assert.rejects(buildSite(root), e => e.diagnostic.code === 'REDIRECT_UNSUPPORTED')
    assert.equal(read('wrangler.jsonc'), previous)
  }
  write('kiem.config.json', JSON.stringify({ ...config, redirectsInWorker: true }))
  await buildSite(root)
  assert.equal(JSON.parse(read('wrangler.jsonc')).assets.run_worker_first, true)
  assert.equal(JSON.parse(read('kiem-manifest.json')).redirects.executor, 'cloudflare-worker')
  assert.equal(existsSync(join(root, 'dist/client/_redirects')), false)
})
