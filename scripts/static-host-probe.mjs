// Run only with trusted developer tools installed outside the project.
// No credentials, uploads or network requests. See docs/redirects.md.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildFixture, migrationChecks, probe } from './redirect-probe.mjs'

assert.equal(process.argv.length, 3, 'Pass the directory containing the local tool installation')
const tools = createRequire(resolve(process.argv[2], 'package.json'))
const load = name => import(pathToFileURL(tools.resolve(name)).href)
const origin = 'https://fixture.invalid'
const text = path => readFileSync(path, 'utf8')
const fixture = mkdtempSync(join(tmpdir(), 'kiem-hosts-'))

async function netlify(projectDir) {
  const { RedirectsHandler } = await load('@netlify/redirects')
  const { StaticHandler } = await load('@netlify/static')
  const { parseAllRedirects } = await load('@netlify/redirect-parser')
  const publicDir = join(projectDir, 'dist/client')
  const checks = migrationChecks()
  const moves = checks.filter(c => c.to && c.method === 'GET' && !c.query && !c.path.endsWith('/'))
  const temporary = ['/legacy/a(b).v1', '/caf%C3%A9', '/a%2Bb']
  const expected = [
    ...moves.map(({ path, to }) => ({ from: path, to, status: 301 })),
    ...temporary.map(from => ({ from, to: '/docs/start/', status: 302 })),
  ]
  // Inspect the actual CDN inputs. Local handler success alone would accept
  // decoded sources and either HTML layout, both of which can break a move.
  const parsed = await parseAllRedirects({ redirectsFiles: [join(publicDir, '_redirects')] })
  assert.deepEqual(parsed.errors, [])
  assert.equal(parsed.redirects.length, expected.length)
  assert.deepEqual(new Set(parsed.redirects.map(({ from, to, status }) => ({ from, to, status }))),
    new Set(expected))
  for (const { to } of moves) {
    if (to === '/blog.xml') {
      assert.equal(text(join(publicDir, to)), '<feed/>')
      continue
    }
    assert.ok(text(join(publicDir, to + '.html')).includes(to))
    assert.equal(existsSync(join(publicDir, to, 'index.html')), false)
  }
  assert.match(text(join(publicDir, 'docs/start/index.html')), /Start here/)
  assert.equal(existsSync(join(publicDir, 'docs/start.html')), false)
  console.log('Netlify · parsed ' + expected.length + ' generated rules and verified destination files')

  const redirects = new RedirectsHandler({ projectDir, publicDir })
  const files = new StaticHandler({ directory: publicDir })
  const file = async req => (await files.match(req))?.handle
  const local = async (url, options) => {
    const req = new Request(url, options)
    assert.equal(new URL(url).origin, origin)
    const match = await redirects.match(req)
    if (match) {
      // Only exercise same-origin moves. Never invoke a proxy or rewrite.
      assert.ok(match.redirect && !match.external && match.target.origin === origin)
      return redirects.handle(req, match, file)
    }
    const serve = await file(req)
    if (!serve) return new Response(null, { status: 404 })
    const response = await serve()
    if (req.method !== 'HEAD') return response
    // StaticHandler returns a stream for both methods. Suppress the HEAD
    // body as an HTTP server would. This does not test the CDN's HTTP layer.
    await response.body?.cancel()
    return new Response(null, response)
  }
  const report = await probe({ target: 'netlify', origin }, local)
  // @netlify/redirects 4.1.7 decodes the request pathname before matching.
  // Keep the real encoded requests and account for every local mismatch.
  // Never apply this exception to the live HTTP probe.
  const misses = checks.filter(c => c.to && c.path.includes('%20')).map(({ method, path, query }) =>
    ({ method, path, query: !!query, stage: 'move', why: 'HTTP 404' }))
  assert.equal(report.failures.length, misses.length)
  assert.deepEqual(new Set(report.failures.map(({ fix, ...failure }) => failure)), new Set(misses))
  for (const path of ['/legacy/a(b).v1', '/legacy/a(b).v1/']) {
    const result = await local(origin + path + '?tag=a&tag=b')
    assert.equal(result.status, 302)
    assert.equal(result.headers.get('location'), origin + '/docs/start/?tag=a&tag=b')
  }
  for (const path of ['/caf%C3%A9', '/a%2Bb', '/legacy/abXv1', '/LEGACY/a(b).v1', '/absent'])
    assert.equal((await local(origin + path)).status, 404)
  assert.match(await (await local(origin + '/docs/start/')).text(), /Start here/)
  assert.match(await (await local(origin + '/404.html')).text(), /Missing fixture page/)
  assert.deepEqual(new Uint8Array(await (await local(origin + '/icons/mark.bin')).arrayBuffer()),
    Uint8Array.of(0, 255, 13, 10))
  assert.equal((await local(origin + '/rss.xml/')).status, 301)
  const post = await local(origin + '/rss.xml', { method: 'POST' })
  console.log('Netlify · local handlers only · ' + report.passed + '/' + report.total +
    ' migration checks passed · ' + misses.length + ' encoded tag requests returned 404' +
    ' · %2B and UTF-8 aliases also missed · POST to a file alias returned ' + post.status +
    ' · CDN behavior requires the separate HTTP probe')
}

