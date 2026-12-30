import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { prepareFeed } from '../blog/feed.mjs'
import { watchExample } from '../run.mjs'
import { analyze, buildSite } from '../../lib/build.js'
import { files } from '../../lib/route-files.js'

// Run with the optional image dependencies. Keep Sharp out of the core suite.
test('one blog edit updates page data, feed and card before the next sitemap build', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-prepare-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const name of ['src', 'kiem.config.json'])
    cpSync(new URL('../blog/' + name, import.meta.url), join(root, name), { recursive: true })
  const file = name => join(root, name)
  const read = name => readFileSync(file(name), 'utf8')
  const write = (name, value) => writeFileSync(file(name), JSON.stringify(value))
  write('src/cards.json', { ...JSON.parse(read('src/cards.json')), enabled: true })
  const card = name => 'public/v1/generate/og/' + name + '.png'
  const metadata = 'src/content/Basil.json'
  const data = JSON.parse(read(metadata))
  const failures = []
  const start = performance.now()
  const { vite, close } = await watchExample('blog', root, 0, error => failures.push(error))
  const ready = performance.now()
  const get = path => fetch('http://127.0.0.1:' + vite.httpServer.address().port + path)
  const wait = async predicate => {
    for (let n = 0; n < 100; n++) {
      if (await predicate()) return
      await delay(80)
    }
    assert.fail('Timed out waiting for the published set. ' + failures.join(' '))
  }
  let editMs
  try {
    const original = readFileSync(file(card('basil')))
    const unchanged = statSync(file(card('peas'))).mtimeMs
    write(metadata, { ...data, title: '' })
    await wait(() => failures.some(error => error.includes('Basil.md')))
    assert.deepEqual(readFileSync(file(card('basil'))), original)
    const changed = performance.now()
    write(metadata, { ...data, title: 'The herb garden' })
    await wait(() => read('public/blog.xml').includes('The herb garden'))
    editMs = performance.now() - changed
    const html = await (await get('/blog/basil/')).text()
    assert.match(html, /<title>The herb garden<\/title>/)
    assert.ok(html.includes('https://example.org/v1/generate/og/basil.png'))
    const updated = readFileSync(file(card('basil')))
    assert.notDeepEqual(updated, original)
    assert.deepEqual(Buffer.from(await (await get('/v1/generate/og/basil.png')).arrayBuffer()), updated)
    assert.equal(statSync(file(card('peas'))).mtimeMs, unchanged)
    renameSync(file(metadata), file('src/content/green.json'))
    renameSync(file('src/content/Basil.md'), file('src/content/green.md'))
    await wait(() => read('public/blog.xml').includes('/blog/green') && existsSync(file(card('green'))))
    assert.ok(!existsSync(file(card('basil'))))
    assert.match(await (await get('/blog/green/')).text(), /<title>The herb garden<\/title>/)
    write('kiem.config.json', { site: 'https://garden.example', markdown: true })
    await wait(() => read('public/blog.xml').includes('https://garden.example/blog/green'))
    assert.ok((await (await get('/blog/green/')).text()).includes('https://garden.example/v1/generate/og/green.png'))
    rmSync(file('src/content/green.md'))
    await wait(() => !read('public/blog.xml').includes('/blog/green') && !existsSync(file(card('green'))))
    assert.equal((await get('/blog/green/')).status, 404)
    writeFileSync(file('public/manual.txt'), 'Keep me')
    const stamp = statSync(file('public/blog.xml')).mtimeMs
    await delay(300)
    assert.equal(statSync(file('public/blog.xml')).mtimeMs, stamp)
  } finally { await close() }
  const warm = performance.now()
  await prepareFeed(root)
  const prepared = performance.now()
  const reports = await analyze(root, { links: true })
  assert.ok(reports.every(r => r.jsBytes === 0 && !r.links.some(link => link.problem)))
  const build = performance.now()
  await buildSite(root)
  const done = performance.now()
  const client = file('dist/client')
  const snapshot = () => [...files(client)].map(name => [name, readFileSync(join(client, name))])
  const first = snapshot()
  const sitemap = read('dist/client/sitemap.xml')
  assert.ok(sitemap.includes('https://garden.example/blog/peas/'))
  assert.doesNotMatch(sitemap, /blog\/(green|basil)/)
  assert.equal(read('dist/client/manual.txt'), 'Keep me')
  assert.equal(read('dist/client/blog.xml'), read('public/blog.xml'))
  await prepareFeed(root)
  await buildSite(root)
  assert.deepEqual(snapshot(), first)
  t.diagnostic('Milliseconds ' + JSON.stringify({
    startDev: Math.round(ready - start), editThroughFeed: Math.round(editMs),
    warmPrepare: Math.round(prepared - warm), check: Math.round(build - prepared), build: Math.round(done - build),
  }))
})
