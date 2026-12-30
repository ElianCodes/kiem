import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { mount } from '../lib/client.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-tools-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  const file = 'src/pages/index.kiem'
  function cli(status, ...args) {
    const run = [bin, ...args, '--json']
    if (globalThis.Deno) run.unshift('run', '-A')
    const result = spawnSync(process.execPath, run, { cwd: root, encoding: 'utf8', timeout: 20000 })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stderr + result.stdout)
    const value = JSON.parse(result.stdout)
    assert.equal(value.ok, status === 0)
    return value
  }
  return { root, cli, file, write: (text, name = file) => writeFileSync(join(root, name), text), read: () => readFileSync(join(root, file), 'utf8') }
}

test('fmt checks, writes and becomes idempotent without evaluating user code', t => {
  const { root, cli, file, write, read } = project(t)
  const input = '<div><p>{{title}}</p></div>'
  write(input)
  write("import fs from 'node:fs'; fs.writeFileSync('executed', '1')", 'src/pages/index.page.ts')
  const mismatch = cli(1, 'fmt', '--check')
  assert.equal(mismatch.diagnostics[0].code, 'FORMAT_REQUIRED')
  assert.equal(read(), input)
  assert.deepEqual(cli(0, 'fmt', file).changed, [file])
  assert.equal(read(), '<div>\n  <p>{{ title }}</p>\n</div>')
  assert.deepEqual(cli(0, 'fmt', '--check').changed, [])
  write('<p></div>', 'src/pages/broken.kiem')
  write(input)
  assert.equal(cli(1, 'fmt').diagnostics[0].code, 'MISMATCHED_TAG')
  assert.equal(read(), input)
  assert.equal(existsSync(join(root, 'executed')), false)
})

test('lint warns, reports UTF-16 ranges, and only fixes unambiguous findings', t => {
  const { root, cli, file, write, read } = project(t)
  write('🌱 <img src="/icon">\r\n<button role="button">Go</button>\r\n<main role="main"></main>')
  const before = read()
  const result = cli(0, 'lint')
  assert.deepEqual(result.diagnostics.map(d => d.code), ['MISSING_ALT', 'REDUNDANT_ROLE', 'REDUNDANT_ROLE'])
  assert.equal(result.diagnostics[0].column, 5)
  assert.equal(result.diagnostics[0].severity, 'warning')
  assert.equal(cli(1, 'lint', '--deny-warnings').error.code, 'LINT_WARNINGS')
  assert.equal(read(), before)
  assert.deepEqual(cli(0, 'lint', '--fix').changed, [file])
  assert.equal(read(), '🌱 <img src="/icon">\r\n<button>Go</button>\r\n<main></main>')
  write('<img data-bind-alt="label"><img alt=""><div id="a"></div><p id="a"></p>')
  assert.deepEqual(cli(0, 'lint').diagnostics.map(d => d.code), ['DUPLICATE_ID'])
  mkdirSync(join(root, 'src/components'))
  write('<p>Hello</p>', 'src/components/Counter.kiem')
  write('<Coutner />')
  assert.equal(cli(1, 'lint', '--fix').diagnostics[0].edit.after, 'Counter')
  assert.equal(read(), '<Coutner />')
})

test('lint warns about data-on-submit without rewriting the form or adding a handler', t => {
  const { root, cli, write, read } = project(t)
  const form = '<form data-on-submit="send"><button>Go</button></form>'
  write(form)
  const [warning] = cli(0, 'lint').diagnostics
  assert.equal(warning.code, 'UNSUPPORTED_EVENT_DIRECTIVE')
  assert.equal(warning.severity, 'warning')
  assert.deepEqual([warning.line, warning.column, warning.endColumn], [1, 7, 21])
  assert.match(warning.hint, /native form action.*module.*submit listener/)
  assert.equal(warning.edit, undefined)
  assert.equal(cli(1, 'lint', '--deny-warnings').error.code, 'LINT_WARNINGS')
  assert.deepEqual(cli(0, 'lint', '--fix').changed, [])
  assert.equal(read(), form)
  assert.equal(cli(0, 'build').routes[0].jsBytes, 0)
  assert.ok(readFileSync(join(root, 'dist/client/index.html'), 'utf8').includes(form))
})

