import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { receive, send } from '../../lib/rpc.js'
import { compile, render } from '../../lib/template.js'
import { declarations, study } from './prototype.mjs'

const page = 'src/pages/index.kiem'
const loader = 'src/pages/index.page.ts'
const list = 'src/components/Notes.kiem'
const layout = 'src/layouts/Metadata.kiem'
const read = file => readFileSync(join(import.meta.dirname, file), 'utf8')
const model = declarations(join(import.meta.dirname, loader))
const broken = read(list).replace('note.title', 'note.titel').replace(/\r?\n/g, '\r\n')
const flag = read(page).replace('data-bind-noindex="draft"', 'noindex="false"')
const span = ({ line, column, endColumn }) => [line, column, endColumn]

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-props-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  cpSync(join(import.meta.dirname, 'src'), join(root, 'src'), { recursive: true })
  return root
}

function cli(root, name, status = 0) {
  const result = spawnSync(process.execPath, ['bin/kiem.mjs', name, '--json', '--root', root], { encoding: 'utf8' })
  assert.equal(result.status, status, result.stderr + result.stdout)
  return JSON.parse(result.stdout)
}

test('usage supplies hints, declarations distinguish keys, types and optional props', () => {
  assert.deepEqual(model.errors, [])
  for (const file of [page, list, layout]) assert.deepEqual(study(file, read(file), model).findings, [])
  const inferred = study(layout, read(layout).replace('props.title', 'props.titel'))
  assert.deepEqual(inferred.reads, ['titel', 'url', 'noindex'])
  assert.deepEqual(inferred.findings, [])
  assert.deepEqual(study(page, read(page), model).candidates.get('<Metadata'), ['title', 'url', 'noindex'])
  assert.deepEqual(study(list, broken, model).candidates.get('note'), ['title', 'url'])
  assert.deepEqual(study(list, read(list), model).candidates.get('props'), ['title', 'items'])

  for (const [file, source, expected] of [
    [page, '<Notes data-bind-items="items" />', [['Missing prop title', 'Notes']]],
    [page, '<Notes titel="a" data-bind-items="items" />', [['Unknown prop titel', 'titel'], ['Missing prop title', 'Notes']]],
    [page, read(page).replace('heading', 'headign'), [['Unknown field headign', 'headign']]],
    [page, flag, [['Expected boolean', 'noindex']]],
    [page, read(page).replace('"draft"', '"heading"'), [['Expected boolean', 'data-bind-noindex']]],
    [layout, read(layout).replace('props.title', 'props.titel'), [['Unknown field titel', 'props.titel']]],
    [list, read(list).replace('of props.items', 'of props.title'), [['Expected array', 'props.title']]],
    [list, broken, [['Unknown field titel', 'note.titel']]],
    [page, read(page).replace('{{ heading }}', '{{ note.title }}'), [['Unknown field note', 'note.title']]],
    [page, read(page).replace('"draft"', '"extra.draft"'), []],
    [page, read(page).replace('data-bind-noindex', 'noindex="false" data-bind-noindex'), []],
    [list, '<p data-if="props.absent">Optional</p>', []],
    [list, '<p data-each="props of props.items">{{ props.url }}</p>', []],
    [page, '<p>Plain HTML</p>', []],
  ]) {
    const { findings } = study(file, source, model)
    assert.deepEqual(findings.map(d => {
      assert.equal(d.file, file)
      return [d.message, source.split(/\r?\n/)[d.line - 1].slice(d.column - 1, d.endColumn - 1)]
    }), expected, source)
  }
})

test('return type inference loses the row shape when the only example disappears', t => {
  const root = project(t)
  const source = '<p data-each="note of items">{{ note.titel }}</p>'
  const infer = text => {
    writeFileSync(join(root, loader), text.replace('load(): Page', 'load()'))
    const inferred = declarations(join(root, loader))
    assert.deepEqual(inferred.errors, [])
    return study(page, source, inferred)
  }
  const one = infer(read(loader))
  assert.deepEqual(one.candidates.get('note'), ['title'])
  assert.deepEqual(one.findings.map(d => d.message), ['Unknown field titel'])
  const empty = infer(read(loader).replace("[{ title: 'Basil' }]", '[]'))
  assert.equal(empty.candidates.has('note'), false)
  assert.deepEqual(empty.findings, [])
  assert.deepEqual(study(page, source, model).candidates.get('note'), ['title', 'url'])
})

test('the same bad path passes an empty render and fails on a real row', t => {
  const root = project(t)
  const write = (file, text) => writeFileSync(join(root, file), text)
  write(list, broken)
  const typed = () => declarations(join(root, loader))
  const [before] = study(list, broken, model).findings
  assert.deepEqual(span(before), [4, 47, 57])
  assert.deepEqual(cli(root, 'lint').diagnostics, [])
  const [d] = cli(root, 'check', 1).diagnostics
  assert.equal(d.code, 'UNKNOWN_PROPERTY')
  assert.equal(d.file, list)
  assert.deepEqual(d.edit, { before: 'note.titel', after: 'note.title' })
  assert.deepEqual(span(d), span(before))
  assert.deepEqual(d.related.map(r => r.file), [page, page, loader])
  write(loader, read(loader).replace("[{ title: 'Basil' }]", '[]'))
  const empty = typed()
  assert.deepEqual(empty.errors, [])
  const result = study(list, broken, empty)
  assert.deepEqual(result.findings, [before])
  assert.deepEqual(result.candidates.get('note'), ['title', 'url'])
  assert.equal(cli(root, 'check').ok, true)
  write(loader, read(loader).replace("title: 'Basil'", 'title: 7'))
  assert.deepEqual(typed().errors.map(d => d.code), [2322])
  write(loader, read(loader))
  write(list, read(list))
  assert.deepEqual(cli(root, 'check').diagnostics, [])
  assert.equal(cli(root, 'build').routes[0].jsBytes, 0)
  const output = readFileSync(join(root, 'dist/client/index.html'), 'utf8')
  assert.match(output, /Basil/)
  assert.doesNotMatch(output, /robots/)
})

