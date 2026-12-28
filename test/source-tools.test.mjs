import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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