test('lint warns on the data-else marker but never rewrites the fallback or its condition', t => {
  const { root, cli, file, write, read } = project(t)
  const source = '<p data-if="ready">Ready</p>\r\n🌱 <p data-else>Later</p>'
  write(source)
  write('export function load() { return { ready: true } }', 'src/pages/index.page.ts')
  const { diagnostics, changed } = cli(0, 'lint', '--fix')
  assert.deepEqual(changed, [])
  assert.equal(read(), source)
  assert.equal(diagnostics.length, 1)
  const [d] = diagnostics
  assert.deepEqual([d.code, d.severity, d.phase, d.origin], ['UNSUPPORTED_ELSE_DIRECTIVE', 'warning', 'lint', 'source'])
  assert.deepEqual([d.file, d.line, d.column, d.endColumn], [file, 2, 7, 16])
  assert.match(d.hint, /boolean.*loader.*data-if="empty"/)
  assert.equal(d.edit, undefined)
  assert.equal(cli(1, 'lint', '--deny-warnings').error.code, 'LINT_WARNINGS')
  assert.equal(cli(0, 'build').routes[0].jsBytes, 0)
  const html = readFileSync(join(root, 'dist/client/index.html'), 'utf8')
  assert.match(html, /<p>Ready<\/p>\s*🌱 <p data-else>Later<\/p>/)
})

test('form click warning offers an explicit edit that preserves the action and prevents submission', t => {
  const { cli, write, read } = project(t)
  const source = `<form data-state='{"n":1}'>\r\n🌱 <button data-on-click="n++">+</button><output data-value="n">1</output></form>`
  write(source)
  const { diagnostics, changed } = cli(0, 'lint', '--fix')
  assert.deepEqual(changed, [])
  assert.equal(read(), source)
  assert.equal(diagnostics.length, 1)
  const [d] = diagnostics
  assert.deepEqual([d.code, d.severity, d.origin, d.line], ['IMPLICIT_FORM_SUBMIT', 'warning', 'source', 2])
  assert.deepEqual(d.edit, { before: 'data-on-click', after: 'type="button" data-on-click' })
  assert.equal(source.split('\r\n')[1].slice(d.column - 1, d.endColumn - 1), d.edit.before)
  assert.equal(cli(1, 'lint', '--deny-warnings').error.code, 'LINT_WARNINGS')
  const fixed = source.replace(d.edit.before, d.edit.after)
  for (const [markup, expected] of [[source, 1], [fixed, 0]]) {
    const { document } = new JSDOM(markup).window
    let submits = 0
    document.addEventListener('submit', event => { event.preventDefault(); submits++ })
    mount(document)
    document.querySelector('button').click()
    assert.equal(document.querySelector('output').textContent, '2')
    assert.equal(submits, expected)
  }
  write(fixed)
  assert.deepEqual(cli(0, 'lint').diagnostics, [])
})

test('check sees a button composed into a static form and reports its generated location only', t => {
  const { root, cli, file, write } = project(t)
  mkdirSync(join(root, 'src/components'))
  const component = 'src/components/Increment.kiem'
  const button = '<button data-on-click="n++">+</button>'
  write(button, component)
  write(`<form data-state='{"n":1}'>\n  <Increment />\n</form>`)
  write(`<div data-state='{"n":1}'><Increment /></div>`, 'src/pages/other.kiem')
  assert.deepEqual(cli(0, 'lint').diagnostics, [])
  const { diagnostics } = cli(0, 'check')
  assert.equal(diagnostics.length, 1)
  const [d] = diagnostics
  assert.deepEqual([d.code, d.origin, d.route, d.file, d.line], ['IMPLICIT_FORM_SUBMIT', 'generated', '/', file, 2])
  assert.equal(d.edit, undefined)
  assert.match(d.hint, /type="button"/)
  assert.deepEqual(cli(0, 'check', '/other').diagnostics, [])
  write(button.replace('<button', '<button type="submit"'), component)
  assert.deepEqual(cli(0, 'check').diagnostics, [])
})

