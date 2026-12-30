import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { JSDOM } from 'jsdom'
import { buildSite, analyze } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { createDevServer } from '../lib/dev.js'
import { contentTemplates } from '../lib/content-templates.js'
import { discover } from '../lib/project.js'

const site = 'https://example.org'
const feed = '/articles.xml'
const tag = '/writing/tags/react%20native/'
const blog = { title: 'A & B', base: '/writing', dateField: 'published', pageSize: 1,
  tags: { aliases: { reactnative: 'react native' }, labels: { 'react native': 'React Native' }, indexFrom: 2 },
  markdown: true, rss: feed }

function files(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-publish-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, text) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), typeof text === 'string' ? text : JSON.stringify(text))
  }
  const remove = file => rmSync(join(root, file), { force: true })
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  return { root, write, read, remove }
}

function publication(t) {
  const fixture = files(t)
  const { root, write, read } = fixture
  const configure = (options = blog) => write('kiem.config.json', { site, blog: options })
  configure()
  for (const [file, content] of Object.entries(contentTemplates))
    if (file.startsWith('blog/')) write('src/pages/' + file, content)
  const post = (name, data = {}) => {
    write('src/content/blog/' + name + '.md', '# ' + name + '\n\nVisible & **strong**\n\n## Sample\n')
    write('src/content/blog/' + name + '.json', {
      published: '2026-03-01T10:00:00+02:00', tags: ['React Native', 'reactnative'], private: 'never-export', ...data,
    })
  }
  post('Draft', { draft: true, tags: ['Private'] })
  post('Early', { slug: '404', guid: 'preserved-id' })
  post('Later', { published: '2026-03-01T09:00:00Z' })
  const preview = createApp(join(root, 'dist/client'), async () => undefined)
  const get = (path, method = 'GET') => preview(new Request(site + path, { method }))
  const xml = path => new JSDOM(read(path), { contentType: 'application/xml' }).window.document
  return { ...fixture, configure, post, get, xml }
}

