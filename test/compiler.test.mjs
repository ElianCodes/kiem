import test from 'node:test'
import assert from 'node:assert/strict'
import { compileDocument, jsCompiler } from '../lib/compiler.js'
import { DiagnosticError } from '../lib/diagnostic.js'
import { isMotionAttribute, motionAttributes, planMotion } from '../lib/motion.js'
import { compile, possibleFeatures, render, validate } from '../lib/template.js'

const copy = value => JSON.parse(JSON.stringify(value))
const bridge = input => copy(jsCompiler(copy(input)))
const input = (source, options) => ({ version: 1, source, file: 'index.kiem', kind: 'page', ...options })
function diagnostic(fn) {
  try { fn() } catch (error) {
    assert.ok(error instanceof DiagnosticError)
    return copy(error.diagnostic)
  }
  assert.fail('Expected a compiler diagnostic')
}

test('the serializable backend matches direct compilation for pages, layouts, components and Markdown', () => {
  for (const request of [
    input('<main>🌱\r\nHello {{ name }}!</main>'),
    input('<Shell><template slot="title">Hello</template><Card /></Shell>', { layouts: ['Shell'] }),
    input('<!doctype html><html><head><title>Title</title></head><body><slot /></body></html>', { kind: 'layout' }),
    input('<h1>{{ props.title }}</h1><slot />', { kind: 'component' }),
    input('<article data-markdown="post" />'),
    input('<ul><li data-each="item of items" data-if="item.show">{{ item.title }}</li></ul>'),
  ]) {
    const expected = compile(request.source, request.file, { kind: request.kind, layouts: new Set(request.layouts) })
    assert.deepEqual(compileDocument(request, bridge), copy(expected))
  }
})

test('state binding metadata survives transport but stays out of deployable plans', () => {
  const request = input(`<div data-state='{"count":0}'>\r\n🌱 <button data-on-click="counnt++">+</button></div>`)
  const direct = compile(request.source, request.file)
  const restored = compileDocument(request, bridge)
  assert.deepEqual(copy(restored), copy(direct))
  assert.ok(possibleFeatures([restored]).has('step'))
  assert.deepEqual(possibleFeatures([restored]), possibleFeatures([direct]))
  assert.equal(possibleFeatures([copy(restored)]).size, 0)
  const check = template => diagnostic(() =>
    validate(render(template, {}), template.file, { template, components: {} }))
  assert.equal(check(restored).code, 'UNKNOWN_STATE_KEY')
  assert.equal(check(restored).line, 2)
  assert.equal(check(restored).suggestion, 'count++')
  assert.deepEqual(check(restored), check(direct))
})

test('preserved attribute names replace callbacks without changing Motion CSS or source bytes', () => {
  const source = '<section><p  data-scroll="fade-up">Print</p></section>'
  const direct = compile(source, 'index.kiem', { kind: 'page', preserve: isMotionAttribute })
  const restored = compileDocument(input(source, { preserve: motionAttributes }), bridge)
  function sheet(template) {
    const trace = planMotion([template])('static')
    assert.equal(render(template, {}, {}, undefined, trace.visit), source)
    return trace.finish()
  }
  assert.deepEqual(sheet(restored), sheet(direct))
  assert.match(sheet(restored).css, /kiem-scroll-fade-up/)
  assert.deepEqual(compileDocument(input(source, { preserve: [] }), bridge), compile(source, 'index.kiem'))
})

test('invalid input preserves diagnostic ranges, related locations and generated origins', () => {
  for (const request of [
    input('<main>\r\n🌱 <span></main>'),
    input('<h1>🌱 {{ title() }}</h1>'),
    input('<p title="first" title="again"></p>', { file: 'notes.md' }),
  ]) {
    const result = bridge(request)
    assert.equal(result.ok, false)
    const expected = diagnostic(() => compile(request.source, request.file, { kind: request.kind }))
    assert.deepEqual(result.diagnostic, expected)
    assert.deepEqual(diagnostic(() => compileDocument(request, bridge)), expected)
  }
})

test('incompatible backends fail explicitly and compiler faults are never treated as user input errors', () => {
  const sample = input('<p>ok</p>')
  assert.throws(() => jsCompiler({ ...sample, version: 2 }), /input version/)
  assert.throws(() => compileDocument(sample, () => ({ version: 2 })), /result version/)
  assert.throws(() => compileDocument(sample, () => bridge({ ...sample, file: 'wrong.kiem' })), /different file/)
  const fault = new Error('Backend failed')
  assert.throws(() => compileDocument(sample, () => { throw fault }), error => error === fault)
})
