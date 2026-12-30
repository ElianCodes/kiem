// Offline fixture creation, loopback CI checks, or an explicitly named disposable
// preview. This script never deploys, follows a redirect or loads credentials.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { buildFixture, probe } from './redirect-probe.mjs'

const marker = '/kiem-redirect-probe.json'
const localOrigin = 'http://127.0.0.1:8787'
const endpoint = '/api/redirect-probe'

function identity(mode, revision) {
  assert.ok(['static', 'control', 'worker'].includes(mode), 'Choose static, control or worker.')
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'Supply the full commit SHA.')
  return { mode, revision }
}

export async function fixture(root, mode, revision) {
  const label = identity(mode, revision)
  await buildFixture(root, 'cloudflare') // Refuses to merge with an existing directory.
  const read = file => readFileSync(join(root, file), 'utf8')
  const write = (file, data) => writeFileSync(join(root, file), data)
  const json = (file, data) => write(file, JSON.stringify(data, null, 2) + '\n')
  const config = JSON.parse(read('kiem.config.json'))
  const rules = read('dist/client/_redirects')
  json('public' + marker, label)
  if (mode !== 'static') {
    mkdirSync(join(root, 'src/pages/api'))
    write('src/pages' + endpoint + '.ts', `export async function POST({ request }) {
  if (await request.text() !== 'fixture') return new Response(null, { status: 400 })
  return new Response('POST reached Kiem', { status: 201 })
}
`)
  }
  if (mode === 'control') {
    // Experimental dispatch control only. Keep the same native asset table
    // and generate a Worker without Kiem's redirect handler.
    json('kiem.config.json', { cloudflare: true })
    write('public/_redirects', rules)
  }
  const { buildSite } = await import('../lib/build.js')
  await buildSite(root)
  const wrangler = JSON.parse(read('dist/wrangler.jsonc'))
  if (mode === 'control') {
    wrangler.assets.html_handling = 'drop-trailing-slash'
    wrangler.assets.run_worker_first = false
    json('dist/wrangler.jsonc', wrangler)
  }
  const { redirects } = JSON.parse(read('dist/kiem-manifest.json'))
  assert.equal(redirects?.executor, mode === 'control' ? undefined :
    mode === 'worker' ? 'cloudflare-worker' : 'cloudflare-assets')
  assert.deepEqual(Object.keys(wrangler).sort(), [
    'assets', 'compatibility_date', ...mode === 'static' ? [] : ['main'], 'name',
  ])
  assert.equal(wrangler.main, mode === 'static' ? undefined : './worker.mjs')
  assert.equal(!!wrangler.assets.run_worker_first, mode === 'worker')
  assert.equal(wrangler.assets.html_handling, 'drop-trailing-slash')
  assert.equal(wrangler.assets.not_found_handling, '404-page')
  assert.equal(existsSync(join(root, 'dist/client/_redirects')), mode !== 'worker')
  if (mode !== 'worker') assert.equal(read('dist/client/_redirects'), rules)
  assert.equal(config.redirects.length, 9)
  assert.equal(rules.trim().split('\n').length, 17)
  if (redirects) {
    const expected = redirects.rules.map(({ from, to, status }) => [from, to, status].join(' '))
    assert.equal(expected.join('\n') + '\n', rules)
  }
}

export async function verify({ mode, revision, origin, expectOrigin, local }, request = fetch) {
  const expected = identity(mode, revision)
  if (local) {
    assert.ok(!origin && !expectOrigin, 'Local checks only accept the fixed loopback origin.')
    origin = localOrigin
  } else {
    assert.ok(origin && origin === expectOrigin && URL.canParse(origin) &&
      origin.startsWith('https://') && new URL(origin).origin === origin,
    'Supply the exact authorized bare HTTPS origin separately with --expect-origin.')
  }
  const send = (path, method = 'GET') => request(origin + path, {
    method, redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(10000),
    ...(method === 'POST' && { body: 'fixture' }),
  })
  // Check a public, revision-specific marker before any matrix calls or POST.
  const response = await send(marker)
  assert.equal(response.status, 200, 'Fixture marker unavailable.')
  const actual = await response.json().catch(() => null)
  assert.ok(actual?.mode === expected.mode && actual?.revision === expected.revision,
    'Fixture mode or revision mismatch.')

  async function missing(method) {
    const res = await send('/absent-fixture-page', method)
    assert.equal(res.status, 404)
    assert.ok(!res.headers.has('location'))
    if (method === 'GET') assert.match(await res.text(), /Missing fixture page/)
    else assert.equal(res.body, null)
  }
  await missing('GET')
  const report = await probe({ target: 'cloudflare', origin, revision }, request)
  assert.equal(report.total, 104)
  assert.deepEqual(report.failures, [])
  assert.equal(report.passed, 104)
  await missing('HEAD')

  if (mode !== 'static') {
    for (const suffix of ['', '/']) {
      const post = await send(endpoint + suffix, 'POST')
      assert.equal(post.status, 201, 'The POST endpoint must remain reachable on both spellings.')
      assert.equal(await post.text(), 'POST reached Kiem')
    }
  }
  const alias = await send('/rss.xml', 'POST')
  if (mode === 'worker') {
    assert.equal(alias.status, 405)
    assert.equal(alias.headers.get('allow'), 'GET, HEAD')
  } else {
    // Assets can redirect a POST before the application sees it.
    assert.ok([301, 405].includes(alias.status), 'Unexpected native POST handling.')
  }
  if (alias.status === 301)
    assert.ok(new URL(alias.headers.get('location'), origin).href === origin + '/blog.xml')
  else assert.ok(!alias.headers.has('location'))
  await alias.body?.cancel()
  const slash = await send('/blog/tags/web-development/', 'HEAD')
  assert.equal(slash.status, mode === 'worker' ? 301 : 307)
  assert.ok(new URL(slash.headers.get('location'), origin).href === origin + '/blog/tags/web-development')
  await missing('GET')
  return {
    ...expected, passed: report.passed, total: report.total, extraHops: 0, missing: 404,
    aliasPost: alias.status, automaticSlash: slash.status, endpointPost: mode === 'static' ? null : 201,
  }
}

async function main() {
  const text = { type: 'string' }
  const { values } = parseArgs({ options: {
    fixture: text, mode: text, revision: text, origin: text, 'expect-origin': text, local: { type: 'boolean' },
  } })
  const { mode, revision, origin, local, 'expect-origin': expectOrigin } = values
  if (values.fixture) {
    assert.ok(!origin && !expectOrigin && !local, 'Choose fixture creation or verification.')
    await fixture(resolve(values.fixture), mode, revision)
    console.log('Built', mode, revision, 'at dist/wrangler.jsonc. No deployment.')
  } else {
    console.log(JSON.stringify(await verify({ mode, revision, origin, expectOrigin, local }), null, 2))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main()
