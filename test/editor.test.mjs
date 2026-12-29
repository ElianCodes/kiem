import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loaderDefinition } from '../lib/loader-navigation.js'
import { analyzeDocument, componentFiles } from '../lib/editor.js'

const page = 'src/pages/index.kiem'
function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-editor-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  return root
}

test('editor resolves unsaved components and layouts without running a loader or rendering data', t => {
  const root = workspace(t)
  writeFileSync(join(root, 'src/pages/index.page.ts'), 'throw new Error("do not import")')
  const drafts = new Map([
    ['src/components/Counter.kiem', '<strong>{{ props.count }}</strong>'],
    ['src/layouts/Shell.kiem', '<!doctype html><html><head></head><body><slot /></body></html>'],
  ])
  const analyze = source => analyzeDocument(root, page, source, drafts)
  assert.deepEqual(analyze('<Shell><Counter data-bind-count="item.count" />{{ user.name }}</Shell>'), [])
  assert.equal(analyze('<main><Shell /></main>')[0].code, 'LAYOUT_ROOT')
  const [typo] = analyze('<Shell>\r\n  🌱 <Coutner />\r\n</Shell>')
  assert.equal(typo.code, 'UNKNOWN_COMPONENT')
  assert.deepEqual([typo.file, typo.line, typo.column, typo.endColumn], [page, 2, 7, 14])
  assert.equal(typo.suggestion, 'Counter')
  assert.deepEqual(typo.edit, { before: 'Coutner', after: 'Counter' })
  assert.equal(typo.related[0].file, 'src/components/Counter.kiem')
  const [paired] = analyze('<Coutner>content</Coutner>')
  assert.equal(paired.suggestion, 'Counter')
  assert.equal(paired.edit, undefined)
})

test('editor preserves compiler diagnostics and validates literal state only in a known scope', t => {
  const root = workspace(t)
  for (const [source, code, phase] of [
    ['<main></div>', 'MISMATCHED_TAG', 'parse'],
    ['<div data-each="post in posts"></div>', 'INVALID_EACH', 'compile'],
    [`<div data-state='{"count":0}'><button data-on-click="counnt++">+</button></div>`, 'UNKNOWN_STATE_KEY', 'validate'],
  ]) {
    const [error] = analyzeDocument(root, page, source)
    assert.equal(error.code, code)
    assert.equal(error.phase, phase)
    assert.equal(error.file, page)
    assert.ok(error.hint)
  }
  assert.deepEqual(analyzeDocument(root, 'src/components/Label.kiem', '<span data-value="name"></span>'), [])
  assert.deepEqual(analyzeDocument(root, page, '<div data-bind-data-state="state"><span data-value="name"></span></div>'), [])
})

test('editor marks only the submit attribute on forms, with or without client state', t => {
  const root = workspace(t)
  const form = '<form\r\n  title="🌱" data-on-submit="send"></form>'
  for (const source of [form, `<div data-state='{"count":0}'>${form}</div>`]) {
    const diagnostics = analyzeDocument(root, page, source)
    assert.deepEqual(diagnostics.map(d => d.code), ['UNSUPPORTED_EVENT_DIRECTIVE'])
    const [d] = diagnostics
    assert.equal(d.severity, 'warning')
    assert.equal(d.line, 2)
    assert.equal(source.split('\r\n')[1].slice(d.column - 1, d.endColumn - 1), 'data-on-submit')
    assert.equal(d.edit, undefined)
  }
  assert.deepEqual(analyzeDocument(root, page, `
    <form method="post" action="/send" data-endpoint="/submit" data-on-ready="init"></form>
    <div data-on-submit="custom" data-state='{"count":0}'><button data-on-click="count++">+</button></div>
    <!-- <form data-on-submit="ignored"></form> -->`), [])
})

test('a Form component does not mask native forms beside it or in its slot', t => {
  const root = workspace(t)
  const drafts = new Map([['src/components/Form.kiem', '<div><slot /></div>']])
  const form = '<form title="🌱" data-on-submit="save"></form>'
  for (const source of [
    `<Form data-on-submit="prop" />\r\n${form}`,
    `<Form data-on-submit="prop">\r\n${form}</Form>`,
  ]) {
    const diagnostics = analyzeDocument(root, page, source, drafts)
    assert.deepEqual(diagnostics.map(d => d.code), ['UNSUPPORTED_EVENT_DIRECTIVE'])
    const [d] = diagnostics
    assert.equal(d.line, 2)
    assert.equal(form.slice(d.column - 1, d.endColumn - 1), 'data-on-submit')
  }
  assert.deepEqual(analyzeDocument(root, page, `
    <Form data-on-submit="prop" />
    <custom-form data-on-submit="library"></custom-form>
    <form data-on-ready="init" data-endpoint="/submit"></form>
    <script>const example = '${form}'</script>
    <style>p::before { content: '${form}' }</style>
    <textarea>${form}</textarea>
    <!-- ${form} -->`, drafts), [])
})

test('only an untyped click button inside a native form gets a warning', t => {
  const root = workspace(t)
  const drafts = new Map([['src/components/Form.kiem', '<div><slot /></div>']])
  const button = '<button data-on-click="n++">+</button>'
  const source = `<div data-state='{"n":1}'>
    <Form>${button}</Form>
    <form>
      <Form></Form>
      <fieldset>${button}</fieldset>
      <button type="button" data-on-click="n++">+</button>
      <button type="submit" data-on-click="n++">Submit</button>
      <button type="reset" data-on-click="n++">Reset</button>
      <button data-bind-type="kind" data-on-click="n++">Dynamic</button>
      <button>Submit</button>
      <textarea>${button}</textarea>
    </form>
    <!-- <form> -->${button}
  </div>`
  const diagnostics = analyzeDocument(root, page, source, drafts)
  assert.deepEqual(diagnostics.map(d => [d.code, d.line]), [['IMPLICIT_FORM_SUBMIT', 5]])
})

