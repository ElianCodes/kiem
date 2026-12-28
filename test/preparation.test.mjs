import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, writeFileSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { watchExample } from '../examples/run.mjs'
import { buildSite, analyze } from '../lib/build.js'

test('blog dev regenerates RSS across edits, failed input, rename and removal',
  { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
    const root = mkdtempSync(join(tmpdir(), 'kiem-prep-'))
    t.after(() => rmSync(root, { force: true, recursive: true }))
    for (const name of ['src', 'kiem.config.json'])
      cpSync(new URL('../examples/blog/' + name, import.meta.url), join(root, name), { recursive: true })
    const errors = []
    const { vite, close } = await watchExample('blog', root, 0, message => errors.push(message))
    const get = async path => (await fetch('http://127.0.0.1:' + vite.httpServer.address().port + path)).text()
    const content = name => join(root, 'src/content', name)
    const feed = join(root, 'public/blog.xml')
    const read = () => readFileSync(feed, 'utf8')
    const original = read()
    const metadata = content('Basil.json')
    const data = JSON.parse(readFileSync(metadata, 'utf8'))
    const wait = async predicate => {
      for (let i = 0; i < 80; i++) {
        if (await predicate()) return
        await delay(75)
      }
      assert.fail('Timed out waiting for dev update. ' + errors.join(' '))
    }
    try {
      assert.equal(await get('/blog.xml'), original)
      writeFileSync(metadata, JSON.stringify({ ...data, title: '' }))
      await wait(() => errors.some(s => s.includes('Basil.md')))
      assert.equal(read(), original)
      writeFileSync(metadata, JSON.stringify({ ...data, title: 'Harvest basil' }))
      await wait(() => read().includes('Harvest basil'))
      assert.match(await get('/blog/basil/'), /Harvest basil/)
      assert.equal(await get('/blog.xml'), read())
      renameSync(metadata, content('new.json'))
      renameSync(content('Basil.md'), content('new.md'))
      await wait(() => read().includes('/blog/new') && !read().includes('/blog/basil'))
      assert.match(await get('/'), /blog\/new/)
      writeFileSync(join(root, 'kiem.config.json'), '{"site":"https://other.example","markdown":true}')
      await wait(() => read().includes('https://other.example/blog/new'))
      rmSync(content('new.md'))
      await wait(() => !read().includes('/blog/new'))
      const time = statSync(feed).mtimeMs
      writeFileSync(join(root, 'public/mine.txt'), 'mine')
      await delay(300)
      assert.equal(statSync(feed).mtimeMs, time)
    } finally { await close() }
    const reports = await analyze(root, { links: true })
    assert.ok(reports.every(r => r.jsBytes === 0 && !r.links.some(l => l.problem)))
    await buildSite(root)
    const output = name => readFileSync(join(root, 'dist/client', name), 'utf8')
    assert.equal(output('mine.txt'), 'mine')
    assert.equal(output('blog.xml'), read())
    assert.match(output('sitemap.xml'), /other.example\/blog\/peas/)
    assert.doesNotMatch(output('sitemap.xml'), /blog\/(new|basil)/)
  })
