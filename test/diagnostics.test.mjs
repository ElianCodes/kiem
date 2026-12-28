import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const page = 'src/pages/index.kiem'
const loader = 'src/pages/index.page.ts'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-diagnostics-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, source) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  function check(status, ...args) {
    const result = spawnSync(process.execPath, [bin, 'check', '--root', root, ...args], {
      encoding: 'utf8', timeout: 20000,
    })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stderr + result.stdout)
    return result
  }
  function json(status, ...args) {
    const { stdout, stderr } = check(status, '--json', ...args)
    const result = JSON.parse(stdout)
    assert.equal(result.ok, status === 0)
    assert.equal(result.diagnosticsVersion, 1)
    assert.equal(result.command, 'check')
    assert.doesNotMatch(JSON.stringify(result.diagnostics), /node_modules|node:internal|\\u001b/)
    return { ...result, stderr }
  }
  return { write, check, json, root }
}

test('an agent can verify a suggested source edit and recheck without parsing terminal text', (t) => {
  const { write, check, json, root } = project(t)
  const source = '<article data-each="post of posts">\r\n  <h2>{{ posts.title }}</h2>\r\n</article>'
  write(page, source)
  write(loader, 'export function load() { console.log("loader ran"); return {posts:[{title:"Hello"}]} }')
  const human = check(1).stderr
  assert.match(human, /error\[UNKNOWN_PROPERTY\]/)
  assert.ok(human.includes(page + ':2:10'))
  assert.match(human, /> 2 \|   <h2>{{ posts\.title }}<\/h2>\n    \|          \^{11}/)
  assert.match(human, /Did you mean "post.title"/)
  const result = json(1)
  assert.match(result.stderr, /loader ran/)
  assert.equal(result.error.code, 'UNKNOWN_PROPERTY')
  const [d] = result.diagnostics
  assert.equal(d.phase, 'render')
  assert.equal(d.severity, 'error')
  assert.equal(d.file, page)
  assert.equal(d.route, '/')
  assert.equal(d.related[0].file, loader)
  assert.equal(d.origin, 'source')
  assert.deepEqual(d.edit, { before: 'posts.title', after: 'post.title' })
  const file = readFileSync(join(root, d.file), 'utf8')
  assert.equal(file, source)
  const lines = file.split('\r\n')
  const line = lines[d.line - 1]
  assert.equal(line.slice(d.column - 1, d.endColumn - 1), d.edit.before)
  lines[d.line - 1] = line.slice(0, d.column - 1) + d.edit.after + line.slice(d.endColumn - 1)
  write(d.file, lines.join('\r\n'))
  assert.deepEqual(json(0).diagnostics, [])
})

test('independent errors retain per-file ranges, codes and related opening tags', (t) => {
  const { write, check, json } = project(t)
  write(page, '<section>\n<h1>Title</section>')
  write('src/pages/second.kiem', '<p id="one" id="two">Two</p>')
  const { diagnostics } = json(1)
  assert.deepEqual(diagnostics.map(d => d.code), ['MISMATCHED_TAG', 'DUPLICATE_ATTRIBUTE'])
  assert.deepEqual(diagnostics.map(d => d.route), ['/', '/second'])
  assert.equal(diagnostics[0].related[0].line, 2)
  assert.equal(diagnostics[0].related[0].column, 2)
  assert.match(check(1).stderr, /2 errors/)
})

test('component edits only replace a single literal self-closing reference', (t) => {
  const { write, json } = project(t)
  write('src/components/Newsletter.kiem', '<form></form>')
  write(page, '<Newsleter />')
  write('src/pages/paired.kiem', '<Newsleter></Newsleter>')
  const { diagnostics } = json(1)
  assert.deepEqual(diagnostics[0].edit, { before: 'Newsleter', after: 'Newsletter' })
  assert.equal(diagnostics[1].suggestion, 'Newsletter')
  assert.equal(diagnostics[1].edit, undefined)
})

test('loader import, parser and runtime errors use project files and hide bundler internals', (t) => {
  const { write, json } = project(t)
  write(page, '<h1>Posts</h1>')
  for (const [source, code, line] of [
    ['import {title} from "./missing"\nexport function load(){return {title}}', 'MODULE_NOT_FOUND', 1],
    ['export function load(){\n const result = ;\n return {result}\n}', 'MODULE_SYNTAX', 2],
    ['export function load(){\n throw new Error("Cannot fetch articles")\n}', 'LOADER_FAILED', 2],
  ]) {
    write(loader, source)
    const [d] = json(1).diagnostics
    assert.equal(d.code, code)
    assert.equal(d.file, loader)
    assert.equal(d.route, '/')
    assert.equal(d.line, line, JSON.stringify(d))
    assert.ok(d.column >= 1)
    assert.ok(d.hint)
  }
})

test('constraint failures preserve the command summary and identify generated HTML', (t) => {
  const { write, json } = project(t)
  write(page, '<script>console.log(42)</script>\n<a href="/missing?token=private-value">Blog</a>')
  const report = json(1, '--links', '--max-js', '0')
  assert.equal(report.error.code, 'CONSTRAINT')
  assert.equal(report.violations.length, 2)
  assert.deepEqual(report.diagnostics.map(d => d.code), ['JS_BUDGET', 'BROKEN_LINK'])
  const link = report.diagnostics[1]
  assert.equal(link.origin, 'generated')
  assert.equal(link.edit, undefined)
  assert.ok(link.line > 0)
  assert.doesNotMatch(JSON.stringify(report), /private-value/)
})

test('show diagnostics isolate the state key, preserve entities and guard generated edits', t => {
  const { write, json, check } = project(t)
  const source = `<main data-state='{"drops":0}'>\r\n🌱 <p data-show=" drpos &lt; 0">Empty</p></main>`
  write(page, source)
  const [d] = json(1).diagnostics
  assert.equal(d.code, 'UNKNOWN_STATE_KEY')
  assert.equal(d.origin, 'source')
  assert.equal(d.line, 2)
  assert.equal(source.split('\r\n')[1].slice(d.column - 1, d.endColumn - 1), 'drpos')
  assert.equal(d.suggestion, 'drops')
  assert.deepEqual(d.edit, { before: 'drpos', after: 'drops' })
  assert.match(check(1).stderr, /Did you mean "drops"/)
  write(page, source.replace(d.edit.before, d.edit.after))
  assert.deepEqual(json(0).diagnostics, [])
  write(page, source.replace('drpos', 'drp&#111;s'))
  assert.equal(json(1).diagnostics[0].edit, undefined)
  write(page, source.replace('drpos &lt; 0', 'drops === false'))
  const [bad] = json(1).diagnostics
  assert.equal(bad.code, 'INVALID_SHOW')
  assert.equal(bad.phase, 'validate')
  assert.match(bad.message, /number.*drops.*boolean/)
  assert.match(bad.hint, /drops < 0/)
})