test('component index ignores symlinks and path traversal even in open buffers', t => {
  const root = workspace(t)
  const outside = workspace(t)
  writeFileSync(join(outside, 'Outside.kiem'), '<div />')
  mkdirSync(join(root, 'src/components'))
  writeFileSync(join(root, 'src/components/Card.kiem'), '<div />')
  symlinkSync(join(outside, 'Outside.kiem'), join(root, 'src/components/Linked.kiem'), 'file')
  symlinkSync(outside, join(root, 'src/layouts'), 'dir')
  const drafts = new Map([
    ['src/components/../Other.kiem', ''],
    ['src/components/Linked.kiem', ''],
    ['src/layouts/Outside.kiem', ''],
  ])
  assert.deepEqual([...componentFiles(root, drafts)], [['Card', 'src/components/Card.kiem']])
})

test('site and starter templates have no editor diagnostics', () => {
  for (const name of ['site', 'starter']) {
    const root = fileURLToPath(new URL('../' + name + '/', import.meta.url))
    const templates = readdirSync(join(root, 'src'), { recursive: true }).filter(file => file.endsWith('.kiem'))
    assert.ok(templates.length > 0)
    for (const path of templates) {
      const file = 'src/' + path.replaceAll('\\', '/')
      const source = readFileSync(join(root, file), 'utf8')
      assert.deepEqual(analyzeDocument(root, file, source), [], name + '/' + file)
    }
  }
})

test('loader navigation follows literal data in TS, JS and MJS without running the module', t => {
  for (const ext of ['ts', 'js', 'mjs']) {
    const root = workspace(t)
    const file = 'src/pages/index.page.' + ext
    const code = [
      'throw new Error("never import")',
      '// posts: [{ title: "misleading" }]',
      'const posts = [{ title: "🍃", tags: [{ name: "plant" }] }]' + (ext === 'ts' ? ' as const' : ''),
      'export const load = async () => ({ posts })',
    ].join('\r\n')
    writeFileSync(join(root, file), code)
    const at = (...path) => loaderDefinition(root, page, path)
    assert.equal(at('posts').file, file)
    assert.equal(at('posts').start, code.lastIndexOf('posts'))
    assert.equal(at('posts', '[]', 'title').start, code.lastIndexOf('title'))
    assert.equal(at('posts', '[]', 'tags', '[]', 'name').start, code.lastIndexOf('name'))
    writeFileSync(join(root, file), 'export async function load() { return { posts: await fetchPosts() } }')
    const dynamic = at('posts', '[]', 'title')
    assert.equal(dynamic.text.slice(dynamic.start, dynamic.end), 'posts')
  }
})

test('loader navigation rejects ambiguous files, out-of-project paths and symbolic links', t => {
  const root = workspace(t)
  const other = workspace(t)
  const load = 'export function load() { return { posts: [] } }'
  const source = 'src/pages/index.page.ts'
  const follow = name => loaderDefinition(root, name, ['posts'])
  writeFileSync(join(other, source), load)
  symlinkSync(join(other, source), join(root, source))
  assert.equal(follow(page), undefined)
  symlinkSync(join(other, 'src/pages'), join(root, 'src/pages/via-link'), 'dir')
  assert.equal(follow('src/pages/via-link/index.kiem'), undefined)
  assert.equal(follow('src/pages/../pages/index.kiem'), undefined)
  rmSync(join(root, source))
  writeFileSync(join(root, source), load)
  writeFileSync(join(root, 'src/pages/index.page.js'), load)
  assert.equal(follow(page), undefined)
})

test('data-show diagnostics preserve the compiler’s key-only edits and avoid dynamic scopes', t => {
  const root = workspace(t)
  const state = '<div data-state=\'{"drops":0,"open":false}\'>\r\n'
  const analyze = source => analyzeDocument(root, page, state + source + '</div>')
  for (const [condition, key, correct] of [['drpos < 0', 'drpos', 'drops'], [' !opne', 'opne', 'open'], ['drpos &gt;= 2', 'drpos', 'drops']]) {
    const source = '🌿<p data-show="' + condition + '">{{ item.title }}</p>'
    const [error] = analyze(source)
    const at = source.indexOf(key)
    assert.equal(error.code, 'UNKNOWN_STATE_KEY')
    assert.deepEqual([error.line, error.column, error.endColumn], [2, at + 1, at + key.length + 1])
    assert.deepEqual(error.edit, { before: key, after: correct })
    assert.deepEqual(analyze(source.replace(key, correct)), [])
  }
  assert.equal(analyze('<p data-show="drops > open"></p>')[0].code, 'INVALID_SHOW')
  assert.equal(analyze('<p data-show="open > 1"></p>')[0].code, 'INVALID_SHOW')
  assert.deepEqual(analyze('<p data-bind-data-state="item" data-show="unknown > 1"></p>'), [])
  assert.deepEqual(analyze('<p data-show="drpos > 0"></p><p data-show="drpos > 0"></p>'), [])
})
