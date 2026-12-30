import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { readCollection } from '../lib/content-files.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-content-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (name, value) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, value)
  }
  return { root, write }
}

test('published links follow relative sources, explicit slugs, anchors, query strings and slash policy', async t => {
  const { root, write } = project(t)
  write('posts/group/a.md', '# First\n\n[Read](../b.md?tab=2#form) ![Image](../../public/cover.svg)')
  write('posts/b.md', '# Other\n\n## [Named section](#form)')
  write('posts/b.json', '{"slug":"a page"}')
  write('public/cover.svg', '<svg/>')
  const rows = await readCollection(root, 'posts', '/blog', 'article', 'never')
  assert.deepEqual(rows.map(row => row.doc.id), ['b', 'group/a'])
  assert.deepEqual(rows[0].sources, ['posts/b.md', 'posts/b.json'])
  const { doc, sources } = rows[1]
  assert.deepEqual(sources, ['posts/group/a.md', 'posts/b.md', 'public/cover.svg'])
  assert.equal(doc.links[0].href, '/blog/a%20page?tab=2#form')
  assert.equal(doc.images[0].href, '/cover.svg')
  assert.match(doc.content, /\(\/blog\/a%20page\?tab=2#form\)/)
  assert.match(doc.body.html, /href="\/blog\/a%20page\?tab=2#form"/)
})

test('links to missing, unpublished and renamed sections identify the referring line', async t => {
  const { root, write } = project(t)
  const read = () => readCollection(root, 'posts', '/docs', 'docs')
  const linkError = e => e.diagnostic.code === 'CONTENT_LINK' && e.diagnostic.file === 'posts/index.md' &&
    e.diagnostic.line === 3 && e.diagnostic.column === 1
  write('posts/index.md', '# Start\n\n[Read](./routes.md#file-routing)')
  await assert.rejects(read(), linkError)
  write('posts/routes.md', '---\ndraft: true\n---\n# Routes\n\n## File routing')
  await assert.rejects(read(), linkError)
  write('posts/routes.md', '# Routes\n\n## Renamed')
  await assert.rejects(read(), linkError)
  write('posts/routes.md', '# Routes\n\n## [Renamed](#file-routing)')
  assert.equal((await read())[0].doc.links[0].href, '/docs/routes/#file-routing')
  write('posts/index.md', '# Start\n\n![Image](../public/cover.svg)')
  await assert.rejects(read(), linkError)
})

test('source validation includes drafts and keeps IDs separate from slugs', async t => {
  const { root, write } = project(t)
  const read = source => readCollection(root, source, '/blog', 'article')
  write('posts/a.md', '# Page')
  write('posts/b.md', '---\nid: a\ndraft: true\n---\n# Pending')
  await assert.rejects(read('posts'), e => e.diagnostic.code === 'CONTENT_DUPLICATE_EDITION' &&
    e.diagnostic.file === 'posts/b.md' && e.diagnostic.related[0].file === 'posts/a.md')
  write('posts/b.md', '---\nslug: ../invalid\ndraft: true\n---\n# Pending')
  await assert.rejects(read('posts'), /Invalid slug/)
  write('posts/b.md', '---\nslug: a\ndraft: true\n---\n# Pending')
  assert.equal((await read('posts')).length, 1)
  for (const source of ['public', 'dist', '../posts', 'posts/../posts'])
    await assert.rejects(read(source), e => e.diagnostic.code === 'CONTENT_SOURCE')
})
