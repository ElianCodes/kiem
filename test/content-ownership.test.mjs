import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { discover } from '../lib/project.js'
import { documentPlugin, readDocument } from '../lib/document.js'
import { add } from '../lib/scaffold.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-ownership-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function write(path, value) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value))
  }
  return { root, write }
}

test('nested outputs reject either side of a file and directory conflict before loading project code', async t => {
  const { root, write } = project(t)
  write('kiem.config.json', { site: 'https://example.org', blog: { rss: '/feeds/blog.xml' } })
  add(root, ['blog'])
  write('public/feed', 'Distinct sibling prefix')
  await buildSite(root)
  const previous = () => readFileSync(join(root, 'dist/client/feeds/blog.xml'), 'utf8')
  const baseline = previous()
  write('src/pages/index.kiem', '<main>Home</main>')
  write('src/pages/index.page.ts', 'throw new Error("loader ran")')
  const sentinel = async () => assert.fail('loader ran')
  for (const file of ['public/feeds', 'public/feeds/blog.xml/child']) {
    write(file, 'Conflict')
    const conflict = error => error.diagnostic.code === 'CONTENT_ARTIFACT_CONFLICT' &&
      error.diagnostic.related[0].file === file
    await assert.rejects(discover(root, sentinel), conflict)
    await assert.rejects(analyze(root), conflict)
    await assert.rejects(buildSite(root), conflict)
    assert.equal(previous(), baseline)
    rmSync(join(root, 'public/feeds'), { recursive: true })
  }
})

test('a route output and a public file cannot also be directories', async t => {
  const { root, write } = project(t)
  write('src/pages/guides.kiem', '<main>Guides</main>')
  for (const path of ['public/guides', 'public/guides/index.html/child']) {
    write(path, 'Conflict')
    const conflict = error => error.diagnostic.code === 'ASSET_CONFLICT' && error.message.includes('/guides/index.html')
    await assert.rejects(analyze(root), conflict)
    await assert.rejects(buildSite(root), conflict)
    rmSync(join(root, 'public/guides'), { recursive: true })
  }
})

test('dev serves a public Markdown export over its same-named source and keeps author files private',
  { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
    const { root, write } = project(t)
    write('kiem.config.json', { blog: { source: 'blog', markdown: true }, data: { talks: 'src/data/talks.json' } })
    add(root, ['blog'])
    write('blog/entry.md', '---\ndate: 2026-03-01\nprivate: hidden\n---\n# Entry\n\nPublic text\n')
    write('blog/editorial.txt', 'hidden')
    write('blog/draft.md', '---\ndate: 2026-01-01\ndraft: true\n---\n# Hidden')
    write('src/data/talks.json', [{ title: 'hidden' }])
    write('src/intro.md', '# Intro')
    write('src/intro.json', { private: 'hidden' })
    write('public/blog/banner.txt', 'public asset')
    const dev = await createDevServer(root, 0)
    try {
      await dev.listen()
      const get = path => fetch('http://127.0.0.1:' + dev.httpServer.address().port + path)
      assert.equal(await (await get('/blog/entry.md')).text(), '# Entry\n\nPublic text\n')
      assert.equal(await (await get('/blog/banner.txt')).text(), 'public asset')
      for (const path of ['/blog/editorial.txt', '/blog/draft.md?raw', '/src/data/talks.json', '/src/intro.json'])
        assert.equal((await get(path)).status, 404, path)
    } finally { await dev.close() }
  })

test('draft metadata cannot become a standalone page through an overlapping collection root', async t => {
  const { root, write } = project(t)
  write('kiem.config.json', { blog: true, docs: true })
  add(root, ['blog', 'docs'])
  await buildSite(root)
  const home = () => readFileSync(join(root, 'dist/client/blog/index.html'), 'utf8')
  const good = home()
  write('src/pages/notes/hidden.md', '---\ndraft: true\nprivate: hidden-field\n---\n# Editorial notes')
  write('src/pages/index.kiem', 'Home')
  write('src/pages/index.page.ts', 'throw new Error("never import")')
  const blocked = error => error.diagnostic.code === 'CONTENT_SOURCE' &&
    error.diagnostic.file === 'kiem.config.json' && !JSON.stringify(error.diagnostic).includes('hidden-field')
  for (const name of ['blog', 'docs']) {
    for (const source of ['src/pages/notes', './src/pages/', 'src', 'SRC/Pages/Notes', '.']) {
      write('kiem.config.json', { markdown: true, [name]: { source } })
      assert.throws(() => add(root, [name], true), blocked)
      await assert.rejects(analyze(root, { links: true }), blocked)
      await assert.rejects(buildSite(root), blocked)
      assert.equal(home(), good)
    }
  }
})

test('the document reader and browser plugin respect the build-only input boundary', async t => {
  const { root, write } = project(t)
  write('kiem.config.json', { markdown: true, data: { projects: 'src/projects.yaml' } })
  for (const dir of ['public', 'dist', '.kiem', 'node_modules']) {
    write(dir + '/bio.md', '# Bio')
    await assert.rejects(readDocument(root, dir + '/bio.md'), error => error.diagnostic.code === 'DOCUMENT_SOURCE')
  }
  write('src/bio.md', '# Bio')
  write('src/bio.json', { internal: true })
  write('src/projects.yaml', '[]')
  const plugin = documentPlugin(root)
  for (const file of ['bio.md#intro', 'bio.md?raw', 'bio.json?import', 'projects.yaml?raw']) {
    const path = join(root, 'src', file)
    assert.throws(() => plugin.load(path, { ssr: false }), error => error.diagnostic.code === 'DOCUMENT_CLIENT')
    assert.equal(plugin.load(path, { ssr: true }), undefined)
  }
  assert.equal(plugin.load(join(root, 'src/ordinary.json'), { ssr: false }), undefined)
})
