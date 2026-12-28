import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { redirectConfig, planRedirects, redirectHandler, assetRedirects } from '../lib/redirects.js'

const move = (from, to, status = 301) => ({ from, to, status })
const rules = [move('/open%20source', '/open-source'), move('/rss.xml', '/blog.xml', 302)]
const node = { node: true, cloudflare: false, trailingSlash: 'never' }
const page = { template: { file: 'src/pages/[slug].kiem' }, pattern: '/[slug]', paths: ['/open-source', '/café'], mode: 'static' }
const plan = (redirects, extra = {}) => planRedirects({ ...node, ...redirectConfig({ redirects }), ...extra }, [page], ['blog.xml'])

test('validate URL spellings before parsing and never echo query values', () => {
  for (const bad of ['//host', 'https://host', '/a//b', '/a/../b', '/%2e/', '/a%2fb', '/%5C', '/%252f', '/%00', '/%zz', '/a?secret', '/a#secret', '/a/*']) {
    for (const rule of [move(bad, '/open-source'), move('/old', bad)])
      assert.throws(() => plan([rule]), e => e.diagnostic.code === 'REDIRECT_INVALID_PATH' && !e.message.includes('secret'))
  }
  for (const invalid of [null, {}, [null], [move('/a', '/b', 307)], [{ ...rules[0], force: true }]])
    assert.throws(() => redirectConfig({ redirects: invalid }), /Invalid redirects/)
  assert.throws(() => redirectConfig({ trailingSlash: false }), /Invalid trailingSlash/)
})

test('resolve concrete ownership and explain collisions, cycles and unsupported deployments', () => {
  for (const [code, redirects] of [
    ['CONFLICT', [move('/caf%C3%A9', '/open-source')]],
    ['CONFLICT', [move('/blog.xml', '/open-source')]],
    ['CONFLICT', [move('/404', '/open-source')]],
    ['CONFLICT', [rules[0], move('/open source/', '/open-source')]],
    ['MISSING_TARGET', [move('/old', '/missing')]],
    ['CHAIN', [move('/first', '/second'), move('/second', '/open-source')]],
    ['LOOP', [move('/first', '/second'), move('/second', '/first')]],
    ['LOOP', [move('/first', '/first/')]],
  ]) assert.throws(() => plan(redirects), e => e.diagnostic.code === 'REDIRECT_' + code)
  assert.throws(() => plan(rules, { node: false }), /adapter/)
  assert.throws(() => plan(rules, { cloudflare: true }), /adapter/)
  assert.throws(() => planRedirects(node, [{ ...page, methods: ['POST'] }], []), /actions/)
  assert.throws(() => assetRedirects({ rules: Array(2001).fill(rules[0]) }), /limits/)
  assert.throws(() => assetRedirects({ rules: [move('/' + 'a'.repeat(1000), '/b')] }), /limits/)
})

test('one redirect to a canonical page, exact file moves and HEAD without a body', async () => {
  const request = (path, method = 'GET') => new Request('https://example.org' + path, { method })
  const handler = redirectHandler(plan(rules))
  for (const path of ['/open%20source', '/open%20source/', '/open-source/']) {
    const res = await handler(request(path + '?a=1&a=2&b=%2B', 'HEAD'))
    assert.equal(res.status, 301)
    assert.equal(res.body, null)
    assert.equal(res.headers.get('location'), '/open-source?a=1&a=2&b=%2B')
  }
  for (const path of ['/rss.xml/', '/open-source', '/open+source', '/open%2Fsource', '/missing'])
    assert.equal(await handler(request(path)), undefined)
  assert.equal((await handler(request('/rss.xml'))).status, 302)
  assert.equal((await handler(request('/rss.xml', 'POST'))).status, 405)
  const always = redirectHandler(plan([move('/old', '/café/')], { trailingSlash: 'always' }))
  assert.equal((await always(request('/old'))).headers.get('location'), '/caf%C3%A9/')
  assert.equal((await always(request('/café'))).headers.get('location'), '/caf%C3%A9/')
  const ignore = redirectHandler(plan([], { trailingSlash: 'ignore' }))
  assert.equal(await ignore(request('/open-source')), undefined)
  assert.equal(await ignore(request('/open-source/')), undefined)
})

test('build static Node and Workers artifacts and preserve the last good build on a conflict', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-redirects-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file, value) => writeFileSync(join(root, file), value)
  const read = file => readFileSync(join(root, 'dist', file), 'utf8')
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  mkdirSync(join(root, 'public'))
  write('public/blog.xml', '<feed/>')
  write('src/pages/[slug].kiem', '<p>Page</p>')
  write('src/pages/[slug].page.ts', 'export function paths() { return [{slug:"open-source"}] }')
  const config = { ...node, site: 'https://example.org', redirects: rules }
  write('kiem.config.json', JSON.stringify(config))
  await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const app = createApp(join(root, 'dist/client'), handler)
  const get = path => app(new Request('https://example.org' + path))
  assert.equal((await get('/open%20source/')).headers.get('location'), '/open-source')
  const response = await get('/open-source')
  assert.equal(response.status, 200)
  assert.match(await response.text(), /Page/)
  assert.equal((await get('/not-here')).status, 404)
  assert.match(read('client/sitemap.xml'), /open-source<\/loc>/)
  assert.doesNotMatch(read('client/sitemap.xml'), /%20/)
  assert.equal(JSON.parse(read('kiem-manifest.json')).redirects.rules.length, 3)
  assert.ok(!existsSync(join(root, 'dist/client/_redirects')))
  write('kiem.config.json', JSON.stringify({ ...config, node: false, cloudflare: true }))
  await buildSite(root)
  assert.equal(JSON.parse(read('wrangler.jsonc')).assets.html_handling, 'drop-trailing-slash')
  assert.ok(!existsSync(join(root, 'dist/server.mjs')))
  const expected = '/open%20source /open-source 301\n/open%20source/ /open-source 301\n/rss.xml /blog.xml 302\n'
  assert.equal(read('client/_redirects'), expected)
  write('public/_redirects', '/x /y 302')
  await assert.rejects(buildSite(root), /already owns/)
  assert.equal(read('client/_redirects'), expected)
  write('kiem.config.json', '{}')
  await buildSite(root)
  assert.equal(read('client/_redirects'), '/x /y 302')
  assert.equal(JSON.parse(read('kiem-manifest.json')).redirects, undefined)
})
