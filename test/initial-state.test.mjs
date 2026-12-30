import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { mount } from '../lib/client.js'
import { loadMarkdown } from '../lib/markdown.js'
import { compile, render, validate } from '../lib/template.js'

const file = 'src/pages/index.kiem'
const form = `<form data-bind-data-state="initial">
  <output data-value="n">0</output><span data-value="name"></span>
  <span data-value="ok">false</span><p hidden data-show="ok">Ready</p>
  <input data-model="name" value="preview"><input type="text" data-model="name">
  <input type="search" data-model="name"><input type="tel" data-model="name">
  <input type="email" data-model="email"><input type="url" data-model="url">
  <textarea data-model="notes">Draft</textarea>
  <input type="number" value="0" data-model="n"><input type="range" min="0" max="10" data-model="n">
  <input type="checkbox" data-model="ok"><input type="checkbox" data-model="off" checked>
  <input type="radio" name="room" checked data-model="room" value="Hall">
  <input type="radio" name="room" data-model="room" value="A &amp; B">
  <select data-model="room"><option selected>Hall</option><optgroup label="Rooms">
    <option> A  &amp;\n B </option></optgroup></select>
  <select data-model="room"><option value="A &amp; B">Here</option><option selected>There</option></select>
</form>`
const name = `Éloïse "A&B" '🌱' </span><img src=x> %MODE%`
const initial = {
  n: 5, name, notes: '\n' + name + '\n</textarea><script>alert(1)</script>', ok: true, off: false,
  email: 'eli@example.org', url: 'https://example.org/?a&b', room: 'A & B',
}

function html(source, data, components = {}) {
  const template = compile(source, file)
  return validate(render(template, data, components), file, { template, components })
}

test('loader state and legacy JSON give every model its first value before mount', t => {
  const expected = [name, name, name, name, initial.email, initial.url, initial.notes, '5', '5',
    true, false, false, true, 'A & B', 'A & B']
  for (const value of [initial, JSON.stringify(initial)]) {
    const source = html(form, { initial: value })
    assert.equal(validate(source, file), source)
    assert.doesNotMatch(source, /%MODE%|<img|<script/)
    const { window } = new JSDOM(source)
    t.after(() => window.close())
    const doc = window.document
    assert.deepEqual(JSON.parse(doc.querySelector('form').dataset.state), initial)
    function check() {
      assert.deepEqual([...doc.querySelectorAll('[data-value]')].map(n => n.textContent), ['5', name, 'true'])
      assert.equal(doc.querySelector('p').hidden, false)
      assert.deepEqual([...doc.querySelectorAll('[data-model]')].map(n =>
        n.type === 'checkbox' || n.type === 'radio' ? n.checked : n.value), expected)
    }
    check()
    mount(doc)
    check()
  }
})

test('literal defaults respect component and slot scope, edits before mount and native reset', async t => {
  const components = { Field: compile(`<section data-state='{"name":"Sam"}'><input data-model="name"><slot /></section>`, 'Field.kiem') }
  const source = html(`<form data-state='{"name":"Jo"}'>
    <Field><output data-value="name">?</output></Field><output data-value="name"></output>
  </form>`, {}, components)
  const { window } = new JSDOM(source)
  t.after(() => window.close())
  const doc = window.document
  const input = doc.querySelector('input')
  const values = () => [input.value, ...Array.from(doc.querySelectorAll('output'), n => n.textContent)]
  assert.deepEqual(values(), ['Sam', 'Sam', 'Jo'])
  input.value = 'Ada'
  mount(doc)
  assert.deepEqual(values(), ['Ada', 'Ada', 'Jo'])
  input.form.reset()
  await Promise.resolve()
  assert.deepEqual(values(), ['Sam', 'Sam', 'Jo'])
})

