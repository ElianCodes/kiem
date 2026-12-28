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
