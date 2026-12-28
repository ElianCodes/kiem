import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { mount, parseShow, parseState, StateError } from '../lib/client.js'
import { compile, render, validate } from '../lib/template.js'

test('show predicates read current state and compare only matching scalar types', () => {
  const state = parseState('{"drops":0,"open":false,"status":"loading","$items":2}')
  for (const [source, expected] of [
    ['drops', false], ['!drops', true], [' ! open ', true], ['status', true],
    ['drops < 0', false], ['drops<=0', true], ['drops > -1', true], ['drops >= 1', false],
    ['$items >= 1.5e0', true], ['open === false', true], ['open !== true', true],
    ['status === "loading"', true], ['status !== "ready"', true], ['drops === -0', true],
  ]) assert.equal(parseShow(state, source)(), expected, source)

  const visible = parseShow(state, 'drops < 0')
  const ready = parseShow(state, 'status === "ready"')
  assert.equal(visible(), false)
  assert.equal(ready(), false)
  state.drops = -1
  state.status = 'ready'
  assert.equal(visible(), true)
  assert.equal(ready(), true)
})

test('show rejects arbitrary code, chained expressions, invalid literals and implicit conversions', () => {
  const state = { drops: 0, open: false, status: 'loading' }
  for (const source of [
    '', '!!open', 'drops++', 'drops = 1', 'drops == 1', 'drops != 1', 'open()', 'open.x', 'open["x"]',
    '0 < drops', 'drops > 0 && open', '!drops < 0', 'drops < 0 || open', 'drops < -1 < 0', 'drops < open',
    'drops <', 'drops < "0"', 'drops === "0"', 'drops >= 1e500', 'drops !== null', 'drops === []',
    'status > 1', 'status < "ready"', 'status === {}', 'open === 0', 'open === undefined',
  ]) {
    assert.throws(() => parseShow(state, source), error =>
      error instanceof StateError && error.diagnostic.code === 'INVALID_SHOW', source)
  }
  for (const key of ['constructor', 'toString', 'missing'])
    assert.throws(() => parseShow(state, key), error => error.diagnostic.code === 'UNKNOWN_STATE_KEY')
  assert.deepEqual(state, { drops: 0, open: false, status: 'loading' })
})

test('show respects nested scopes, model edits, string literals, negation and native resets', async t => {
  const { window } = new JSDOM(`<form data-state='{"n":0,"open":false,"label":"x"}'>
    <input type="number" data-model="n">
    <input type="checkbox" data-model="open">
    <input data-model="label">
    <p data-show="n &lt; 0">Negative</p>
    <p data-show="!open">Closed</p>
    <p data-show='label === "a &gt; b"'>Match</p>
    <section data-state='{"n":-10}'><p data-show="n < 0">Nested</p></section>
  </form>`)
  t.after(() => window.close())
  const doc = window.document
  const visibility = () => [...doc.querySelectorAll('p')].map(p => !p.hidden)
  mount(doc)
  assert.deepEqual(visibility(), [false, true, false, true])
  const [number, checkbox, text] = doc.querySelectorAll('input')
  number.value = '-2'
  number.dispatchEvent(new window.Event('input'))
  checkbox.click()
  text.value = 'a > b'
  text.dispatchEvent(new window.Event('input'))
  assert.deepEqual(visibility(), [true, false, true, true])
  doc.querySelector('form').reset()
  await Promise.resolve()
  assert.deepEqual(visibility(), [false, true, false, true])
})

test('initial visibility follows the composed scope, without rewriting unrelated markup', () => {
  const source = `<main data-state='{"n":0}'>
  <!-- 🌱 --> <svg viewBox="0 0 1 1"><path d="M0 0"/></svg>
  <Child />
  <section data-state='{"n":1}'><Child /></section>
  <div data-show="!n" hidden="hidden">Empty</div>
  <p hidden data-show="n &gt; 0">Existing</p>
</main>`
  const template = compile(source, 'index.kiem')
  const components = { Child: compile('<i data-show="n > 0">Available</i>', 'Child.kiem') }
  const input = render(template, {}, components)
  const html = validate(input, template.file, { template, components })
  assert.equal(validate(html, template.file), html)
  assert.ok(html.includes('<!-- 🌱 --> <svg viewBox="0 0 1 1"><path d="M0 0"/></svg>'))
  assert.ok(html.includes('<p hidden data-show="n &gt; 0">Existing</p>'))
  const doc = JSDOM.fragment(html)
  assert.deepEqual([...doc.querySelectorAll('i,div,p')].map(el => el.hidden), [true, false, false, true])
})

test('invalid show syntax fails during compilation, before a request or client mount', () => {
  for (const source of ['drops == 0', 'drops && open', 'drops &lt;= Infinity']) {
    assert.throws(() => compile('<p data-show="' + source + '"></p>', 'index.kiem'), error => {
      const d = error.diagnostic
      assert.equal(d.phase, 'compile')
      assert.equal(d.code, 'INVALID_SHOW')
      assert.equal(d.endColumn - d.column, source.length)
      assert.match(d.hint, /drops < 0/)
      return true
    })
  }
})
