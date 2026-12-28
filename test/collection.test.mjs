import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { collect } from '../examples/blog/src/collection.ts'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'

const metadata = { title: 'Sow basil', date: '2024-02-29' }
const row = { source: 'Basil.md', ...metadata, content: 'Seeds' }

test('a shared collection validates sources and preserves deterministic list and tag order', () => {
  const entries = [
    { ...row, source: 'mint.md', tags: ['Tea', 'HERBS'] },
    { ...row, tags: ['KitchenGarden', 'Kitchen Garden', 'herbs'] },
    { ...row, source: 'zest.md', date: '2024-03-01' },
  ]
  const aliases = new Map([['kitchengarden', 'kitchen garden']])
  const result = collect(entries, aliases)
  assert.deepEqual(result, collect([...entries].reverse(), aliases))
  assert.deepEqual(result.posts.map(p => p.slug), ['zest', 'basil', 'mint'])
  assert.deepEqual(result.tags.map(t => t.tag), ['kitchen-garden', 'herbs', 'tea'])
  assert.equal(result.tags[0].posts.length, 1)
  assert.equal(result.tags[1].posts[0], result.bySlug.get('basil'))
  assert.throws(() => collect([row, { ...row, source: 'other/basil.md' }]), /other\/basil.md.*duplicate slug.*Basil.md/)
  for (const [invalid, message] of [
    [{ title: undefined }, /Basil.md.*title/], [{ date: '2025-02-29' }, /Basil.md.*date/],
    [{ draft: 'false' }, /Basil.md.*boolean/], [{ tags: ['one two', 'one-two'] }, /Basil.md.*conflicting tag/],
    [{ source: 'two words.md' }, /two words.md.*slug/],
  ]) assert.throws(() => collect([{ ...row, ...invalid }]), message)
})

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-collection-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['src', 'kiem.config.json'])
    cpSync(new URL('../examples/blog/' + name, import.meta.url), join(root, name), { recursive: true })
  return root
}

test('rebuild keeps the archive, links, output, manifest and sitemap in sync', async t => {
  const root = fixture(t)
  const file = name => join(root, 'src/content', name)
  const read = name => readFileSync(join(root, 'dist', name), 'utf8')
  const paths = reports => reports.map(r => r.path).sort()
  async function check(expected) {
    const reports = await buildSite(root)
    assert.deepEqual(paths(reports), expected)
    assert.ok(reports.every(r => r.mode === 'static' && r.jsBytes === 0))
    assert.deepEqual(paths(JSON.parse(read('kiem-manifest.json')).routes), expected)
    const sitemap = read('client/sitemap.xml')
    assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]).sort(),
      expected.map(path => 'https://example.org' + (path === '/' ? '/' : path + '/')))
    const home = read('client/index.html')
    assert.equal(home.includes('No notes yet.'), expected.length === 1)
    assert.doesNotMatch(home, /Try mint|Unpublished notes|\/tea/)
    for (const path of ['/blog/basil', '/blog/peas', '/blog/mint', '/blog/tags/herbs', '/blog/tags/kitchen-garden', '/blog/tags/tea']) {
      assert.equal(home.includes('href="' + path + '"'), expected.includes(path), path)
      assert.equal(existsSync(join(root, 'dist/client', path, 'index.html')), expected.includes(path), path)
    }
    const analyzed = await analyze(root, { links: true })
    assert.deepEqual(paths(analyzed), expected)
    assert.ok(analyzed.every(r => r.links?.every(link => link.kind !== 'broken')))
  }

  const mixed = ['/', '/blog/basil', '/blog/peas', '/blog/tags/herbs', '/blog/tags/kitchen-garden']
  await check(mixed)
  await check(mixed)
  assert.match(read('client/blog/basil/index.html'), /<strong>sunny<\/strong>/)
  for (const name of ['Basil.md', 'Basil.json', 'peas.md', 'peas.json']) rmSync(file(name))
  await check(['/']) // draft only
  rmSync(file('mint.md'))
  rmSync(file('mint.json'))
  await check(['/']) // empty
  writeFileSync(file('Basil.md'), 'New body')
  await assert.rejects(buildSite(root), /Basil.md.*missing.*Basil.json/)
  writeFileSync(file('Basil.json'), JSON.stringify(metadata))
  await check(['/', '/blog/basil'])
  assert.match(read('client/blog/basil/index.html'), /New body/)
  writeFileSync(file('Basil.json'), JSON.stringify({ ...metadata, draft: true }))
  await check(['/'])
  writeFileSync(file('Basil.json'), JSON.stringify(metadata))
  await check(['/', '/blog/basil'])
  rmSync(file('Basil.md'))
  await check(['/'])
})

test('editing shared metadata updates list, detail and tag archive in one running dev server',
  { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
    const root = fixture(t)
    const dev = await createDevServer(root, 0)
    try {
      await dev.listen()
      const origin = 'http://127.0.0.1:' + dev.httpServer.address().port
      const pages = ['/', '/blog/basil/', '/blog/tags/kitchen-garden/']
      async function contains(title) {
        const responses = await Promise.all(pages.map(async path => {
          const res = await fetch(origin + path)
          return res.ok && (await res.text()).includes(title)
        }))
        return responses.every(Boolean)
      }
      assert.ok(await contains('Sow basil'))
      const path = join(root, 'src/content/Basil.json')
      const data = JSON.parse(readFileSync(path, 'utf8'))
      writeFileSync(path, JSON.stringify({ ...data, title: 'Harvest basil' }))
      for (let i = 0; i < 50; i++) {
        if (await contains('Harvest basil')) return
        await delay(100)
      }
      assert.fail('Expected new title in every view')
    } finally { await dev.close() }
  })
