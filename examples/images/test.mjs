import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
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
