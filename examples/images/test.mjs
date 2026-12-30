import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { JSDOM } from 'jsdom'
import { buildSite, analyze } from '../../lib/build.js'
import { createApp } from '../../lib/http.js'
import { compile, render } from '../../lib/template.js'
import { prepare } from './prepare.mjs'

test('orient before sizing, reuse variants and clean up only owned files', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-images-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'src/photo.jpg')
  mkdirSync(join(root, 'src'))
  const photo = color => sharp({ create: { width: 240, height: 600, channels: 3, background: color } })
    .withMetadata({ orientation: 6 }).jpeg().toFile(file)
  const config = { hero: { file: 'photo.jpg', alt: 'A "tree" & sky' }, detail: { file: null, alt: '' } }
  const save = () => writeFileSync(join(root, 'sources.json'), JSON.stringify(config))
  save()
  await assert.rejects(prepare(root), /Missing local image src\/photo.jpg/)
  await photo('green')
  const first = await prepare(root)
  assert.deepEqual(first.hero.map(i => [i.width, i.height]), [[400, 160], [600, 240]])
  const path = item => join(root, 'public', item.url)
  for (const item of [...first.hero, ...first.detail]) {
    const meta = await sharp(path(item)).metadata()
    assert.deepEqual([meta.width, meta.height], [item.width, item.height])
  }
  const component = join(root, 'src/components/Views.kiem')
  const markup = readFileSync(component, 'utf8')
  assert.match(markup, /alt="A &quot;tree&quot; &amp; sky"/)
  assert.match(markup, /alt=""/)
  assert.equal((await prepare(root)).encoded, 0)
  const manifest = join(root, '.kiem/views.json')
  const cache = JSON.parse(readFileSync(manifest, 'utf8'))
  Object.values(cache.cache)[0].height = '160" data-edited="true'
  writeFileSync(manifest, JSON.stringify(cache))
  assert.equal((await prepare(root)).encoded, 1)
  assert.equal(readFileSync(component, 'utf8'), markup)
  const custom = join(root, 'public/_views/custom.png')
  writeFileSync(custom, 'mine')
  await photo('blue')
  const second = await prepare(root)
  assert.equal(second.encoded, 2)
  assert.deepEqual(second.detail, first.detail)
  assert.equal(existsSync(path(first.hero[0])), false)
  assert.equal(readFileSync(custom, 'utf8'), 'mine')
  delete config.detail.alt
  save()
  await assert.rejects(prepare(root), /alt text/)
  assert.equal(existsSync(path(second.hero[0])), true)
  writeFileSync(component, 'mine')
  await assert.rejects(prepare(root), /Edited/)
})