test('published records drive blog, pagination, RSS, Markdown, archives and sitemap throughout a withdrawal', async t => {
  const { root, read, post, get, xml } = publication(t)
  const checks = await analyze(root, { links: true })
  assert.ok(!existsSync(join(root, 'dist')))
  assert.ok(checks.every(r => !r.jsBytes && !r.loader && r.links.every(link => link.kind !== 'broken')))
  assert.equal(checks.length, 5)
  await buildSite(root)
  const output = read(feed)
  assert.doesNotMatch(output, /never-export|Draft|Private/)
  assert.match(read('writing/index.html'), /application\/rss\+xml/)
  assert.match(read('writing/index.html'), /\/writing\/page\/2\//)
  const doc = xml(feed)
  assert.equal(doc.querySelector('channel > title').textContent, 'A & B')
  assert.deepEqual([...doc.querySelectorAll('item > title')].map(e => e.textContent), ['Later', 'Early'])
  assert.deepEqual([...doc.querySelectorAll('item > guid')].map(e => e.textContent), [site + '/writing/later/', 'preserved-id'])
  assert.match(read('sitemap.xml'), /react%20native/)
  assert.match(read('sitemap.xml'), /writing\/404\//)
  assert.equal((await get(tag)).status, 200)
  assert.match((await get('/writing/404.md', 'HEAD')).headers.get('content-type'), /text\/markdown/)
  assert.match((await get(feed)).headers.get('content-type'), /application\/xml/)
  assert.doesNotMatch(read('writing/404.md'), /never-export|preserved-id/)
  assert.equal(read('writing/404.md').match(/^# Early$/gm).length, 1)
  await buildSite(root)
  assert.equal(read(feed), output)
  post('Later', { draft: true })
  await buildSite(root)
  assert.equal((await get('/writing/later.md')).status, 404)
  assert.equal((await get('/writing/page/2/')).status, 404)
  assert.match(await (await get(tag)).text(), /noindex/)
  assert.doesNotMatch(read('sitemap.xml'), /react%20native|later/)
  post('Early', { draft: true })
  const empty = await buildSite(root)
  assert.deepEqual(empty.map(r => r.path), ['/writing'])
  assert.equal((await get(tag)).status, 404)
  assert.equal(xml(feed).querySelectorAll('item').length, 0)
})

test('ownership conflicts fail before page code and a failed rebuild preserves public output', async t => {
  const { root, read, write, remove, configure, post } = publication(t)
  await buildSite(root)
  write('src/pages/blog/index.page.ts', 'throw new Error("should never run")')
  const sentinel = async () => { assert.fail('loader ran before ownership validation') }
  await assert.rejects(discover(root, sentinel), e => e.diagnostic.code === 'CONTENT_OWNER')
  write('src/pages/blog/index.kiem', '<main>{{ message }}</main>')
  write('src/pages/blog/index.page.ts', 'export function load(){return {message:"My own index"}}')
  configure({ ...blog, pageSize: undefined, base: '/blog', excludeTemplates: ['blog/index.kiem'] })
  await buildSite(root)
  assert.match(read('blog/index.html'), /My own index/)
  assert.match(read('blog/404/index.html'), /Early/)
  const customFeed = read(feed)
  write('public/articles.xml', 'user-owned')
  await assert.rejects(discover(root, sentinel), e => e.diagnostic.code === 'CONTENT_ARTIFACT_CONFLICT')
  remove('public/articles.xml')
  post('Later', { published: '2025-02-29', draft: true })
  await assert.rejects(buildSite(root), e => e.diagnostic.code === 'BLOG_DATE')
  assert.equal(read(feed), customFeed)
})

test('plain JSON works independently and rejects a conflicting loader result', async t => {
  const { root, write, read } = files(t)
  write('kiem.config.json', { data: { projects: 'src/data/projects.json' } })
  write('src/data/projects.json', [{ name: 'Kiem', private: 'never-copy' }])
  write('src/pages/index.kiem', '<main data-each="item of data.projects">{{ item.name }}</main>')
  const [report] = await buildSite(root)
  assert.equal(report.jsBytes, 0)
  assert.match(read('index.html'), /Kiem/)
  assert.doesNotMatch(read('index.html'), /never-copy/)
  assert.ok(!existsSync(join(root, 'dist/client/src/data/projects.json')))
  write('src/pages/index.page.ts', 'export function load(){return {data: {}}}')
  await assert.rejects(buildSite(root), e => e.diagnostic.code === 'CONTENT_DATA_CONFLICT')
})

test('sitemaps honor the rendered canonical, robots, numeric slugs and public overrides', async t => {
  const { root, read, write } = files(t)
  write('kiem.config.json', { site, node: true })
  write('src/pages/index.kiem', '<main>Home</main>')
  write('src/pages/404.kiem', '<main>Missing</main>')
  write('src/pages/live.kiem', '<main>Request</main>')
  write('src/pages/live.page.ts', 'export const render="request"')
  write('src/pages/a/[slug].kiem', `<!doctype html><html lang="en"><head><title>Title</title>
<link rel="canonical" data-bind-href="canonical"><meta property="og:url" data-bind-content="canonical">
<meta data-if="hidden" name="robots" content="follow, NOINDEX"></head><body><main>Read</main></body></html>`)
  write('src/pages/a/[slug].page.ts', `export const paths = () => ['404','repeated','hidden'].map(slug => ({slug}))
export function load({ site, path, params }) {
  return { canonical: site + (params.slug === 'repeated' ? '/' : path), hidden: params.slug === 'hidden' }
}`)
  await buildSite(root)
  assert.match(read('a/hidden/index.html'), /NOINDEX/)
  assert.equal(read('a/404/index.html').split(site + '/a/404/').length, 3)
  assert.deepEqual([...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), [site + '/', site + '/a/404/'])
  write('public/sitemap.xml', 'custom sitemap')
  write('public/robots.txt', 'custom robots')
  await buildSite(root)
  assert.equal(read('sitemap.xml'), 'custom sitemap')
  assert.equal(read('robots.txt'), 'custom robots')
})

test('one dev session follows changed membership, fails closed and recovers without restart',
  { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
    const { root, write, post, read } = publication(t)
    const dev = await createDevServer(root, 0)
    try {
      await dev.listen()
      const get = path => fetch('http://127.0.0.1:' + dev.httpServer.address().port + path)
      assert.equal((await get('/src/content/blog/Draft.md?raw')).status, 404)
      assert.equal((await get('/src/content/blog/Early.json')).status, 404)
      assert.equal((await get(tag)).status, 200)
      assert.match(await (await get(feed)).text(), /Later/)
      post('Later', { draft: true })
      assert.doesNotMatch(await (await get(feed)).text(), /Later/)
      assert.match(await (await get(tag)).text(), /noindex/)
      write('src/content/blog/Bad.md', '# Missing date')
      assert.equal((await get('/writing/')).status, 500)
      post('Bad')
      await buildSite(root)
      assert.equal(await (await get(feed)).text(), read(feed))
      assert.equal(await (await get('/writing/bad.md')).text(), read('writing/bad.md'))
    } finally { await dev.close() }
  })

test('one shared template can report two independent Markdown locations without leaking query data', async t => {
  const { root, write } = publication(t)
  write('src/content/blog/Later.md', '# Later\n\n[http://example.test]\n')
  write('src/content/blog/Early.md', '# Early\n\nA paragraph.\n\n[Broken](/lost/?hidden=redacted)')
  const reports = await analyze(root, { links: true })
  const broken = reports.flatMap(r => r.links.filter(l => l.problem).map(l => [r.path, l.problem, l.source]))
  assert.deepEqual(broken, [
    ['/writing/later', 'invalid URL', { file: 'src/content/blog/Later.md', line: 3, column: 2 }],
    ['/writing/404', 'missing page or file', { file: 'src/content/blog/Early.md', line: 5, column: 1 }],
  ])
  assert.doesNotMatch(JSON.stringify(reports), /hidden=|redacted/)
  write('src/content/blog/Later.md', '# Later\n\nSee <http://example.test>, then [the entry](./Early.md#café).')
  write('src/content/blog/Early.md', '# Early\n\n## **Café!**\n\n## Café\n\n## 東京\n\n[Here](#%E6%9D%B1%E4%BA%AC)')
  const fixed = await analyze(root, { links: true })
  assert.ok(fixed.every(r => r.links.every(l => !l.problem)))
  await buildSite(root)
  const html = readFileSync(join(root, 'dist/client/writing/404/index.html'), 'utf8')
  for (const id of ['café', 'café-2', '東京']) assert.ok(html.includes('id="' + id + '"'))
})

test('blog metadata accepts only published fields and uses explicit social image paths', async t => {
  const { root, read, write, configure, post } = publication(t)
  configure({ ...blog, socialImage: '/cards/{slug}.png' })
  post('Later', { author: 'A & B' })
  write('public/cards/later.png', 'image')
  write('public/cards/404.png', 'image')
  const rows = await analyze(root, { links: true })
  assert.ok(rows.every(r => !r.jsBytes && r.links.every(l => !l.problem)))
  await buildSite(root)
  const doc = new JSDOM(read('writing/later/index.html')).window.document
  const graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)
  assert.equal(graph.image, site + '/cards/later.png')
  assert.equal(graph.author.name, 'A & B')
  assert.equal(graph.url, site + '/writing/later/')
  assert.equal(graph['@type'], 'BlogPosting')
  assert.equal(graph.private, undefined)
  assert.equal(doc.querySelector('meta[property="og:image"]').content, graph.image)
})