test('untyped rendering retains caller scope, slot fallback, strings, URL guard and booleans', () => {
  const components = { Notes: compile(read(list), list), Metadata: compile(read(layout), layout) }
  const data = { heading: 'Garden', draft: false, items: [{ title: 'Basil' }] }
  const html = (source, values = data) => render(compile(source, page), values, components)
  const output = html(read(page))
  assert.match(output, /<title>Garden<\/title>/)
  assert.match(output, /<h2>false<\/h2>/)
  assert.match(output, /<p>Garden<\/p>/)
  assert.doesNotMatch(output, /robots|canonical|<a |All notes/)
  assert.match(html(read(page).replace('<Metadata ', '<Metadata url="https://example.org/" '),
    { ...data, draft: true }), /canonical.*example.org[\s\S]*robots/)
  assert.match(html(flag), /robots/)
  assert.match(html('<Notes title="List" data-bind-items="items" />'), /All notes/)
  assert.throws(() => html(read(page).replace('"draft"', '"extra.draft"'), { ...data, extra: {} }),
    e => e.diagnostic.code === 'UNKNOWN_PROPERTY' && e.diagnostic.file === page)
  assert.throws(() => html(read(page), { ...data, items: [{}] }), e => e.diagnostic.code === 'UNKNOWN_PROPERTY')
  assert.throws(() => html(read(page).replace('{{ heading }}', '{{ note.title }}')),
    e => e.diagnostic.code === 'UNKNOWN_PROPERTY' && e.diagnostic.file === page)
})

test('lint and LSP agree on literal flags and leave custom row types open without importing the loader', t => {
  const root = project(t)
  const marker = join(root, 'executed')
  const trap = `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(marker)}, 'unexpected import')
`
  writeFileSync(join(root, loader), trap + read(loader))
  writeFileSync(join(root, list), broken)
  writeFileSync(join(root, page), flag)
  const { diagnostics } = cli(root, 'lint')
  assert.deepEqual(diagnostics.map(d => d.code), ['AMBIGUOUS_FLAG'])
  assert.deepEqual(span(diagnostics[0]), [1, 37, 44])

  const uri = file => pathToFileURL(join(root, file)).href
  const document = file => ({ uri: uri(file) })
  let input = ''
  const frame = (method, params, id) => send({ write: text => input += text }, { method, params, id })
  const open = (file, text) => frame('textDocument/didOpen', { textDocument: { ...document(file), version: 1, text } })
  const change = file => frame('textDocument/didChange', {
    textDocument: { ...document(file), version: 2 }, contentChanges: [{ text: read(file) }],
  })
  const query = (id, file, line, character, kind = 'completion') => frame('textDocument/' + kind,
    { textDocument: document(file), position: { line, character } }, id)
  frame('initialize', { rootUri: uri(''), capabilities: {} }, 1)
  frame('initialized', {})
  open(list, broken)
  query(2, list, 3, 48) // no|te.titel
  query(3, list, 3, 51) // note.|titel
  query(4, list, 1, 15) // props.|title
  open(page, flag)
  query(5, page, 0, 29, 'definition') // heading
  query(6, page, 0, 20) // data-bind-|title
  change(page)
  change(list)
  frame('shutdown', {}, 7)

  const args = process.env.KIEM_TEST_SERVER ? [process.env.KIEM_TEST_SERVER] : ['bin/kiem.mjs', 'lsp', '--stdio']
  const result = spawnSync(process.execPath, args, { input, timeout: 30000 })
  assert.equal(result.status, 0, String(result.stderr))
  const packets = []
  const stream = new PassThrough()
  receive(stream, packet => packets.push(packet), () => assert.fail('Invalid LSP frame'))
  stream.end(result.stdout)
  const reply = id => packets.find(p => p.id === id).result
  const published = file => packets.filter(p => p.method === 'textDocument/publishDiagnostics' && p.params.uri === uri(file))
    .map(p => p.params.diagnostics)
  assert.equal(reply(1).capabilities.positionEncoding, 'utf-16')
  assert.deepEqual(reply(2).map(i => i.label), ['note'])
  assert.deepEqual(reply(3), [])
  assert.deepEqual(reply(4), [])
  assert.equal(reply(5).uri, uri(loader))
  assert.ok(reply(6).some(i => i.label === 'data-bind-item'))
  assert.ok(!reply(6).some(i => i.label === 'data-bind-noindex'))
  assert.deepEqual(published(list), [[], [], []])
  const [[warning], ...fixed] = published(page)
  assert.equal(warning.code, diagnostics[0].code)
  assert.deepEqual(warning.range, { start: { line: 0, character: 36 }, end: { line: 0, character: 43 } })
  assert.equal(warning.relatedInformation[0].location.uri, uri(layout))
  assert.deepEqual(fixed, [[], []])
  assert.equal(existsSync(marker), false)
})
