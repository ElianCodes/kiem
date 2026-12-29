import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { add, create } from '../lib/scaffold.js'
import { buildSite } from '../lib/build.js'

const redirects = [
  { from: '/old.v1', to: '/docs/', status: 301 },
  { from: '/rss.xml', to: '/feed.xml', status: 302 },
]

const diagnostic = code => error => {
  assert.equal(error.diagnostic?.code, code, error.message)
  return true
}

function project(t, adapter) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-static-adapter-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function write(path, source) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), source)
  }
  write('src/pages/index.kiem', '<h1>Home</h1>')
  write('src/pages/docs.kiem', '<h1>Documentation</h1>')
  write('src/pages/404.kiem', '<h1>Missing page</h1>')
  write('public/feed.xml', '<feed/>')
  const output = path => join(root, 'dist', path)
  return {
    write,
    read: path => readFileSync(output(path), 'utf8'),
    exists: path => existsSync(output(path)),
    build(options = {}) {
      write('kiem.config.json', JSON.stringify({ [adapter]: true, ...options }))
      return buildSite(root)
    },
  }
}

test('Netlify collapses the two page spellings and removes stale generated redirects', async t => {
  const { build, read, exists } = project(t, 'netlify')
  const reports = await build({ redirects })
  assert.ok(reports.every(route => route.mode === 'static' && route.jsBytes === 0))
  assert.equal(read('client/_redirects'), '/old.v1 /docs/ 301\n/rss.xml /feed.xml 302\n')
  assert.match(read('client/404.html'), /Missing page/)
  assert.match(read('client/docs/index.html'), /Documentation/)
  assert.equal(read('client/feed.xml'), '<feed/>')
  assert.ok(!exists('server.mjs') && !exists('worker.mjs') && !exists('.vercel'))
  await build()
  assert.ok(!exists('client/_redirects'))
})

test('Vercel emits an isolated v3 static tree and exact, read-only redirect patterns', async t => {
  const { build, read, write, exists } = project(t, 'vercel')
  write('public/.well-known/example.txt', 'discovery')
  await build({ redirects })
  const folder = '.vercel/output/'
  const config = JSON.parse(read(folder + 'config.json'))
  assert.equal(config.version, 3)
  for (const file of ['index.html', 'docs/index.html', '404.html', 'feed.xml', '.well-known/example.txt'])
    assert.equal(read(folder + 'static/' + file), read('client/' + file), file)
  assert.ok(!exists(folder + 'static/kiem-manifest.json') && !exists(folder + 'functions'))
  assert.ok(!exists('client/_redirects') && !exists('worker.mjs') && !exists('server.mjs'))

  const pages = config.routes.filter(route => route.dest === '/docs/index.html')
  assert.equal(pages.length, 1)
  assert.match('/docs/', new RegExp(pages[0].src))
  assert.match('/docs', new RegExp(pages[0].src))
  assert.ok(config.routes.some(route => route.dest === '/404.html' && route.status === 404))
  const moves = config.routes.filter(route => route.headers?.Location)
  const matching = path => moves.filter(route => new RegExp(route.src).test(path))
  for (const [path, status, target] of [
    ['/old.v1', 301, '/docs/'], ['/old.v1/', 301, '/docs/'], ['/rss.xml', 302, '/feed.xml'],
  ]) {
    const matches = matching(path)
    assert.equal(matches.length, 1, path)
    assert.equal(matches[0].status, status)
    assert.equal(matches[0].headers.Location, target)
    assert.deepEqual(matches[0].methods, ['GET', 'HEAD'])
  }
  for (const path of ['/oldXv1', '/old.v1/more', '/prefix/old.v1', '/rssXxml', '/rss.xml/', '/docs/'])
    assert.deepEqual(matching(path), [], path)
})

for (const adapter of ['netlify', 'vercel']) {
  test(adapter + ' rejects conflicting output and incompatible slash policies before replacing dist', async t => {
    const { build, read, write } = project(t, adapter)
    await build({ redirects })
    const artifact = adapter === 'netlify' ? 'client/_redirects' : '.vercel/output/config.json'
    const before = read(artifact)
    for (const trailingSlash of ['always', 'never'])
      await assert.rejects(build({ redirects, trailingSlash }), diagnostic('REDIRECT_UNSUPPORTED'))
    await assert.rejects(build({ redirects: [{ ...redirects[0], to: '/missing' }] }),
      diagnostic('REDIRECT_MISSING_TARGET'))
    write('public/_redirects', '/custom / 302\n')
    await assert.rejects(build({ redirects }), diagnostic('REDIRECT_OUTPUT_CONFLICT'))
    assert.equal(read(artifact), before)
  })

  test(adapter + ' rejects request rendering, native actions and endpoints', async t => {
    for (const [path, source] of [
      ['index.page.ts', 'export const render = "request"'],
      ['index.page.ts', 'export function POST() { return new Response("OK") }'],
      ['api/message.ts', 'export function GET() { return new Response("OK") }'],
    ]) {
      const { write, build, exists } = project(t, adapter)
      write('src/pages/' + path, source)
      await assert.rejects(build(), diagnostic('MISSING_ADAPTER'))
      assert.ok(!exists('kiem-manifest.json'))
    }
  })

  test(adapter + ' cannot be combined with a second deployment target', async t => {
    const { build } = project(t, adapter)
    for (const other of ['node', 'cloudflare', adapter === 'netlify' ? 'vercel' : 'netlify'])
      await assert.rejects(build({ [other]: true }), diagnostic('CONFLICTING_ADAPTERS'))
  })
}

