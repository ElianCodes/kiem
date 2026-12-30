import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { analyze, buildSite } from '../../lib/build.js'
import { createApp } from '../../lib/http.js'
import { add } from '../../lib/scaffold.js'
import { prepareBlogCards } from './preset-cards.mjs'

test('the blog preset keeps article PNGs, tag aliases and archives in step through withdrawal', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-preset-cards-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const site = 'https://garden.example'
  const alias = '/blog/tags/wintertea'
  const tag = '/blog/tags/winter%20tea'
  const image = slug => '/v1/generate/og/' + slug + '.png'
  const config = {
    site, node: true, trailingSlash: 'never', redirects: [{ from: alias, to: tag, status: 301 }],
    blog: { title: 'Field notes', tags: { aliases: { wintertea: 'winter tea' }, indexFrom: 2 },
      rss: '/feed.xml', markdown: true, socialImage: image('{slug}') },
  }
  const json = (file, value) => writeFileSync(join(root, file), JSON.stringify(value))
  json('kiem.config.json', config)
  add(root, ['blog', 'node'])
  const source = 'src/content/blog/'
  const card = id => join(root, 'public', image(id))
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  const tea = { date: '2026-03-01', tags: ['Winter tea'], slug: 'mint' }
  writeFileSync(join(root, source + 'Herbs.md'), '# Leaves & flowers')
  json(source + 'Herbs.json', tea)
  const berry = join(root, source + 'Berry.md')
  writeFileSync(berry, '---\ndate: 2026-03-02\ntags: [wintertea]\n---\n# Berry tea')

  async function publish(count, rendered) {
    assert.deepEqual(await prepareBlogCards(root), { count, rendered })
    const checked = await analyze(root, { links: true })
    assert.deepEqual(checked.flatMap(r => r.links ?? []).filter(l => l.problem), [])
    const reports = await buildSite(root)
    assert.ok(reports.every(r => r.jsBytes === 0))
    const url = pathToFileURL(join(root, 'dist/server/entry.mjs'))
    url.searchParams.set('count', String(count))
    const { handler } = await import(url.href)
    const app = createApp(join(root, 'dist/client'), handler)
    const get = (path, method = 'GET') => app(new Request(site + path, { method }))
    const redirect = await get(alias)
    assert.equal(redirect.status, count ? 301 : 404)
    if (count) assert.equal(redirect.headers.get('location'), tag)
    const archive = await get(tag)
    assert.equal(archive.status, count ? 200 : 404)
    assert.equal((await archive.text()).includes('content="noindex"'), count === 1)
    assert.equal(read('sitemap.xml').includes(tag), count === 2)
    assert.equal((read('feed.xml').match(/<item>/g) ?? []).length, count)
    for (const [i, id] of ['berry', 'mint'].entries()) {
      const live = i < count
      assert.equal(existsSync(card(id)), live)
      const png = await get(image(id))
      assert.equal(png.status, live ? 200 : 404)
      assert.equal((await get('/blog/' + id)).status, png.status)
      assert.equal((await get('/blog/' + id + '.md')).status, png.status)
      if (!live) continue
      assert.ok(read('blog/' + id + '/index.html').includes('property="og:image" content="' + site + image(id) + '"'))
      assert.equal(png.headers.get('content-type'), 'image/png')
      const bytes = Buffer.from(await png.arrayBuffer())
      assert.deepEqual(bytes, readFileSync(card(id)))
      const meta = await sharp(bytes).metadata()
      assert.deepEqual([meta.width, meta.height], [1200, 630])
      const head = await get(image(id), 'HEAD')
      assert.equal(Number(head.headers.get('content-length')), bytes.length)
      assert.equal(head.body, null)
    }
  }

  await publish(2, 2)
  const original = readFileSync(card('mint'))
  const sibling = readFileSync(card('berry'))
  assert.equal((await prepareBlogCards(root)).rendered, 0)
  json(source + 'Herbs.json', { ...tea, title: 'Mint & honey' })
  assert.equal((await prepareBlogCards(root)).rendered, 1)
  const edited = readFileSync(card('mint'))
  assert.notDeepEqual(edited, original)
  assert.deepEqual(readFileSync(card('berry')), sibling)

  json(source + 'Herbs.json', { ...tea, draft: true })
  writeFileSync(card('mint'), 'manual edit')
  await assert.rejects(prepareBlogCards(root), /Refusing to withdraw changed file/)
  assert.equal(readFileSync(card('mint'), 'utf8'), 'manual edit')
  writeFileSync(card('mint'), edited)
  await publish(1, 0)
  rmSync(berry)
  json('kiem.config.json', { ...config, redirects: [] })
  await publish(0, 0)
})