test('a select uses an explicit empty value, implicit label or the native no-match fallback', t => {
  const source = html(`<form data-state='{"room":"Garden","empty":"","missing":"Attic"}'>
    <select data-model="room"><option>Hall</option><option>Garden</option></select>
    <output data-value="room"></output>
    <select data-model="empty"><option>Hall</option><option value="">Choose</option></select>
    <select data-model="empty"><option>Hall</option><option> </option></select>
    <select data-model="missing"><option>Hall</option><option>Garden</option></select>
    <select size="2" data-model="missing"><option>Hall</option><option>Garden</option></select>
  </form>`, {})
  const { window } = new JSDOM(source)
  t.after(() => window.close())
  const doc = window.document
  const fields = [...doc.querySelectorAll('select')]
  const selection = () => fields.map(field => field.selectedIndex)
  // An ordinary single-row dropdown always falls back to a real option in HTML.
  assert.deepEqual(selection(), [1, 1, 1, 0, -1])
  fields[0].value = 'Hall'
  mount(doc)
  assert.deepEqual(selection(), [0, 1, 1, -1, -1])
  assert.equal(doc.querySelector('output').textContent, 'Hall')
})

test('state rejects non-plain data without calling methods or exposing values', () => {
  let calls = 0
  const loop = {}
  loop.self = loop
  const template = compile(form, file)
  for (const value of [
    [], new Date(), new Map(), { nested: {} }, { array: [] }, loop, { invalid: null }, { n: NaN }, { n: Infinity },
    { missing: undefined }, { constructor: 'secret' }, { 'bad-key': 'secret' }, '{"x":"secret"', { n: 1n },
    { get name() { calls++; return 'secret' } }, { toJSON() { calls++; return {} } },
  ]) assert.throws(() => render(template, { initial: value }), error => {
    const d = error.diagnostic
    assert.equal(d.code, 'INVALID_STATE')
    assert.equal(d.phase, 'validate')
    assert.equal(d.file, file)
    assert.equal(form.slice(d.column - 1, d.endColumn - 1), 'initial')
    assert.doesNotMatch(JSON.stringify(d), /secret/)
    return true
  })
  assert.equal(calls, 0)
})

test('invalid interpolated JSON points at the source binding and suggests the whole object', () => {
  const source = `<p data-state='{"name":"{{ name }}"}' data-value="name"></p>`
  assert.throws(() => html(source, { name }), error => {
    const d = error.diagnostic
    assert.equal(d.code, 'INVALID_STATE')
    assert.equal(d.phase, 'validate')
    assert.equal(source.slice(d.column - 1, d.endColumn - 1), 'name')
    assert.match(d.hint, /data-bind-data-state="initial"/)
    return true
  })
  assert.throws(() => html('<p data-bind-title="name" data-bind-data-state="initial"></p>', { initial }),
    error => error.diagnostic.code === 'UNKNOWN_PROPERTY' && /nearest data-state/.test(error.diagnostic.hint))
})

test('the documented loader and form agree before and after the emitted module runs', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-initial-state-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const source = readFileSync(new URL('../site/src/content/docs/state.md', import.meta.url), 'utf8')
  const { markdown } = await loadMarkdown()
  const docs = JSDOM.fragment(markdown(source).html)
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  for (const file of ['src/pages/guest.kiem', 'src/pages/guest.page.ts']) {
    const block = docs.querySelector('pre[aria-label="' + file + '"] code')
    assert.ok(block, file)
    writeFileSync(join(root, file), block.textContent)
  }
  await buildSite(root)
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  const { window } = new JSDOM(read('guest/index.html'), { runScripts: 'outside-only' })
  t.after(() => window.close())
  const doc = window.document
  const [name, seats, updates] = doc.querySelectorAll('input')
  const values = () => [name.value, seats.value, updates.checked, doc.querySelector('span').textContent, doc.querySelector('output').textContent]
  const expected = ['Eli "Green" & Jo 🌱', '2', true, 'Eli "Green" & Jo 🌱', '2']
  assert.deepEqual(values(), expected)
  window.eval(read(doc.scripts[0].getAttribute('src')))
  doc.dispatchEvent(new window.Event('DOMContentLoaded'))
  assert.deepEqual(values(), expected)
  name.value = 'Sam'
  name.dispatchEvent(new window.Event('input'))
  assert.equal(doc.querySelector('span').textContent, 'Sam')
  name.form.reset()
  await Promise.resolve()
  assert.deepEqual(values(), expected)
})