test('the installer refuses conflicting adapters before touching the manifest or config', t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-hosts-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'kiem.config.json')
  writeFileSync(file, '{"node":true}')
  assert.throws(() => add(root, ['vercel']), diagnostic('CONFLICTING_ADAPTERS'))
  assert.equal(readFileSync(file, 'utf8'), '{"node":true}')
  assert.equal(existsSync(join(root, 'package.json')), false)
  assert.throws(() => create(root, 'example', false, { features: ['netlify', 'vercel'] }),
    diagnostic('CONFLICTING_ADAPTERS'))
  assert.equal(existsSync(join(root, 'example')), false)
})

test('Netlify protects host actions behind its slash normalization', async t => {
  const { build } = project(t, 'netlify')
  await assert.rejects(build({ redirects, hostActions: ['/rss.xml/'] }), diagnostic('REDIRECT_CONFLICT'))
  await build({ redirects: [{ ...redirects[0], to: '/docs' }], trailingSlash: 'ignore' })
})

test('Netlify emits decoded sources and refuses whitespace before disturbing the previous build', async t => {
  const { build, read } = project(t, 'netlify')
  const rules = ['/caf%C3%A9', '/old+version', '/legacy/value%3D42'].map(from => ({ ...redirects[0], from }))
  await build({ redirects: rules })
  const before = read('client/_redirects')
  assert.equal(before, '/café /docs/ 301\n/old+version /docs/ 301\n/legacy/value=42 /docs/ 301\n')
  for (const from of ['/old version', '/old%20version', '/old%C2%A0version']) {
    await assert.rejects(build({ redirects: [{ ...redirects[0], from }] }), error => {
      assert.equal(error.diagnostic.code, 'REDIRECT_UNSUPPORTED')
      assert.match(error.diagnostic.hint, /netlify\.toml/)
      return true
    })
  }
  assert.equal(read('client/_redirects'), before)
})

test('Netlify rejects sources and page targets already owned by pretty public HTML paths', async t => {
  const { build, write } = project(t, 'netlify')
  write('public/archive.html', 'Archived page')
  write('public/manual/index.htm', 'Manual')
  for (const from of ['/archive', '/archive/', '/manual/', '/manual/index'])
    await assert.rejects(build({ redirects: [{ ...redirects[0], from }] }), diagnostic('REDIRECT_CONFLICT'))
  write('public/docs.html', 'Second docs page')
  await assert.rejects(build({ redirects }), diagnostic('REDIRECT_CONFLICT'))
})

test('Vercel escapes nested literal parentheses before the filesystem and custom 404', async t => {
  const { build, read } = project(t, 'vercel')
  await build({ redirects: [{ from: '/v1/guide(2).html', to: '/docs/', status: 302 }] })
  const { routes } = JSON.parse(read('.vercel/output/config.json'))
  const boundary = routes.findIndex(route => route.handle === 'filesystem')
  const moves = routes.slice(0, boundary).filter(route => route.headers?.Location)
  assert.equal(moves.length, 2)
  assert.ok(moves.every(move => move.caseSensitive && move.status === 302))
  const matches = path => moves.some(move => new RegExp(move.src).test(path))
  assert.ok(matches('/v1/guide(2).html') && matches('/v1/guide(2).html/'))
  assert.ok(!matches('/v1/guide2Xhtml') && !matches('/v1/guide(2)Xhtml'))
  assert.ok(routes.slice(boundary + 1).some(route => route.status === 404))
})

test('Vercel validates escaped regex length including the additional page slash before emitting', async t => {
  const { build, read } = project(t, 'vercel')
  // An escaped dot takes two characters. The anchors and slash take three.
  const path = '/' + 'a.'.repeat(1364)
  const rule = { from: path, to: '/docs/', status: 301 }
  await build({ redirects: [rule] })
  const before = read('.vercel/output/config.json')
  assert.equal(JSON.parse(before).routes[1].src.length, 4096)
  await assert.rejects(build({ redirects: [{ ...rule, from: path + 'b' }] }), diagnostic('REDIRECT_LIMIT'))
  assert.equal(read('.vercel/output/config.json'), before)
})
