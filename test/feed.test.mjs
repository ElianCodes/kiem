import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { prepareFeed, rss } from '../examples/blog/feed.mjs'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'

const xml = source => new JSDOM(source, { contentType: 'application/xml' }).window.document
const site = 'https://www.example.org'

test('RSS preserves absolute GUIDs, escaped metadata and publication instants across zones', () => {
  const post = { source: 'basil.md', title: 'A & B <C>', href: '/blog/basil', date: '2026-03-01',
    description: 'One < two & three', tags: ['A & B'], author: 'sam@example.org (Sam & Lee)' }
  const input = [
    { ...post, publishedAt: '2026-03-01T10:00:00+02:00' },
    { ...post, href: '/blog/mint', publishedAt: '2026-03-01T09:00:00Z' },
  ]
  assert.equal(xml(rss([{ ...post, draft: true }], site)).querySelectorAll('item').length, 0)
  const doc = xml(rss(input, site, 'Garden & plants'))
  assert.equal(doc.querySelector('channel > title').textContent, 'Garden & plants')
  const [first, second] = doc.querySelectorAll('item')
  assert.equal(first.querySelector('guid').textContent, site + '/blog/mint')
  assert.equal(second.querySelector('guid').textContent, site + '/blog/basil')
  assert.equal(second.querySelector('pubDate').textContent, 'Sun, 01 Mar 2026 08:00:00 GMT')
  for (const key of ['title', 'description', 'author'])
    assert.equal(second.querySelector(key).textContent, post[key])
  assert.equal(second.querySelector('category').textContent, post.tags[0])
  for (const publishedAt of ['2026-01-01T24:00:00Z', '2026-02-31T12:00:00Z', '2026-03-01 09:00'])
    assert.throws(() => rss([{ ...post, publishedAt }], site), /basil.md.*publishedAt/)
  assert.throws(() => rss([{ ...post, title: 'A\u0000B' }], site), /Invalid XML/)
})

test('static feed uses the published collection and keeps user-owned files intact', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-feed-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const name of ['src', 'kiem.config.json'])
    cpSync(new URL('../examples/blog/' + name, import.meta.url), join(root, name), { recursive: true })
  const file = join(root, 'public/blog.xml')
  const read = () => readFileSync(file, 'utf8')
  async function check(slugs) {
    await prepareFeed(root)
    const source = read()
    await prepareFeed(root)
    assert.equal(read(), source)
    const reports = await buildSite(root)
    assert.ok(reports.every(r => r.jsBytes === 0 && r.mode === 'static'))
    const app = createApp(join(root, 'dist/client'), async () => undefined)
    const res = await app(new Request('https://example.org/blog.xml'))
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /^application\/xml/)
    assert.equal(await res.text(), source)
    assert.doesNotMatch(source, /Try mint|Unpublished notes/)
    const items = [...xml(source).querySelectorAll('item')]
    assert.deepEqual(items.map(i => i.querySelector('guid').textContent),
      slugs.map(s => 'https://example.org/blog/' + s))
    const page = await app(new Request('https://example.org/'))
    const home = new JSDOM(await page.text()).window.document
    assert.ok(home.querySelector('head link[rel="alternate"][type="application/rss+xml"][href="/blog.xml"]'))
    for (const item of items) {
      const link = item.querySelector('link').textContent
      assert.equal(link, item.querySelector('guid').textContent)
      assert.ok(home.querySelector('a[href="' + new URL(link).pathname + '"]'))
    }
  }
  await check(['basil', 'peas'])
  rmSync(join(root, 'src/content/Basil.md'))
  await check(['peas'])
  rmSync(join(root, 'src/content/peas.md'))
  await check([])
  const edited = read().replace('Garden notes', 'My feed')
  for (const custom of [edited, '<rss>My file</rss>']) {
    writeFileSync(file, custom)
    await assert.rejects(prepareFeed(root), /Refusing to overwrite/)
    assert.equal(read(), custom)
  }
})
