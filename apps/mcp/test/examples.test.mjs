import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { exampleSet } from '../../../scripts/docs/examples.mjs'
import { root } from '../../../scripts/docs/index.mjs'
import { catalog } from '../src/catalog.js'
import examples from '../src/examples.json' with { type: 'json' }
import indexes from '../src/indexes.json' with { type: 'json' }

const lookup = catalog(indexes, {}, examples)
const get = (query, args) => lookup('get_examples', { query, ...args })
const first = indexes.find(index => index.version === '0.0.1-alpha.4')
const main = indexes.find(index => index.version === 'main')

test('a public example never silently switches releases or sends unreviewed sources', () => {
  const match = get('conditional visibility', { version: 'v' + first.version })
  assert.equal(match.version, first.version)
  assert.equal(match.revision, first.revision)
  assert.match(match.results[0].files['src/pages/index.kiem'], /drops < 0/)
  assert.equal(get('negative counter', { version: 'v0.0.1-alpha.2' }).error, 'unsupported_version')
  assert.equal(get('native-form', { version: 'main', revision: first.revision }).error, 'revision_mismatch')
  assert.equal(catalog(indexes, {}, { main: examples[first.version] })('get_examples',
    { query: 'native-form', version: 'main' }).error, 'examples_unavailable')
  for (const query of ['../.env', 'https://other.invalid/private', ' ', 'constructor', 'data-fictional', 'menu', 'migration']) {
    const miss = get(query, { version: first.version })
    assert.deepEqual(miss.results, [])
    assert.equal(miss.status, 'no_documented_match')
  }
  for (const { version, revision } of indexes) {
    const recipes = examples[version].recipes
    assert.equal(new Set(recipes.map(e => e.id)).size, recipes.length)
    for (const recipe of recipes) {
      assert.ok(recipe.source.includes('/' + revision + '/'), recipe.source)
      assert.ok(['runnable', 'partial', 'intentional-failure'].includes(recipe.kind))
      assert.ok(recipe.verification.manual && recipe.browser)
      assert.ok(Buffer.byteLength(JSON.stringify(recipe)) < 16384)
      assert.ok(!JSON.stringify(recipe.files).includes('kiem @src/'))
      assert.ok(recipe.setup.commands.every(command => !command.includes('latest')))
    }
  }
})

test('ambiguous terms give distinguishable cases and errors stay paired with fixes', () => {
  const forms = get('form')
  assert.equal(forms.defaulted, true)
  assert.deepEqual(forms.results.map(r => r.id), ['native-form', 'static-json'])
  assert.deepEqual(get('form', { limit: 1 }).results, [forms.results[0]])
  assert.equal(get('submit JSON').results[0].id, 'static-json')
  assert.equal(get('static json client').results[0].kind, 'runnable')
  assert.equal(get('static-json', { version: '0.0.1-alpha.6' }).results[0].kind, 'partial')
  assert.equal(get('static page with a loader').results[0].id, 'static-loader')
  assert.equal(get('counter', { limit: 1 }).results[0].id, 'counter')
  assert.equal(get('negative counter').results[0].id, 'visibility')
  assert.equal(get('accessible disclosure').results[0].id, 'disclosure')
  assert.equal(get('migration').results[0].id, 'migration')
  const [exercise] = get('posts.title').results
  assert.equal(exercise.kind, 'intentional-failure')
  assert.equal(exercise.expected, 'UNKNOWN_PROPERTY')
  assert.match(exercise.files['src/pages/blog.page.ts'], /Sow basil/)
  assert.match(exercise.files['src/pages/blog.kiem'], /posts\.title/)
  assert.match(exercise.correction['src/pages/blog.kiem'], /post\.title/)
})

test('a missing or altered source file cannot produce a verified recipe', () => {
  for (const replacement of ['', '<form></form>']) {
    assert.throws(() => exampleSet(main, path => path === 'examples/forms/src/pages/signup.kiem'
      ? replacement : readFileSync(root + path, 'utf8')), /Missing example file|Signup source drift/)
  }
})
