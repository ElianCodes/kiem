import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createApp } from '../lib/http.js'
import { discover } from '../lib/project.js'
import { match, pathnameFor } from '../lib/route.js'

const origin = 'https://example.org'
const labels = ['react native', 'Café 東京', 'v1-2']
const invalid = ['v1.2', '.', '..', 'a/b', 'a\\b', '%2F', 'a%20b', ' a', 'a ', 'a  b', 'a\tb', 'a+b', 'a\u00a0b', '', 1, ['a']]
const href = term => '/topics/' + encodeURIComponent(term) + '/'

function fixture(t, adapter) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-segments-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(path, content) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const read = path => readFileSync(join(root, 'dist', path), 'utf8')
  const dynamic = adapter === 'node' || adapter === 'cloudflare'
  write('kiem.config.json', JSON.stringify({ site: origin, ...(adapter && { [adapter]: true }) }))
  write('src/pages/index.kiem', '<main>' + labels.map(term => '<a href="' + href(term) + '">Topic</a>').join('') +
    '<a href="/topics/react%20native/3/">Chapter</a>' +
    (dynamic ? '<a href="/find/react%20native/">Search</a>' : '') + '</main>')
  write('src/pages/topics/[term].kiem', '<main><a data-bind-href="href">{{ label }}</a></main>')
  write('src/pages/topics/[term].page.ts', `export const paths = () => ${JSON.stringify(labels)}.map(term => ({ term }))
    export const load = ({ params, path }) => ({ label: params.term, href: path })`)
  write('src/pages/topics/[term]/[chapter].kiem', '<main>{{ title }}</main>')
  write('src/pages/topics/[term]/[chapter].page.ts', `export const paths = () => [{ term: 'react native', chapter: '3' }]
    export const load = ({ params }) => ({ title: params.term + '/' + params.chapter })`)
  if (dynamic) {
    write('src/pages/find/fixed.kiem', '<main>Literal</main>')
    for (const pattern of ['[term]', '[term]/[chapter]']) {
      write('src/pages/find/' + pattern + '.kiem', '<main>{{ term }}</main>')
      write('src/pages/find/' + pattern + '.page.ts', `export const render = 'request'
        export const load = ({ params }) => ({ term: params.term + '/' + (params.chapter ?? '') })`)
    }
    write('src/pages/api/item/[id].ts', 'export function GET({ params }) { return new Response(params.id) }')
  }
  return { root, write, read, dynamic }
}

test('named parameters are decoded single strings, with no dotted or catch-all forms', async t => {
  const pattern = '/topics/[term]'
  for (const term of [...labels, '_1', 'A B C']) {
    const path = pathnameFor(pattern, { term })
    assert.equal(path, '/topics/' + term)
    assert.equal(match(pattern, path).term, term)
  }
  for (const term of invalid) {
    assert.throws(() => pathnameFor(pattern, { term }), /invalid or missing/)
    if (typeof term === 'string') assert.equal(match(pattern, '/topics/' + term), undefined, term)
  }
  const { root, write } = fixture(t)
  for (const name of ['[...slug]', 'v1.2', 'two words']) {
    const page = 'src/pages/' + name + '.kiem'
    write(page, '<main>Unsupported</main>')
    await assert.rejects(discover(root, async () => ({})), e => e.diagnostic?.code === 'INVALID_ROUTE')
    rmSync(join(root, page))
  }
})

async function requestCases(get) {
  assert.match(await (await get('/find/fixed/')).text(), /<main>Literal<\/main>/)
  assert.match(await (await get('/find/react%20native/3/')).text(), /<main>react native\/3<\/main>/)
  assert.equal(await (await get('/api/item/two%20words')).text(), 'two words')
  for (const term of labels) {
    const result = await get('/find/' + encodeURIComponent(term) + '/')
    assert.ok((await result.text()).includes('<main>' + term + '/</main>'))
  }
  for (const bad of ['v1.2', 'react%20%20native', 'a+b', 'a%252Fb'])
    assert.equal((await get('/find/' + bad + '/')).status, 404, bad)
  for (const path of ['/find/a%2Fb/', '/find/a%5cb/', '/topics/react%20native%2f3/'])
    assert.ok([400, 404].includes((await get(path)).status), path)
}

