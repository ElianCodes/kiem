import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { JSDOM } from 'jsdom'
import { compile, render } from '../lib/template.js'
import { analyzeDocument } from '../lib/editor.js'

const card = '<b data-if="props.featured">Featured</b>'
const shell = '<!doctype html><html><head><meta data-if="props.noindex" name="robots" content="noindex"></head><body><slot /></body></html>'
const page = 'src/pages/index.kiem'
const files = new Map([['src/components/Card.kiem', card], ['src/layouts/Shell.kiem', shell]])

test('literal flags retain string semantics and bound booleans control badges and indexing', () => {
  const components = { Card: compile(card, 'Card.kiem'), Shell: compile(shell, 'Shell.kiem') }
  for (const [flag, expected] of [['', false], ['="false"', true], ['="true"', true], [null, null]]) {
    const attr = name => flag === null ? 'data-bind-' + name + '="active"' : name + flag
    const source = `<Shell ${attr('noindex')}><Card ${attr('featured')} /></Shell>`
    for (const active of [true, false]) {
      const { document } = new JSDOM(render(compile(source, page), { active }, components)).window
      assert.equal(!!document.querySelector('b'), expected ?? active)
      assert.equal(!!document.head.querySelector('meta[name=robots]'), expected ?? active)
    }
  }
})

test('CLI and editor point at the same caller and condition without editing the flag', t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-props-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['pages', 'components', 'layouts']) mkdirSync(join(root, 'src', dir), { recursive: true })
  for (const [name, source] of files) writeFileSync(join(root, name), source)
  const source = '<Shell noindex="false">\r\n🌱 <Card featured />\r\n</Shell>'
  writeFileSync(join(root, page), source)
  const result = spawnSync(process.execPath, ['bin/kiem.mjs', 'lint', '--root', root, '--json', '--fix'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const warnings = analyzeDocument(root, page, source)
  assert.deepEqual(JSON.parse(result.stdout).diagnostics, warnings)
  assert.deepEqual(warnings.map(d => [d.code, d.line, d.column, d.endColumn, d.related[0].file]), [
    ['AMBIGUOUS_FLAG', 1, 8, 15, 'src/layouts/Shell.kiem'],
    ['AMBIGUOUS_FLAG', 2, 10, 18, 'src/components/Card.kiem'],
  ])
  assert.equal(readFileSync(join(root, page), 'utf8'), source)
  const changed = new Map([['src/components/Card.kiem', '<p>{{ props.featured }}</p>']])
  assert.deepEqual(analyzeDocument(root, page, '<Card featured="false" />', changed), [])
  assert.deepEqual(analyzeDocument(root, page, '<Card featured data-bind-featured="active" /><input disabled><Card featured="" />'), [])
  changed.set('src/components/Card.kiem', '<b data-each="props of items" data-if="props.featured">Value</b>')
  assert.deepEqual(analyzeDocument(root, page, '<Card featured />', changed), [])
})
