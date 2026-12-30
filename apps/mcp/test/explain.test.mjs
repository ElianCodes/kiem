import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../src/catalog.js'
import { validateTemplate, compilerBuild } from '../src/validate.js'
import indexes from '../src/indexes.json' with { type: 'json' }
import inventory from '../src/diagnostics.json' with { type: 'json' }

const lookup = catalog(indexes, inventory)
const explain = (code, phase, version) => lookup('explain_error', { code, phase, version })

test('diagnostic lookup is pinned to the same revision as documentation and refuses to guess', () => {
  for (const index of indexes) {
    const { version, revision } = index
    const ambiguous = explain('INVALID_SHOW', undefined, version)
    assert.equal(ambiguous.error, 'ambiguous_phase')
    assert.ok(ambiguous.phases.includes('validate') && ambiguous.phases.includes('compile'))
    assert.equal(ambiguous.examples, undefined)
    for (const { phase, source } of ambiguous.choices) {
      const match = explain('INVALID_SHOW', phase, version)
      assert.equal(match.status, 'explained')
      assert.equal(match.revision, revision)
      assert.equal(match.source, source)
      assert.ok(source.includes('/' + revision + '/src/'))
      assert.match(source, /#L[1-9]\d*$/)
    }
    assert.equal(explain('INVALID_SHOW', 'project', version).error, 'unsupported_phase')
    assert.equal(explain('NOT_A_KIEM_CODE', undefined, version).error, 'unknown_code')
    assert.equal(explain('constructor', undefined, version).error, 'unknown_code')
  }
  assert.equal(explain('MISSING_STATE', undefined, 'alpha.future').error, 'unsupported_version')
  assert.equal(lookup('explain_error', { code: 'MISSING_STATE', revision: '0'.repeat(40) }).error, 'revision_mismatch')
  assert.equal(explain('UNKNOWN_PROPERTY', 'compile', 'v0.0.1-alpha.4').error, 'unsupported_phase')
  assert.equal(explain('UNKNOWN_PROPERTY', 'compile', 'main').status, 'explained')
  assert.equal(explain('CONTENT_TRANSLATION_UNAVAILABLE', undefined, '0.0.1-alpha.4').error, 'unknown_code')
  assert.equal(explain('CONTENT_TRANSLATION_UNAVAILABLE', 'project', 'main').status, 'registered')
  for (const code of ['JS_BUDGET', 'UNMEASURED_JS', 'BROKEN_LINK', 'INVALID_TEXT_TARGET',
    'UNSAFE_ATTRIBUTE', 'INVALID_COMPONENT_NAME', 'REQUEST_ROUTE']) {
    const registration = explain(code, undefined, 'main')
    assert.ok(registration.choices?.length, code)
    for (const { phase } of registration.choices) {
      const r = explain(code, phase, 'main')
      assert.equal(r.status, 'registered')
      assert.equal(r.examples, undefined)
    }
  }
})

test('the installed compiler reproduces each reviewed example and its correction', async () => {
  const cases = [
    ['MISSING_STATE', 'validate'], ['UNKNOWN_STATE_KEY', 'validate'],
    ['INVALID_SHOW', 'compile'], ['INVALID_SHOW', 'validate'], ['UNKNOWN_PROPERTY', 'render'],
  ]
  for (const [code, phase] of cases) {
    const guide = explain(code, phase, compilerBuild.version)
    assert.equal(guide.revision, compilerBuild.revision)
    assert.equal(guide.status, 'explained')
    assert.ok(guide.meaning && guide.verify)
    assert.equal(guide.edit, undefined)
    assert.equal(guide.examples.length, code === 'UNKNOWN_PROPERTY' ? 2 : 1)
    for (const { before, after, data } of guide.examples) {
      const [d] = (await validateTemplate({ template: before, data })).diagnostics
      assert.equal(d.code, code)
      assert.equal(d.phase, phase)
      assert.equal((await validateTemplate({ template: after, data })).validated, true)
    }
  }
})
