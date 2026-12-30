import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSite } from '../../lib/build.js'
import { formatDocument } from '../../lib/format.js'
import { compile, render as renderTemplate } from '../../lib/template.js'

const bin = fileURLToPath(new URL('../../bin/kiem.mjs', import.meta.url))
const page = 'src/pages/review.kiem'
const loader = 'src/pages/review.page.ts'
const card = 'src/components/NoteCard.kiem'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem editor-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const file of ['src', 'kiem.config.json'])
    cpSync(new URL('../../examples/blog/' + file, import.meta.url), join(root, file), { recursive: true })
  cpSync(new URL('./editor/src', import.meta.url), join(root, 'src'), { recursive: true })
  const read = file => readFileSync(join(root, file), 'utf8')
  const write = (file, source) => writeFileSync(join(root, file), source)
  function cli(status, ...args) {
    const run = [bin, ...args, '--json', '--root', root]
    if (globalThis.Deno) run.unshift('run', '-A')
    const result = spawnSync(process.execPath, run, { encoding: 'utf8', timeout: 20000 })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stderr + result.stdout)
    return JSON.parse(result.stdout)
  }
  async function render() {
    await buildSite(root)
    const output = 'dist/client/'
    const pages = readdirSync(join(root, output), { recursive: true }).filter(file => file.endsWith('.html'))
    return Object.fromEntries(pages.map(file => [file.replaceAll('\\', '/'), read(output + file)]))
  }
  return { root, read, write, render, cli }
}

function selected(source, diagnostic) {
  return source.split(/\r?\n/)[diagnostic.line - 1].slice(diagnostic.column - 1, diagnostic.endColumn - 1)
}

