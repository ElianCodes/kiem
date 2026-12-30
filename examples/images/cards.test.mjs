import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { JSDOM } from 'jsdom'
import { prepareFeed } from '../blog/feed.mjs'
import { writeCards } from './cards.mjs'
import { analyze, buildSite } from '../../lib/build.js'
import { createApp } from '../../lib/http.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-card-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const name of ['src', 'kiem.config.json'])
    cpSync(new URL('../blog/' + name, import.meta.url), join(root, name), { recursive: true })
  return root
}

test('published pages, previews and feed follow the same posts', async t => {
  const root = project(t)
  const setting = join(root, 'src/cards.json')
  const config = JSON.parse(readFileSync(setting, 'utf8'))
  const save = enabled => writeFileSync(setting, JSON.stringify({ ...config, enabled }))
  const file = name => join(root, 'public/v1/generate/og', name + '.png')
  const content = name => join(root, 'src/content', name)
  save(true)
  await prepareFeed(root)
  assert.ok(!existsSync(file('mint')))
  const before = readFileSync(file('basil'))
  const stamp = statSync(file('peas')).mtimeMs
  const defaultCard = readFileSync(file('default'))
  const mint = JSON.parse(readFileSync(content('mint.json'), 'utf8'))
  writeFileSync(content('mint.json'), JSON.stringify({ ...mint, draft: false }))
  await prepareFeed(root)
  const published = readFileSync(file('mint'))
  const publishedReports = await buildSite(root)
  assert.ok(publishedReports.some(route => route.path === '/blog/mint'))
  const built = join(root, 'dist/client/v1/generate/og/mint.png')
  assert.deepEqual(readFileSync(built), published)
  writeFileSync(content('mint.json'), JSON.stringify(mint))
  await prepareFeed(root)
  assert.ok(!existsSync(file('mint')))
  assert.deepEqual(readFileSync(file('default')), defaultCard)
  await prepareFeed(root)
  assert.deepEqual(readFileSync(file('basil')), before)
  const data = JSON.parse(readFileSync(content('Basil.json'), 'utf8'))
  writeFileSync(content('Basil.json'), JSON.stringify({ ...data, title: 'A & B <C>' }))
  await prepareFeed(root)
  assert.notDeepEqual(readFileSync(file('basil')), before)
  assert.equal(statSync(file('peas')).mtimeMs, stamp)
  const reports = await buildSite(root)
  assert.ok(!existsSync(built))
  assert.ok(!reports.some(route => route.path === '/blog/mint'))
  assert.ok(reports.every(r => r.jsBytes === 0))
  const app = createApp(join(root, 'dist/client'), async () => undefined)
  for (const { path } of reports) {
    const res = await app(new Request('https://example.org' + path))
    const page = new JSDOM(await res.text()).window.document
    const link = page.querySelector('meta[property="og:image"]').content
    const slug = ['/blog/basil', '/blog/peas'].includes(path) ? path.split('/').pop() : 'default'
    assert.equal(link, 'https://example.org/v1/generate/og/' + slug + '.png')
    const image = await app(new Request(link))
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('content-type'), 'image/png')
    const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
    assert.deepEqual([meta.width, meta.height], [1200, 630])
  }
  const updated = readFileSync(file('basil'))
  rmSync(file('basil'))
  const bad = await analyze(root, { links: true })
  assert.ok(bad.some(r => r.links.some(l => l.problem && l.target.endsWith('/basil.png'))))
  await prepareFeed(root)
  assert.deepEqual(readFileSync(file('basil')), updated)
  for (const ext of ['md', 'json']) renameSync(content('Basil.' + ext), content('Fresh.' + ext))
  await prepareFeed(root)
  assert.ok(existsSync(file('fresh')) && !existsSync(file('basil')))
  rmSync(content('Fresh.md'))
  await prepareFeed(root)
  assert.ok(!existsSync(file('fresh')))
  writeFileSync(file('default'), 'edited')
  await assert.rejects(prepareFeed(root), /Refusing to overwrite/)
  save(false)
  await prepareFeed(root)
  assert.equal(readFileSync(file('default'), 'utf8'), 'edited')
  assert.ok(!existsSync(file('peas')))
})

test('a late edit or invalid renderer cannot replace an earlier card in a batch', async t => {
  const root = project(t)
  const cards = ['default', 'notes'].map(id => ({ id, title: 'Garden', label: 'New' }))
  const file = id => join(root, 'public/v1/generate/og', id + '.png')
  await writeCards(root, cards)
  const first = readFileSync(file('default'))
  const render = async ({ id }) => {
    if (id === 'notes') writeFileSync(file('notes'), 'author edit')
    return first
  }
  await assert.rejects(writeCards(root, cards, { render, revision: 'new renderer' }), /Refusing to overwrite changed file/)
  assert.equal(readFileSync(file('notes'), 'utf8'), 'author edit')
  assert.deepEqual(readFileSync(file('default')), first)
  const wrongSize = () => sharp(first).resize(600).png().toBuffer()
  await assert.rejects(writeCards(root, [cards[0]], { render: wrongSize, revision: 'new renderer' }), /1200×630 PNG/)
  assert.deepEqual(readFileSync(file('default')), first)
})

test('card keys include font revision and refuse duplicate, unsafe and unowned paths', async t => {
  const root = project(t)
  const card = { id: 'notes', title: 'New notes', label: 'Garden' }
  const run = revision => writeCards(root, [card], { revision })
  assert.equal((await run('a')).rendered, 1)
  assert.equal((await run('a')).rendered, 0)
  assert.equal((await run('b')).rendered, 1)
  await assert.rejects(writeCards(root, [card, card]), /duplicate/)
  await assert.rejects(writeCards(root, [{ ...card, id: '../notes' }]), /Invalid/)
  const path = join(root, 'public/v1/generate/og/mine.png')
  writeFileSync(path, 'mine')
  await assert.rejects(writeCards(root, [{ ...card, id: 'mine' }]), /Refusing/)
  assert.equal(readFileSync(path, 'utf8'), 'mine')
})
