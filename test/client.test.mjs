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

test('select, radio and text controls share strings while ranges and number fields preserve numbers', () => {
  const doc = documentFor(`<div data-state='{"kind":"Red","n":2}'>
    <input type="search" data-model="kind">
    <select data-model="kind"><option>Red</option><option>Green</option></select>
    <input type="radio" name="color" value="Red" data-model="kind">
    <input type="radio" name="color" value="Green" data-model="kind">
    <input type="range" min="0" max="9" data-model="n">
    <input type="number" data-model="n">
    <output data-value="n"></output>
    <button data-on-click="n++">Add</button>
  </div>`)
  mount(doc)
  const [field, red, green, range, num] = doc.querySelectorAll('input')
  const select = doc.querySelector('select')
  assert.ok(red.checked)
  select.value = 'Green'
  select.dispatchEvent(new doc.defaultView.Event('change'))
  assert.equal(field.value, 'Green')
  assert.ok(green.checked)
  red.click()
  assert.equal(select.value, 'Red')
  range.value = '4'
  range.dispatchEvent(new doc.defaultView.Event('input'))
  assert.equal(num.value, '4')
  num.value = ''
  num.dispatchEvent(new doc.defaultView.Event('input'))
  assert.equal(doc.querySelector('output').textContent, '4')
  num.dispatchEvent(new doc.defaultView.Event('change'))
  assert.equal(num.value, '4')
  doc.querySelector('button').click()
  assert.equal(num.value, '5')
  assert.equal(range.value, '5')
})

test('incompatible models fail during both validation and mounting', async () => {
  const { validate } = await import('../lib/template.js')
  for (const control of [
    '<select multiple data-model="name"></select>',
    '<input type="radio" data-model="name">',
    '<input type="range" data-model="name">',
    '<input type="email" data-model="seats">',
  ]) {
    const source = `<div data-state='{"name":"Sam","seats":2}'>${control}</div>`
    assert.throws(() => validate(source, 'model.kiem'), /data-model/)
    assert.throws(() => mount(documentFor(source)), /data-model/)
  }
})

test('newly mounted markup exposes the same state error code as build validation', () => {
  const doc = documentFor(`<div data-state='{"count":0}'><button data-on-click="cunot++">Add</button></div>`)
  assert.throws(() => mount(doc), error => {
    assert.equal(error.diagnostic.code, 'UNKNOWN_STATE_KEY')
    assert.equal(error.diagnostic.phase, 'client')
    assert.match(error.message, /cunot/)
    return true
  })
})

test('a native reset restores bound keys only for that form and respects cancellation', async () => {
  const doc = documentFor(`<section data-state='{"name":"Sam","ok":true,"qty":2,"other":"Ada"}'>
    <form id="first">
      <input data-model="name"><input type="checkbox" data-model="ok">
      <button type="reset">Reset</button>
    </form>
    <input form="first" type="number" data-model="qty">
    <form><textarea data-model="other"></textarea></form>
    <output data-value="name"></output><output data-value="qty"></output>
  </section>`)
  mount(doc)
  const [name, ok, qty, other] = doc.querySelectorAll('input, textarea')
  const form = doc.querySelector('form')
  for (const [field, value] of [[name, 'Lee'], [qty, '5'], [other, 'Eli']]) {
    field.value = value
    field.dispatchEvent(new doc.defaultView.Event('input'))
  }
  ok.click()
  form.addEventListener('reset', e => e.preventDefault(), { once: true })
  form.reset()
  await Promise.resolve()
  const values = () => [name.value, ok.checked, qty.value, other.value,
    ...Array.from(doc.querySelectorAll('output'), el => el.textContent)]
  assert.deepEqual(values(), ['Lee', false, '5', 'Eli', 'Lee', '5'])
  doc.querySelector('button').click()
  await Promise.resolve()
  assert.deepEqual(values(), ['Sam', true, '2', 'Eli', 'Sam', '2'])
})

test('untouched controls use state even when their HTML defaults differ or are implicit', () => {
  const doc = documentFor(`<section data-state='{"name":"Ada","qty":8,"color":"blue","mail":false}'>
    <input data-model="name" value="Sam">
    <textarea data-model="name">Guest</textarea>
    <input type="email" data-model="name" value="  old@example.com  ">
    <input type="number" data-model="qty" value="2">
    <input type="range" data-model="qty">
    <input type="checkbox" data-model="mail" checked>
    <input type="radio" data-model="color" value="red" checked>
    <select data-model="color"><option>red</option><option>blue</option></select>
    <select data-model="color"><option>blue</option><option selected>red</option></select>
    <select data-model="color"><option disabled>Choose</option><option>red</option><option>blue</option></select>
    <select size="2" data-model="color"><option>red</option><option>blue</option></select>
  </section>`)
  mount(doc)
  const [name, note, email, qty, range, mail, red, ...selects] = doc.querySelectorAll('[data-model]')
  assert.deepEqual([name.value, note.value, email.value, qty.value, range.value, mail.checked, red.checked],
    ['Ada', 'Ada', 'Ada', '8', '8', false, false])
  assert.deepEqual(selects.map(select => select.value), ['blue', 'blue', 'blue', 'blue'])
})

test('the last edited peer in document order wins, and an unfinished number stays out of state', () => {
  const doc = documentFor(`<div data-state='{"q":"","n":4}'>
    <input data-model="q"><textarea data-model="q"></textarea><input data-model="q">
    <input type="number" data-model="n" value="4"><output data-value="n"></output>
  </div>`)
  const [first, second, third, num] = doc.querySelectorAll('[data-model]')
  first.value = 'first'
  second.value = 'second'
  num.value = ''
  mount(doc)
  assert.deepEqual([first.value, second.value, third.value], ['second', 'second', 'second'])
  assert.equal(num.value, '')
  assert.equal(doc.querySelector('output').textContent, '4')
  num.dispatchEvent(new doc.defaultView.Event('change'))
  assert.equal(num.value, '4')
})