test('nested articles share candidates and keep public originals across rebuilds', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-view-article-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages/articles'), { recursive: true })
  mkdirSync(join(root, 'public'))
  for (const page of ['index', 'articles/basil'])
    writeFileSync(join(root, 'src/pages', page + '.kiem'), '<h1>Garden</h1><Views /><a href="/original.png">Original</a>')
  const alt = 'Blue sky'
  writeFileSync(join(root, 'sources.json'), JSON.stringify({
    hero: { file: 'sky.png', alt }, detail: { file: 'sky.png', alt: '' },
  }))
  const photo = color => sharp({ create: { width: 900, height: 450, channels: 3, background: color } }).png().toBuffer()
  const original = await photo('blue')
  writeFileSync(join(root, 'public/original.png'), original)
  writeFileSync(join(root, 'src/sky.png'), original)
  const first = await prepare(root)
  assert.deepEqual(first.hero.map(item => item.width), [400, 800, 900])
  assert.deepEqual(first.detail, first.hero.slice(0, 2))
  assert.equal(first.encoded, 3)
  const reports = await buildSite(root)
  assert.equal(reports.length, 2)
  const app = createApp(join(root, 'dist/client'), async () => undefined)
  const get = path => app(new Request('https://example.test' + path))
  for (const route of reports) {
    assert.equal(route.jsBytes, 0)
    const { window } = new JSDOM(await (await get(route.path)).text())
    const [hero, detail] = window.document.images
    assert.equal(hero.getAttribute('alt'), alt)
    assert.equal(detail.getAttribute('alt'), '')
    assert.equal(hero.getAttribute('fetchpriority'), 'high')
    assert.equal(hero.hasAttribute('loading'), false)
    assert.equal(detail.getAttribute('loading'), 'lazy')
    for (const [image, variants, width] of [[hero, first.hero, 800], [detail, first.detail, 400]]) {
      const last = variants.at(-1)
      assert.equal(image.getAttribute('src'), last.url)
      assert.deepEqual([image.width, image.height], [last.width, last.height])
      assert.equal(image.getAttribute('srcset'), variants.map(v => v.url + ' ' + v.width + 'w').join(', '))
      assert.equal(image.getAttribute('sizes'), `(max-width: ${width}px) 100vw, ${width}px`)
    }
    window.close()
  }
  for (const candidate of first.hero) {
    const response = await get(candidate.url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/webp')
    const info = await sharp(Buffer.from(await response.arrayBuffer())).metadata()
    assert.deepEqual([info.width, info.height], [candidate.width, candidate.height])
  }
  const missing = first.hero[0].url
  rmSync(join(root, 'public', missing))
  const broken = await analyze(root, { links: true })
  assert.ok(broken.every(route => route.links.some(link => link.target === missing && link.kind === 'broken')))
  assert.equal((await prepare(root)).encoded, 1)
  const fixed = await analyze(root, { links: true })
  assert.ok(fixed.every(route => route.links.every(link => link.kind === 'file')))
  writeFileSync(join(root, 'src/sky.png'), await photo('green'))
  await prepare(root)
  await buildSite(root)
  assert.equal((await get(missing)).status, 404)
  assert.deepEqual(Buffer.from(await (await get('/original.png')).arrayBuffer()), original)
  const unsafe = compile('<img alt="Sky" data-bind-srcset="set">', 'page.kiem')
  assert.throws(() => render(unsafe, { set: '/a.webp 1x, /b.webp 2x' }),
    error => error.diagnostic.code === 'UNSAFE_ATTRIBUTE')
})

test('dev refreshes image markup and files after a source edit', async t => {
  const { watchExample } = await import('../run.mjs')
  const { cpSync } = await import('node:fs')
  const { setTimeout: delay } = await import('node:timers/promises')
  const root = mkdtempSync(join(tmpdir(), 'kiem-view-dev-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const name of ['src/pages', 'kiem.config.json', 'sources.json'])
    cpSync(new URL(name, import.meta.url), join(root, name), { recursive: true })
  const { vite, close } = await watchExample('images', root, 0)
  try {
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const get = async () => (await fetch(origin)).text()
    const first = await get()
    const src = page => page.match(/<img src="([^"]+)"/)[1]
    assert.equal((await fetch(origin + src(first))).status, 200)
    const file = join(root, 'sources.json')
    const config = JSON.parse(readFileSync(file, 'utf8'))
    const photo = color => sharp({ create: { width: 256, height: 128, channels: 3, background: color } })
      .jpeg().toFile(join(root, 'src/new.jpg'))
    await photo('green')
    config.hero = { file: 'new.jpg', alt: 'Green' }
    writeFileSync(file, JSON.stringify(config))
    async function changed(old) {
      for (let i = 0; i < 80; i++) {
        const html = await get()
        if (html.includes('alt="Green"') && src(html) !== src(old) &&
          (await fetch(origin + src(html))).ok) return html
        await delay(75)
      }
      assert.fail('Expected new markup and asset')
    }
    const second = await changed(first)
    await photo('blue')
    await changed(second)
    assert.equal(existsSync(join(root, 'public', src(second))), false)
  } finally { await close() }
})