test('check warns only when a rendered dropdown will change its selection on mount', t => {
  const { cli, file, write } = project(t)
  const source = `<div data-bind-data-state="initial">
  <select data-model="choice"><optgroup label="Rooms"><option>Hall</option></optgroup></select>
  <select data-model="choice" size="2"><option>Hall</option></select>
  <select data-model="choice"></select>
  <select data-model="choice"><option disabled>Hall</option><optgroup disabled><option>Garden</option></optgroup></select>
  <select data-model="blank"><option>Hall</option><option value="">Choose</option></select>
  <select data-model="room"><option>Hall</option><option> Garden </option></select>
  <select><option>Hall</option></select>
</div>`
  write(source)
  write(`export const load = () => ({ initial: { choice: 'private-marker', blank: '', room: 'Garden' } })`,
    'src/pages/index.page.ts')
  assert.deepEqual(cli(0, 'lint').diagnostics, [])
  const { diagnostics } = cli(0, 'check')
  assert.equal(diagnostics.length, 1)
  const [d] = diagnostics
  assert.deepEqual([d.code, d.severity, d.phase, d.origin, d.file, d.route],
    ['UNMATCHED_SELECT_VALUE', 'warning', 'check', 'generated', file, '/'])
  assert.deepEqual([d.line, d.column, d.endColumn], [2, 11, 21])
  assert.match(d.hint, /value=""/)
  assert.doesNotMatch(JSON.stringify(d), /private-marker/)
  write(source.replace('data-model="choice"', 'data-model="room"').replace('<option>Hall', '<option>Garden'))
  assert.deepEqual(cli(0, 'check').diagnostics, [])
})

test('form click warnings follow explicit owners and defer bound owners to the rendered page', t => {
  const { root, cli, write } = project(t)
  mkdirSync(join(root, 'src/components'))
  write('<button form="ticket" data-on-click="n++">Component</button>', 'src/components/Increment.kiem')
  write('export function load() { return { target: "ticket", missing: "other" } }', 'src/pages/index.page.ts')
  write(`<section data-state='{"n":0}'>
    <button form="ticket" data-on-click="n++">Before</button>
    <Increment />
    <form id="ticket">
      <button form="other" data-on-click="n++">Detached</button>
      <button form="" data-on-click="n++">Empty</button>
      <button data-bind-form="missing" data-on-click="n++">Detached at render</button>
      <button data-bind-form="target" data-on-click="n++">Owned at render</button>
    </form>
    <button form="ticket" type="button" data-on-click="n++">Local</button>
  </section>`)
  const lint = cli(0, 'lint').diagnostics
  assert.deepEqual(lint.map(d => [d.code, d.line]), [['IMPLICIT_FORM_SUBMIT', 2]])
  assert.equal(lint[0].edit.after, 'type="button" data-on-click')
  const check = cli(0, 'check').diagnostics
  assert.deepEqual(check.map(d => [d.code, d.line]), [2, 3, 8].map(line => ['IMPLICIT_FORM_SUBMIT', line]))
  assert.ok(check.every(d => d.origin === 'generated' && !d.edit))
})

test('source tools reject traversal and symlinks', t => {
  const { root, cli, file, write } = project(t)
  write('<div><p>ref</p></div>')
  symlinkSync(join(root, file), join(root, 'src/pages/linked.kiem'))
  assert.deepEqual(cli(0, 'lint').files, [file])
  for (const target of ['src/pages/linked.kiem', 'src/../other.kiem', '../outside.kiem'])
    assert.equal(cli(1, 'fmt', target).error.code, 'SOURCE_PATH')
})

test('make api and action scaffold real HTTP handlers and explain static GET with dynamic POST', t => {
  const { cli, write, read } = project(t)
  const input = '<form method="post"><input name="email"></form>'
  write(input)
  cli(0, 'add', 'node')
  assert.deepEqual(cli(0, 'make', 'api', 'hello').files, ['src/pages/api/hello.ts'])
  assert.deepEqual(cli(0, 'make', 'action', 'index').files, ['src/pages/index.page.ts'])
  assert.equal(read(), input)
  cli(1, 'make', 'action', 'index')
  const api = cli(0, 'why', '/api/hello', '--server')
  assert.deepEqual(api.routes[0].methods, ['GET','HEAD'])
  assert.match(api.reasons['/api/hello'].join(' '), /API endpoint/)
  const page = cli(0, 'why', '/', '--server')
  assert.equal(page.routes[0].mode, 'static')
  assert.match(page.reasons['/'].join(' '), /Form action.*POST/)
  assert.equal(cli(1, 'check', '/', '--static').diagnostics[0].code, 'REQUEST_ROUTE')
  cli(0, 'check', '--links')
  cli(0, 'build')
})
