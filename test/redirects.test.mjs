import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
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
  assert.throws(() => plan([move('/join', '/open-source')], { hostActions: ['/join/'] }),
    e => e.diagnostic.code === 'REDIRECT_CONFLICT' && e.diagnostic.file === 'kiem.config.json')
  assert.throws(() => plan(rules, { node: false }), /adapter/)
  assert.throws(() => plan(rules, { cloudflare: true }), /adapter/)
  assert.throws(() => planRedirects({ ...node, redirects: rules }, [{ ...page, methods: ['POST'] }], []), /form action/)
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

test('a homepage alias keeps repeated query parameters and leaves the root alone', async () => {
  const home = { ...page, pattern: '/', paths: ['/'] }
  const handler = redirectHandler(planRedirects({ ...node, redirects: [move('/start', '/')] }, [home], []))
  const send = (path, method = 'GET') => handler(new Request('https://example.org' + path, { method }))
  for (const path of ['/start', '/start/']) {
    const response = await send(path + '?lang=nl&lang=en', 'HEAD')
    assert.equal(response.status, 301)
    assert.equal(response.headers.get('location'), '/?lang=nl&lang=en')
    assert.equal(response.body, null)
    const post = await send(path, 'POST')
    assert.equal(post.status, 405)
    assert.equal(post.headers.get('allow'), 'GET, HEAD')
  }
  assert.equal(await send('/?lang=nl&lang=en'), undefined)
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

test('request patterns own concrete sources and API and action targets stay off-limits', () => {
  const request = { ...page, mode: 'request', pattern: '/author/[id]', loader: 'author.page.ts' }
  const api = { mode: 'request', pattern: '/api/[id]', loader: 'api/[id].ts', methods: ['GET'] }
  const action = { ...page, methods: ['GET', 'POST'] }
  const compile = (from, to) => planRedirects({ ...node, redirects: [move(from, to)] }, [request, api, action], [])
  assert.throws(() => compile('/author/sam', '/author/jo'), /author.page.ts/)
  assert.throws(() => compile('/api/old', '/author/jo'), /shadows/)
  assert.throws(() => compile('/old', '/api/sam'), /API or form action/)
  assert.throws(() => compile('/old', '/open-source'), /API or form action/)
  assert.equal(compile('/old', '/author/two%20words').rules[0].to, '/author/two%20words')
  assert.throws(() => compile('/author/two%20words', '/author/jo'), /shadows/)
  assert.throws(() => compile('/old', '/author/two%20%20words'), /no published target/)
  const cf = { ...node, node: false, cloudflare: true }
  assert.throws(() => planRedirects(cf, [request], []), /Worker invocations/)
  assert.throws(() => redirectConfig({ redirectsInWorker: 'true' }), /Invalid redirectsInWorker/)
  assert.equal(planRedirects({ ...cf, redirectsInWorker: true }, [request], []).executor, 'cloudflare-worker')
  assert.equal(planRedirects(cf, [action], []).executor, 'cloudflare-worker')
})

for (const adapter of ['node', 'cloudflare']) {
  test(adapter + ' serves static aliases, SSR, forms and APIs through one handler', async t => {
    const root = mkdtempSync(join(tmpdir(), 'kiem-mixed-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    cpSync(new URL('../examples/forms/src', import.meta.url), join(root, 'src'), { recursive: true })
    const write = (file, value) => writeFileSync(join(root, file), value)
    mkdirSync(join(root, 'src/pages/author'))
    write('src/pages/author/[slug].kiem', '<p>{{ name }}</p>')
    write('src/pages/author/[slug].page.ts', `
      export const render = 'request'
      export function load({ params, env, executionContext }) {
        executionContext?.waitUntil(Promise.resolve(params.slug))
        return { name: params.slug + '-' + (env?.LABEL ?? 'local') }
      }
    `)
    write('kiem.config.json', JSON.stringify({
      [adapter]: true, markdown: true, trailingSlash: 'always',
      redirects: [move('/about', '/author/sam/', 302), move('/done', '/thanks/')],
    }))
    const reports = await buildSite(root)
    assert.ok(reports.every(r => r.jsBytes === 0))
    const dist = join(root, 'dist')
    const client = join(dist, 'client')
    const load = file => import(pathToFileURL(join(dist, file)).href)
    const worker = adapter === 'cloudflare'
    const plan = JSON.parse(readFileSync(join(dist, 'kiem-manifest.json'), 'utf8')).redirects
    assert.equal(plan.executor, worker ? 'cloudflare-worker' : 'node')
    assert.ok(!existsSync(join(client, '_redirects')))
    if (worker) assert.equal(JSON.parse(readFileSync(join(dist, 'wrangler.jsonc'), 'utf8')).assets.run_worker_first, true)
    const env = { LABEL: 'worker', ASSETS: { fetch: createApp(client, async () => undefined) } }
    const app = worker ? (await load('worker.mjs')).default : undefined
    const tasks = []
    const run = app ? req => app.fetch(req, env, { waitUntil(task) { tasks.push(task) } })
      : createApp(client, (await load('server/entry.mjs')).handler)
    const origin = 'https://blog.example'
    const get = (path, method = 'GET') => run(new Request(origin + path, { method }))
    const submit = (path, email = 'reader@example.org', source = origin) => run(new Request(origin + path, {
      method: 'POST', headers: { origin: source }, body: new URLSearchParams({ email }),
    }))
    const alias = await get('/about/?tag=a&tag=b', 'HEAD')
    assert.equal(alias.status, 302)
    assert.equal(alias.body, null)
    assert.equal(alias.headers.get('location'), '/author/sam/?tag=a&tag=b')
    assert.equal((await get('/author/sam')).headers.get('location'), '/author/sam/')
    assert.match(await (await get('/author/sam/')).text(), worker ? /sam-worker/ : /sam-local/)
    assert.deepEqual(await Promise.all(tasks), worker ? ['sam'] : [])
    assert.equal((await get('/done')).headers.get('location'), '/thanks/')
    assert.equal((await submit('/about')).status, 405)
    assert.equal((await submit('/done/')).headers.get('allow'), 'GET, HEAD')
    assert.equal((await get('/signup')).headers.get('location'), '/signup/')
    assert.equal((await submit('/signup/', 'bad')).status, 422)
    assert.equal((await submit('/signup', 'reader@example.org', 'https://other.example')).status, 403)
    for (const path of ['/signup', '/signup/']) {
      const result = await submit(path)
      assert.equal(result.status, 303)
      assert.equal(result.headers.get('location'), '/thanks/')
      assert.match(await (await get(result.headers.get('location'))).text(), /Address accepted/)
    }
    assert.equal((await get('/api/signup')).status, 405)
    assert.deepEqual(await (await submit('/api/signup')).json(), { ok: true })
    assert.equal((await submit('/api/signup/', 'bad')).status, 422)
    assert.equal((await get('/missing')).status, 404)
  })
}

test('Netlify preview normalizes file aliases while Vercel keeps them exact', async () => {
  const request = new Request('https://example.test/rss.xml/?key=a&key=b')
  for (const adapter of ['netlify', 'vercel']) {
    const redirects = planRedirects({ node: false, cloudflare: false, [adapter]: true, redirects: [rules[1]] }, [], ['blog.xml'])
    const response = await redirectHandler(redirects)(request)
    if (adapter === 'vercel') assert.equal(response, undefined)
    else {
      assert.equal(response.status, 302)
      assert.equal(response.headers.get('Location'), '/blog.xml?key=a&key=b')
    }
  }
})
