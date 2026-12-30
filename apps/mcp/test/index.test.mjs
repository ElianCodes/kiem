import test from 'node:test'
import assert from 'node:assert/strict'
import { checkIndex, expand, buildIndex } from '../../../scripts/docs/index.mjs'
import { checkText, exportsFor } from '../../../scripts/docs/text.mjs'
import { catalog } from '../src/catalog.js'
import indexes from '../src/indexes.json' with { type: 'json' }

test('a late retry cannot promote an older snapshot or leak main', () => {
  const lookup = catalog([...indexes].reverse())
  const args = { query: 'data-show' }
  const latest = lookup('search_docs', args)
  assert.equal(latest.version, '0.0.1-alpha.12')
  assert.equal(lookup('search_docs', { query: 'connect mcp cursor' }).results[0]?.id, 'build-with-ai#connect')
  assert.equal(lookup('search_docs', { query: 'i18n translations' }).results[0]?.id, 'routing#languages')
  const alpha11 = lookup('search_docs', { query: 'connect mcp cursor', version: 'v0.0.1-alpha.11' })
  assert.equal(alpha11.version, '0.0.1-alpha.11')
  assert.equal(alpha11.results[0]?.id, 'build-with-ai#connect')
  assert.notEqual(alpha11.revision, latest.revision)
  const alpha10 = lookup('search_docs', { query: 'data-json', version: 'v0.0.1-alpha.10' })
  assert.equal(alpha10.version, '0.0.1-alpha.10')
  assert.equal(alpha10.results[0]?.id, 'templates#bindings')
  assert.notEqual(alpha10.revision, latest.revision)
  const alpha9 = lookup('get_docs', { topic: 'routing#collection', version: 'v0.0.1-alpha.9' })
  assert.equal(alpha9.version, '0.0.1-alpha.9')
  assert.doesNotMatch(alpha9.markdown, /kiem add blog/)
  assert.equal(lookup('search_docs', { query: 'data-json', version: alpha9.version }).status, 'no_documented_match')
  const collection = lookup('get_docs', { topic: 'routing#collection', revision: latest.revision })
  assert.match(collection.markdown, /kiem add blog/)
  assert.match(collection.markdown, /kiem add docs/)
  assert.match(collection.scope, /presets/)
  for (const query of ['kiem list', 'kiem update', 'kiem remove', '@kiemlabs/markdown', '@kiemlabs/netlify'])
    assert.equal(lookup('search_docs', { query }).results[0]?.id, 'cli#extend', query)
  const alpha8 = lookup('get_docs', { topic: 'cli', section: 'extend', version: '0.0.1-alpha.8' })
  assert.equal(alpha8.version, '0.0.1-alpha.8')
  assert.doesNotMatch(alpha8.markdown, /kiem update/)
  for (const [query, id] of [
    ['kiem add blog', 'routing#collection'], ['kiem add docs', 'routing#collection'],
    ['GitHub starter', 'cli#create'], ['data-json', 'templates#bindings'],
    ['generator', 'deployment#generator'], ['generate social cards', 'routing#collection'],
    ['POST JSON body', 'forms#json'], ['boolean props', 'templates#props'],
    ['kiem add motion', 'cli#motion'], ['data-scroll', 'styling#presets'],
    ['--motion --source', 'cli#why'], ['motion css', 'styling#motion-css'],
    ['scroll-driven animations', 'styling#motion'],
    ['executionContext waitUntil', 'rendering#bindings'], ['local contact mock', 'forms#mock'],
  ]) assert.equal(lookup('search_docs', { query }).results[0]?.id, id, query)
  const alpha7 = lookup('search_docs', { query: 'kiem add motion', version: '0.0.1-alpha.7' })
  assert.equal(alpha7.version, '0.0.1-alpha.7')
  assert.equal(alpha7.results[0]?.id, 'cli#motion')
  const previous = lookup('search_docs', { query: 'kiem add motion', version: '0.0.1-alpha.6' })
  assert.equal(previous.status, 'no_documented_match')
  assert.deepEqual(lookup('search_docs', args), latest)
  assert.equal(lookup('search_docs', { ...args, version: 'v0.0.1-alpha.4' }).version, '0.0.1-alpha.4')
  assert.equal(lookup('search_docs', { ...args, version: 'v0.0.1-alpha.2' }).error, 'unsupported_version')
  assert.throws(() => catalog([...indexes, indexes[0]]), /Invalid snapshot/)
})

test('the site and Worker agree on main, malformed sources fail closed', () => {
  const index = buildIndex()
  assert.deepEqual(JSON.parse(JSON.stringify(index)), indexes.find(i => i.version === 'main'))
  assert.throws(() => checkIndex({ pages: [index.pages[0], index.pages[0]] }), /Duplicate ID/)
  assert.throws(() => expand('```ts @missing\n```', {}, 'https://kiem.build/'), /Missing/)
  const text = exportsFor(index)['llms-full.txt']
  assert.doesNotMatch(text, /@src\//)
  const response = new Response(text)
  checkText(response, text, index.revision, 'main')
  assert.throws(() => checkText(response, text, 'stale', 'main'), /revision mismatch/)
  assert.throws(() => checkText(new Response('', { headers: { 'content-type': 'text/html' } }),
    text, index.revision, 'main'), /plain-text/)
})

test('MCP main and text exports carry the guide examples while releases keep their original guide', () => {
  const guide = version => indexes.find(index => index.version === version).pages.find(p => p.id === 'guide')
  const current = guide('main')
  const original = guide('0.0.1-alpha.9')
  for (const id of ['guide#state', 'guide#fixes']) {
    const section = current.sections.find(s => s.id === id)
    const previous = original.sections.find(s => s.id === id)
    assert.match(section.markdown, /Open in Playground/)
    assert.doesNotMatch(previous.markdown, /Open in Playground/)
    if (id === 'guide#fixes') {
      assert.equal(section.kind, 'intentional-failure')
      assert.match(section.markdown, /<h2>{{ posts.title }}<\/h2>/)
      assert.equal(previous.examples.length, 0)
      assert.equal(previous.kind, 'reference')
    }
  }
})