export async function editorCorpus(t, { call, notify, next, done }) {
  const { root, read, write, render, cli } = project(t)
  const url = file => pathToFileURL(join(root, file)).href
  const before = await render()
  assert.match(before['blog/peas/index.html'], /<article><p>Give each plant a support\.<\/p>/)
  const review = before['review/index.html']
  assert.match(review, /<h2>🌱 Peas &amp; beans<\/h2>/)
  assert.match(review, /<b>Featured<\/b>/)
  assert.match(review, /Harvest  <em>Peas &amp; beans<\/em>!/)
  assert.match(review, /<pre> A   B\r?\n  C<\/pre>/)
  assert.match(review, /data-show="count>=2"/)

  const clean = cli(0, 'lint')
  assert.deepEqual(clean.diagnostics, [])
  const templates = new Map(clean.files.map(file => [file, read(file)]))
  assert.ok(cli(0, 'fmt').changed.includes(page))
  for (const [file, source] of templates) {
    const formatted = formatDocument(source, {}, file)
    assert.equal(read(file), formatted, file)
    assert.equal(formatDocument(formatted, {}, file), formatted, file)
  }
  assert.deepEqual(await render(), before)

  // Only a trusted, rendered check sees page data. The slot reads the caller's loop item.
  const source = read(page)
  const data = read(loader)
  const badSlot = source.replace('note.title', 'note.titel')
  write(page, badSlot)
  const [field] = cli(1, 'check').diagnostics
  assert.equal(field.code, 'UNKNOWN_PROPERTY')
  assert.equal(selected(badSlot, field), 'note.titel')
  assert.deepEqual(field.edit, { before: 'note.titel', after: 'note.title' })
  write(loader, 'export const load = () => ({ notes: [] })')
  assert.deepEqual(cli(0, 'check').diagnostics, [])
  const badKey = `<div data-state='{"open":true}'><button data-bind-aria-expanded="open">Menu</button></div>`
  write(page, badKey)
  const [state] = cli(1, 'check').diagnostics
  assert.equal(state.code, 'UNKNOWN_PROPERTY')
  assert.equal(selected(badKey, state), 'open')
  assert.match(state.hint, /data-state/)
  assert.equal(state.edit, undefined)
  write(page, source)

  const nested = 'src/components/blog/Card.kiem'
  mkdirSync(join(root, 'src/components/blog'))
  write(nested, '<article>Card</article>')
  const [path] = cli(1, 'check').diagnostics
  assert.deepEqual([path.code, path.file], ['INVALID_COMPONENT_NAME', nested])

  // From here on only source tools and LSP may touch this workspace.
  const sentinel = join(root, 'loader-ran')
  write(loader, data + '\nimport fs from "node:fs"\nfs.writeFileSync(' + JSON.stringify(sentinel) + ', "ran")')
  const cases = [
    ['broken', '<main>\r\n  🌱 <p></section>\r\n</main>', 'MISMATCHED_TAG', '</section>'],
    ['case', '<main>\r\n  🌱 <Notecard />\r\n</main>', 'UNKNOWN_COMPONENT', 'Notecard', 'NoteCard'],
    ['key', `<div data-state='{"count":2}'><p data-show="cuont>=2">More</p></div>`, 'UNKNOWN_STATE_KEY', 'cuont', 'count'],
    ['flag', '<NoteCard featured="false" />', 'AMBIGUOUS_FLAG', 'featured'],
    ['fallback', '<p data-if="ready">Ready</p>\r\n🌱 <p data-else>Later</p>', 'UNSUPPORTED_ELSE_DIRECTIVE', 'data-else'],
    ['event', '<form data-on-submit="send"></form>', 'UNSUPPORTED_EVENT_DIRECTIVE', 'data-on-submit'],
    ['spelling', `<div data-state='{"name":"","open":false}'><input data-modle="name"><p data-shwo="open">Hi</p></div>`],
    ['custom', '<button data-endpoint="/save" data-on-ready="init" data-model-id="product">Save</button>'],
    ['slot', badSlot],
    ['binding', badKey],
  ]
  for (const [name, text] of cases) {
    const file = 'src/pages/' + name + '.kiem'
    write(file, text)
    if (name === 'spelling' || name === 'custom') {
      const template = compile(text, file)
      assert.equal(renderTemplate(template, {}), text)
      assert.equal(renderTemplate(compile(formatDocument(text), file), {}), text)
    }
  }
  const { diagnostics } = cli(1, 'lint')
  assert.equal(diagnostics.length, cases.filter(([, , code]) => code).length)

  await call('initialize', { rootUri: url(''), capabilities: {} })
  notify('initialized', {})
  async function published(uri) {
    const packet = await next()
    assert.equal(packet.method, 'textDocument/publishDiagnostics')
    assert.equal(packet.params.uri, uri)
    return packet.params.diagnostics
  }
  async function open(file, text, inspect) {
    const uri = url(file)
    const textDocument = { uri }
    notify('textDocument/didOpen', { textDocument: { uri, text, version: 1, languageId: 'kiem' } })
    const query = (method, params) => call('textDocument/' + method, { textDocument, ...params })
    const change = async text => {
      notify('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text }] })
      assert.deepEqual(await published(uri), [])
    }
    await inspect(await published(uri), query, change)
    notify('textDocument/didClose', { textDocument })
    assert.deepEqual(await published(uri), [])
  }
  for (const [file, text] of templates) {
    await open(file, text, async (errors, query, change) => {
      assert.deepEqual(errors, [], file)
      const edits = await query('formatting', { options: { insertSpaces: true, tabSize: 2 } })
      assert.equal(edits[0]?.newText ?? text, read(file))
      if (file !== page) return
      await change(read(file))
      assert.deepEqual(await query('formatting'), [])
      const line = source.split('\n').findIndex(line => line.includes('note.title'))
      const character = source.split('\n')[line].indexOf('title')
      const target = await query('definition', { position: { line, character } })
      assert.equal(target.uri, url(loader))
      const declaration = data.split('\n')[target.range.start.line]
      assert.equal(declaration.slice(target.range.start.character, target.range.end.character), 'title')
    })
  }
  for (const [name, text, code, token, replacement] of cases) {
    const file = 'src/pages/' + name + '.kiem'
    const reports = diagnostics.filter(d => d.file === file)
    await open(file, text, async (errors, query, change) => {
      assert.deepEqual(errors.map(d => d.code), code ? [code] : [], name)
      assert.deepEqual(reports.map(d => d.code), errors.map(d => d.code))
      if (!code) return
      const [d] = reports
      const [problem] = errors
      assert.equal(selected(text, d), token)
      const line = d.line - 1
      const range = { start: { line, character: d.column - 1 }, end: { line, character: d.endColumn - 1 } }
      assert.deepEqual(problem.range, range)
      assert.equal(problem.severity, d.severity === 'warning' ? 2 : 1)
      assert.equal(problem.data.suggestion, d.suggestion)
      assert.deepEqual(problem.data.edit, d.edit)
      if (name === 'flag') assert.equal(problem.relatedInformation[0].location.uri, url(card))
      const actions = await query('codeAction', { range, context: { diagnostics: [problem] } })
      assert.deepEqual(actions.map(action => action.edit.changes[url(file)]),
        replacement ? [[{ range, newText: replacement }]] : [])
      if (replacement) await change(text.replace(token, replacement))
      if (name === 'broken') {
        assert.deepEqual(await query('formatting'), [])
        await change(text.replace(token, '</p>'))
      }
    })
  }
  await open('src/pages/nested.kiem', '<Card />', async (errors, query) => {
    assert.deepEqual(errors.map(d => d.code), ['UNKNOWN_COMPONENT'])
    assert.equal(await query('definition', { position: { line: 0, character: 2 } }), null)
  })
  assert.equal(await call('shutdown'), null)
  notify('exit')
  assert.equal((await done)[0], 0)
  assert.equal(existsSync(sentinel), false)
}