for (const adapter of ['', 'node', 'cloudflare', 'netlify', 'vercel']) {
  test((adapter || 'static') + ' keeps named path segments consistent across pages, links and exports', async t => {
    const { root, write, read, dynamic } = fixture(t, adapter)
    const pages = await analyze(root, { links: true })
    assert.ok(pages.every(r => !r.jsBytes && (r.links ?? []).every(l => l.kind !== 'broken')))
    await buildSite(root)
    const siteMap = read('client/sitemap.xml')
    for (const term of labels) {
      const file = '/topics/' + term + '/index.html'
      const html = read('client' + file)
      assert.ok(html.includes('href="' + href(term) + '">' + term + '</a>'))
      assert.ok(siteMap.includes('<loc>' + origin + href(term) + '</loc>'))
      if (adapter === 'vercel') {
        assert.equal(read('.vercel/output/static' + file), html)
        const rules = JSON.parse(read('.vercel/output/config.json')).routes
        assert.ok(rules.some(r => r.dest === file && new RegExp(r.src).test(href(term))))
      }
    }
    assert.match(read('client/topics/react native/3/index.html'), /react native\/3/)
    const client = join(root, 'dist/client')
    const assets = createApp(client, async () => undefined)
    const entry = name => import(pathToFileURL(join(root, 'dist', name)).href)
    let app = assets
    if (adapter === 'node') app = createApp(client, (await entry('server/entry.mjs')).handler)
    if (adapter === 'cloudflare') {
      const worker = (await entry('worker.mjs')).default
      app = req => worker.fetch(req, { ASSETS: { fetch: assets } })
    }
    const get = path => app(new Request(origin + path))
    assert.equal((await get('/topics/react%20native/3/')).status, 200)
    assert.ok([400, 404].includes((await get('/topics/react%20native%2F3/')).status))
    if (dynamic) await requestCases(get)
    write('src/pages/topics/v1-2.kiem', '<main>Other owner</main>')
    await assert.rejects(buildSite(root), e => e.diagnostic.code === 'DUPLICATE_OUTPUT')
  })
}

test('link diagnostics and paths() reject encoded separators and ambiguous segments', async t => {
  const { root, write } = fixture(t, 'node')
  write('public/js/app.js', 'globalThis.loaded = true')
  write('src/pages/index.kiem', '<a href="/find/a%2Fb/">Bad split</a><a href="/find/v1.2/">Bad parameter</a>' +
    '<script src="/js%2Fapp.js"></script>')
  const pages = await analyze(root, { links: true })
  const home = pages.find(r => r.path === '/')
  assert.deepEqual(home.links.map(l => l.kind), ['broken', 'broken', 'broken'])
  assert.equal(home.scripts[0].bytes, null)
  for (const term of ['v1.2', '..', '%2F', 'a  b']) {
    const load = async () => ({ paths: () => [{ term, chapter: '3' }] })
    await assert.rejects(discover(root, load), e => e.diagnostic.code === 'INVALID_PATH_PARAMS')
  }
})

test('CLI selection distinguishes an encoded space from an encoded separator', t => {
  const { root } = fixture(t)
  function inspect(path) {
    const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
    const run = spawnSync(process.execPath, [bin, 'inspect', path, '--root', root, '--json'], { encoding: 'utf8' })
    assert.ifError(run.error)
    return JSON.parse(run.stdout)
  }
  assert.equal(inspect('/topics/react%20native/3/').routes[0].path, '/topics/react native/3')
  assert.equal(inspect('/topics/react%20native%2F3/').error.code, 'ROUTE_NOT_FOUND')
})

test('dev matches the same decoded static pages and request segments as production',
  { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
    const { root } = fixture(t, 'node')
    const dev = await createDevServer(root, 0)
    try {
      await dev.listen()
      const get = path => fetch('http://127.0.0.1:' + dev.httpServer.address().port + path)
      assert.match(await (await get('/topics/react%20native/')).text(), /href="\/topics\/react%20native\/"/)
      await requestCases(get)
    } finally { await dev.close() }
  })
