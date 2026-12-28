import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runOxc } from '../lib/oxc.js'

const file = 'src/pages/[slug] notes.ts'
const initial = 'export const x="🌱"; const y=1;\n'
function project(t) {
  const parent = mkdtempSync(join(tmpdir(), 'kiem oxc-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const root = join(parent, 'app')
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, file), initial)
  return { root, read: () => readFileSync(join(root, file), 'utf8') }
}

function install(root, tool, source) {
  const dir = join(root, 'node_modules', tool, 'bin')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '..', 'package.json'), '{"type":"module"}')
  writeFileSync(join(dir, tool), '#!/usr/bin/env node\nimport process from "node:process"\nimport fs from "node:fs"\n' + source)
}

test('script tools skip empty selections and never fall back to an ancestor package', async t => {
  const { root } = project(t)
  for (const command of ['fmt', 'lint']) {
    const tool = 'ox' + command
    install(join(root, '..'), tool, 'process.exit(0)')
    assert.deepEqual(await runOxc(root, command, [], {}), { changed: [], diagnostics: [] })
    const [d] = (await runOxc(root, command, [file], {})).diagnostics
    assert.equal(d.code, 'OXC_NOT_INSTALLED')
    assert.ok(d.hint.includes('npm install -D ' + tool))
  }
})

test('Oxfmt checks only the selected source and reports only actual writes', async t => {
  const { root, read } = project(t)
  install(root, 'oxfmt', [
    'const [flag, stop, path, extra] = process.argv.slice(2)',
    'if (stop !== "--" || extra) process.exit(2)',
    'if (flag === "--list-different") { console.log(path); process.exit(1) }',
    'if (flag !== "--write") process.exit(2)',
    'fs.writeFileSync(path, "export const x = 1;\\n")',
  ].join('\n'))
  const check = await runOxc(root, 'fmt', [file], { check: true })
  assert.equal(check.diagnostics[0].code, 'FORMAT_REQUIRED')
  assert.equal(check.diagnostics[0].file, file)
  assert.deepEqual(check.changed, [])
  assert.equal(read(), initial)
  assert.deepEqual(await runOxc(root, 'fmt', [file], {}), { changed: [file], diagnostics: [] })
  assert.equal(read(), 'export const x = 1;\n')
  assert.deepEqual(await runOxc(root, 'fmt', [file], {}), { changed: [], diagnostics: [] })
  assert.equal((await runOxc(root, 'fmt', ['../outside.js'], {})).diagnostics[0].code, 'SOURCE_PATH')
})

test('Oxlint uses UTF-16 diagnostic columns and only fixes on explicit request', async t => {
  const { root, read } = project(t)
  const span = { offset: Buffer.byteLength(initial.slice(0, initial.indexOf('y'))), length: 1, line: 1 }
  const item = { filename: file, message: 'unused', severity: 'warning', code: 'eslint(no-unused-vars)', labels: [{ span }] }
  install(root, 'oxlint', [
    'if (!process.argv.includes("--format=json")) process.exit(2)',
    'if (process.argv.includes("--fix")) {',
    '  fs.writeFileSync(process.argv.at(-1), "export {}\\n")',
    '  console.log(JSON.stringify({diagnostics:[]}))',
    '} else console.log(' + JSON.stringify(JSON.stringify({ diagnostics: [item] })) + ')',
  ].join('\n'))
  for (const options of [{}, { check: true, fix: true }]) {
    const { diagnostics: [d], changed } = await runOxc(root, 'lint', [file], options)
    assert.equal(d.code, 'OXLINT_NO_UNUSED_VARS')
    assert.equal(d.column, initial.indexOf('y') + 1)
    assert.equal(d.endColumn, d.column + 1)
    assert.equal(d.severity, 'warning')
    assert.deepEqual(changed, [])
    assert.equal(read(), initial)
  }
  assert.deepEqual(await runOxc(root, 'lint', [file], { fix: true }), { changed: [file], diagnostics: [] })
  assert.equal(read(), 'export {}\n')
  install(root, 'oxlint', 'console.log("unexpected plugin output"); console.error("raw source")')
  const failure = await runOxc(root, 'lint', [file], {})
  assert.equal(failure.diagnostics[0].code, 'OXC_FAILED')
  assert.doesNotMatch(JSON.stringify(failure), /plugin output|raw source/)
})

// Point at an existing installation when testing the actual optional packages.
if (process.env.KIEM_TEST_OXC_MODULES) test('real Oxlint and Oxfmt honor project configuration', async t => {
  const { root, read } = project(t)
  symlinkSync(process.env.KIEM_TEST_OXC_MODULES, join(root, 'node_modules'), 'dir')
  writeFileSync(join(root, '.oxlintrc.json'), '{"rules":{"prefer-const":"error"}}')
  writeFileSync(join(root, file), 'let x=2;console.log(x)\n')
  const scripts = [file]
  const lint = await runOxc(root, 'lint', scripts, {})
  assert.equal(lint.diagnostics[0].code, 'OXLINT_PREFER_CONST')
  assert.match(read(), /^let/)
  assert.deepEqual(await runOxc(root, 'lint', scripts, { fix: true }), { changed: scripts, diagnostics: [] })
  assert.match(read(), /^const/)
  const before = read()
  assert.equal((await runOxc(root, 'fmt', scripts, { check: true })).diagnostics[0].code, 'FORMAT_REQUIRED')
  assert.equal(read(), before)
  assert.deepEqual(await runOxc(root, 'fmt', scripts, {}), { changed: scripts, diagnostics: [] })
  assert.match(read(), /const x = 2/)
  assert.deepEqual(await runOxc(root, 'fmt', scripts, { check: true }), { changed: [], diagnostics: [] })
})