async function vercel(root) {
  const { getTransformedRoutes, routesSchema } = await load('@vercel/routing-utils')
  const Ajv = tools('ajv')
  const output = join(root, 'dist/.vercel/output')
  const config = JSON.parse(text(join(output, 'config.json')))
  assert.equal(config.version, 3)
  const validate = new Ajv().compile(routesSchema)
  assert.ok(validate(config.routes), JSON.stringify(validate.errors))
  const { routes, error } = getTransformedRoutes(config)
  assert.equal(error, null)
  const fs = routes.findIndex(route => route.handle === 'filesystem')
  assert.ok(fs > 0)
  const before = routes.slice(0, fs)
  const match = (path, method) => before.filter(rule =>
    rule.methods.includes(method) && new RegExp(rule.src, rule.caseSensitive ? '' : 'i').test(path))
  const checks = migrationChecks()
  for (const { path, method, query, to } of checks) {
    // Official tooling validates the rules. Check path matching separately.
    // Header-based redirects do not let us infer CDN query forwarding.
    const pathname = new URL(path + query, origin).pathname
    const hits = match(pathname, method)
    if (to) {
      assert.equal(hits.length, 1)
      assert.equal(hits[0].status, 301)
      assert.equal(hits[0].headers.Location, to)
    } else if (path === '/blog.xml') {
      assert.equal(hits.length, 0)
      assert.equal(text(join(output, 'static/blog.xml')), '<feed/>')
    } else {
      assert.equal(hits.length, 1)
      assert.equal(hits[0].dest, path + '/index.html')
      assert.ok(text(join(output, 'static', hits[0].dest)).includes(path))
    }
    assert.deepEqual(match(pathname, 'POST'), [])
  }
  for (const path of ['/legacy/a(b).v1', '/legacy/a(b).v1/', '/a%2Bb', '/caf%C3%A9']) {
    const [move] = match(path, 'GET')
    assert.equal(move.status, 302)
    assert.equal(move.headers.Location, '/docs/start/')
  }
  for (const path of ['/legacy/abXv1', '/LEGACY/a(b).v1', '/rss.xml/', '/absent'])
    assert.deepEqual(match(path, 'GET'), [])
  for (const path of ['/docs/start', '/docs/start/'])
    assert.equal(match(path, 'HEAD')[0].dest, '/docs/start/index.html')
  const miss = routes.slice(fs + 1).find(route => new RegExp(route.src).test('/absent'))
  assert.equal(miss.status, 404)
  assert.equal(miss.dest, '/404.html')
  assert.match(text(join(output, 'static', miss.dest)), /Missing fixture page/)
  assert.deepEqual(readFileSync(join(output, 'static/icons/mark.bin')), Buffer.from([0, 255, 13, 10]))
  console.log('Vercel · official schema and normalization · ' + checks.length +
    ' local pathname checks · query forwarding and CDN behavior unverified')
}

try {
  for (const [target, check] of [['netlify', netlify], ['vercel', vercel]]) {
    const root = join(fixture, target)
    await buildFixture(root, target)
    await check(root)
  }
} finally {
  rmSync(fixture, { recursive: true, force: true })
}
