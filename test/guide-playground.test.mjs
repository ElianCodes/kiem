import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { playgroundGuide } from '../scripts/docs/guide-playground.mjs'
import { decodeShare } from '../apps/playground/browser/share.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
function edited(file, before, after) {
  return playgroundGuide(path => path === file ? read(path).replace(before, after) : read(path))
}

test('guide links follow only the selected source, style and data fixtures', () => {
  const guide = playgroundGuide(read)
  assert.equal(guide, read('site/src/content/guide.md'))
  const drafts = source => [...source.matchAll(/\((https:\/\/play\.kiem\.build\/#code=[^)]+)\)/g)]
    .map(match => decodeShare(new URL(match[1]).hash))
  const [counter, broken] = drafts(guide)
  const [renamed, unchanged] = drafts(edited('starter/src/components/Counter.kiem', 'Add one', 'Add a point'))
  assert.equal(renamed.template, counter.template.replace('Add one', 'Add a point'))
  assert.deepEqual(unchanged, broken)
  const [styled] = drafts(edited('starter/public/style.css', '4.5rem/.95 var(--mono)', '3.5rem/.95 var(--mono)'))
  assert.notEqual(styled.css, counter.css)
  const [, fixture] = drafts(edited('site/src/content/docs/diagnostics.md', 'Sow basil', 'Plant beans'))
  assert.deepEqual(JSON.parse(fixture.data), { posts: [{ title: 'Plant beans' }] })
})

test('the guide build rejects drift in selected fences, diagnostics and the Playground byte limit', () => {
  assert.throws(() => edited('starter/src/content/guide.md', '@src/components/Counter.kiem', 'excerpt'), /Expected one/)
  assert.throws(() => edited('site/src/content/docs/diagnostics.md', '{{ posts.title }}', '{{ post.title }}'), /UNKNOWN_PROPERTY/)
  assert.throws(() => edited('site/src/content/docs/diagnostics.md', '{{ posts.title }}', '{{ missing }}'), /documented edit/)
  assert.throws(() => edited('starter/src/components/Counter.kiem', 'Add one', 'é'.repeat(20_001)), /Project too large/)
})
