import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { mount, parseAction, parseState } from '../lib/client.js'

function documentFor(html) {
  return new JSDOM(html).window.document
}

test('one state per component instance, including nested instances and repeated mounts', () => {
  const counter = `<div data-state='{"count":0}'>
    <button data-on-click="count++">Add</button><output data-value="count"></output>
  </div>`
  const doc = documentFor(`<section data-state='{"count":3}'>
    <button data-on-click="count--">Subtract</button><output data-value="count"></output>
    ${counter}${counter}<button data-on-click="count = 0">Reset</button>
  </section>`)
  const counts = () => [...doc.querySelectorAll('output')].map((node) => node.textContent)
  const [subtract, first, second, reset] = doc.querySelectorAll('button')
  mount(doc.querySelector('section'))
  assert.deepEqual(counts(), ['3', '0', '0'])
  subtract.click()
  first.click()
  mount(doc)
  first.click()
  second.click()
  assert.deepEqual(counts(), ['2', '2', '1'])
  reset.click()
  assert.deepEqual(counts(), ['0', '2', '1'])
})

test('a checkbox, toggle and conditional content share state', () => {
  const doc = documentFor(`<section data-state='{"open": false}'>
    <input type="checkbox" data-model="open" checked>
    <button data-on-click="open = !open">Toggle</button>
    <p data-show="open">Details</p>
  </section>`)
  const checkbox = doc.querySelector('input')
  const details = doc.querySelector('p')
  mount(doc)
  assert.equal(checkbox.checked, false)
  assert.equal(details.hidden, true)
  doc.querySelector('button').click()
  assert.equal(checkbox.checked, true)
  assert.equal(details.hidden, false)
  checkbox.click()
  assert.equal(details.hidden, true)
})

test('two-way binding treats input as text, never markup', () => {
  const doc = documentFor(`<section data-state='{"name":"Kiem"}'>
    <input data-model="name"><textarea data-model="name"></textarea>
    <strong data-value="name"></strong>
    <button data-on-click='name = ""'>Clear</button>
  </section>`)
  const input = doc.querySelector('input')
  mount(doc)
  assert.equal(input.value, 'Kiem')
  input.value = '<img src=x>'
  input.dispatchEvent(new doc.defaultView.Event('input'))
  assert.equal(doc.querySelector('strong').textContent, input.value)
  assert.equal(doc.querySelector('textarea').value, input.value)
  assert.equal(doc.querySelector('img'), null)
  doc.querySelector('button').click()
  assert.equal(input.value, '')
})

test('invalid actions and unsafe state keys are rejected before use', () => {
  for (const json of [
    '{',
    'null',
    '[]',
    '{"x":null}',
    '{"x":[]}',
    '{"x":1e999}',
    '{"__proto__":1}',
    '{"constructor":2}',
    '{"x.y":3}',
  ]) {
    assert.throws(() => parseState(json), /data-state/)
  }
  const state = parseState('{"count":1,"open":false}')
  for (const action of [
    'count++; alert(1)',
    'count = process.exit()',
    'open++',
    'count = !count',
    'other++',
    'count = "1"',
    'toString++',
    'count = 1e999',
  ]) {
    assert.throws(() => parseAction(state, action))
  }
  assert.deepEqual(state, { count: 1, open: false })
})

test('a rejected scope can be corrected and mounted again', () => {
  const doc = documentFor(`<section data-state='{"x":0}'>
    <button data-on-click="x++">Add</button>
    <output data-value="missing"></output>
  </section>`)
  assert.throws(() => mount(doc), /missing/)
  const out = doc.querySelector('output')
  out.dataset.value = 'x'
  mount(doc)
  doc.querySelector('button').click()
  assert.equal(out.textContent, '1')
})
