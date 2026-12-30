import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { analyzeDocument, componentFiles } from '../lib/editor.js'
import { discover } from '../lib/project.js'
import { make } from '../lib/scaffold.js'

const page = 'src/pages/index.kiem'
const card = 'src/components/Card.kiem'
const blog = 'src/components/blog/Card.kiem'
const shop = 'src/components/shop/Card.kiem'
const layout = 'src/layouts/Card.kiem'

function project(t, paths) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-component-paths-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, text) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  write(page, '<Card />')
  for (const path of paths) write(path, '<p>Card</p>')
  return { root, write, read: () => discover(root, async () => assert.fail('Unexpected loader')) }
}

test('discovery and the editor resolve the exact flat name and observe a rename', async t => {
  const { root, write, read } = project(t, [card])
  assert.equal((await read())[0].components.Card.file, card)
  assert.deepEqual([...componentFiles(root)], [['Card', card]])
  assert.throws(() => make(root, 'layout', 'Card'), e => e.diagnostic.code === 'DUPLICATE_COMPONENT')
  assert.throws(() => make(root, 'component', 'blog/Card'), e => e.diagnostic.code === 'INVALID_COMPONENT_NAME')
  for (const name of ['CARD', 'BlogCard']) {
    const source = '<' + name + ' />'
    write(page, source)
    const [diagnostic] = analyzeDocument(root, page, source)
    assert.equal(diagnostic.code, 'UNKNOWN_COMPONENT')
    await assert.rejects(read(), e => {
      assert.equal(e.diagnostic.code, diagnostic.code)
      assert.deepEqual(e.diagnostic.edit, diagnostic.edit)
      return true
    })
  }
  const renamed = 'src/components/BlogCard.kiem'
  renameSync(join(root, card), join(root, renamed))
  assert.deepEqual([...componentFiles(root)], [['BlogCard', renamed]])
  assert.equal((await read())[0].components.BlogCard.file, renamed)
  assert.deepEqual(analyzeDocument(root, page, '<BlogCard />'), [])
})

test('nested names stay invalid and the flat layout conflict reports both paths in either creation order', async t => {
  for (const paths of [[blog], [blog, shop], [card, layout], [card, blog, shop, layout]]) {
    for (const files of [paths, paths.toReversed()]) {
      const { root, read } = project(t, files)
      const nested = paths.filter(path => path === blog || path === shop)
      const expected = nested.map(file => ['INVALID_COMPONENT_NAME', file, undefined])
      if (paths.includes(layout)) expected.push(['DUPLICATE_COMPONENT', layout, card])
      await assert.rejects(read(), error => {
        const diagnostics = (error.errors ?? [error]).map(e => e.diagnostic)
        assert.deepEqual(diagnostics.map(d => [d.code, d.file, d.related?.[0].file]), expected)
        return true
      })
      // A partial editor index never promotes a nested file into a definition.
      assert.deepEqual([...componentFiles(root)], paths.includes(card) ? [['Card', card]] : [])
    }
  }
})

// Design comparison only. Group the entire path set before resolving a tag.
// Returning all paths for an ambiguous name makes a first-match fallback impossible.
function nestedCandidate(paths, tag) {
  const key = file => file.split('/').at(-1).slice(0, -5)
  const matches = paths.filter(file => key(file).toLowerCase() === tag.toLowerCase()).sort()
  if (matches.length > 1) return { conflict: matches }
  return matches.length && key(matches[0]) === tag ? { file: matches[0] } : undefined
}

test('the nested basename alternative must reject ambiguous groups before lookup', () => {
  const upper = 'src/components/shop/CARD.kiem'
  const renamed = 'src/components/shop/ShopCard.kiem'
  for (const [paths, expected] of [
    [[card], { file: card }],
    [[blog], { file: blog }],
    [[shop, blog], { conflict: [blog, shop] }],
    [[shop, blog, layout], { conflict: [blog, shop, layout] }],
    [[blog, upper], { conflict: [blog, upper] }],
    [[card, layout], { conflict: [card, layout] }],
    [[blog, renamed], { file: blog }],
    [[renamed], undefined],
  ]) {
    for (const order of [paths, paths.toReversed()]) assert.deepEqual(nestedCandidate(order, 'Card'), expected)
  }
  assert.equal(nestedCandidate([blog], 'CARD'), undefined)
  assert.deepEqual(nestedCandidate([blog, renamed], 'ShopCard'), { file: renamed })
})
