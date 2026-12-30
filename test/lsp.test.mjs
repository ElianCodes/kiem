import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PassThrough } from 'node:stream'
import { editorCorpus } from './fixtures/editor-corpus.mjs'
import { receive, send } from '../lib/rpc.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const url = path => pathToFileURL(path).href

test('LSP framing accepts partial UTF-8 bytes and multiple frames in one write', () => {
  const stream = new PassThrough()
  const messages = []
  const invalid = []
  receive(stream, packet => messages.push(packet), fatal => invalid.push(fatal))
  const json = '{"value":"🌿 KIEM"}'
  const body = Buffer.from('Content-Length: ' + Buffer.byteLength(json) + '\r\nContent-Type: application/vscode-jsonrpc; charset=utf-8\r\n\r\n' + json)
  for (const byte of body) stream.write(Buffer.from([byte]))
  stream.write(Buffer.concat([body, Buffer.from('Content-Length: 1\r\n\r\n{'), body]))
  stream.end('Content-Length: 99999999999\r\n\r\n')
  assert.deepEqual(messages, Array(3).fill(JSON.parse(json)))
  assert.deepEqual(invalid, [false, true])
})

test('conflicting LSP frame lengths stop the reader', () => {
  const stream = new PassThrough()
  const failures = []
  receive(stream, () => assert.fail('Unexpected frame'), fatal => failures.push(fatal))
  stream.write('Content-Length: 2\r\nContent-Length: 3\r\n\r\n{}')
  stream.end('Content-Length: 2\r\n\r\n{}')
  assert.deepEqual(failures, [true])
})

function client(t) {
  const invocation = process.env.KIEM_TEST_SERVER ? [process.env.KIEM_TEST_SERVER] : [bin, 'lsp', '--stdio']
  if (globalThis.Deno) invocation.unshift('run', '--allow-read', '--allow-env')
  const child = spawn(process.execPath, invocation)
  const done = once(child, 'close')
  t.after(() => { if (child.exitCode === null) child.kill() })
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += String(chunk) })
  const queue = []
  let resume
  function push(packet) {
    if (resume) { const take = resume; resume = undefined; take(packet) }
    else queue.push(packet)
  }
  receive(child.stdout, push, () => push({ failure: 'Unexpected stdout' }))
  child.on('exit', () => push({ failure: 'Server exited early' }))
  async function next() {
    const packet = queue.length ? queue.shift() : await new Promise(resolve => { resume = resolve })
    assert.equal(packet.failure, undefined, stderr || packet.failure)
    assert.equal(packet.jsonrpc, '2.0')
    return packet
  }
  let sequence = 0
  async function call(method, params = {}) {
    const id = ++sequence
    send(child.stdin, { method, params, id })
    const payload = await next()
    assert.equal(payload.id, id, JSON.stringify(payload))
    assert.ok(!payload.error, JSON.stringify(payload.error))
    return payload.result
  }
  const notify = (method, params) => send(child.stdin, { method, params })
  return { child, done, next, call, notify, stderr: () => stderr }
}

test('stdio LSP diagnoses unsaved code, offers a checked fix and navigates to the local component', { timeout: 20000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem lsp-'))
  const project = join(root, 'site')
  mkdirSync(join(project, 'src/pages'), { recursive: true })
  mkdirSync(join(project, 'src/components'))
  const sentinel = join(root, 'loader-ran')
  const loader = join(project, 'src/pages/index.page.ts')
  writeFileSync(loader, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(sentinel)}, 'ran')
export function load() {
  return {
    posts: [
      { title: "Test" }
    ]
  }
}`)
  const component = join(project, 'src/components/Counter.kiem')
  writeFileSync(component, '<output>0</output>')
  const uri = url(join(project, 'src/pages/index.kiem'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const { child, done, next, call, notify, stderr } = client(t)
  const textDocument = { uri }
  async function diagnostics() {
    const packet = await next()
    assert.equal(packet.method, 'textDocument/publishDiagnostics', JSON.stringify(packet))
    assert.equal(packet.params.uri, uri)
    return packet.params.diagnostics
  }
  notify('textDocument/didOpen', { textDocument: { uri, text: '<Before />', version: 1 } })
  send(child.stdin, { id: 'early', method: 'textDocument/formatting', params: { textDocument } })
  assert.equal((await next()).error.code, -32002)
  const init = await call('initialize', { workspaceFolders: [{ uri: url(root), name: 'monorepo' }], capabilities: {} })
  assert.equal(init.capabilities.positionEncoding, 'utf-16')
  assert.equal(init.capabilities.textDocumentSync.change, 1)
  assert.equal(init.capabilities.documentFormattingProvider, true)
  notify('initialized', {})
  const draft = '<main>\r\n  🌱 <Coutner />\r\n</main>'
  notify('textDocument/didOpen', { textDocument: { uri, text: draft, languageId: 'kiem', version: 1 } })
  const [d] = await diagnostics()
  assert.equal(d.code, 'UNKNOWN_COMPONENT')
  assert.equal(d.severity, 1)
  assert.equal(d.range.start.line, 1)
  assert.equal(d.range.start.character, 6)
  assert.equal(d.data.edit.before, 'Coutner')
  const query = { textDocument, range: d.range, context: { diagnostics: [d] } }
  assert.deepEqual(await call('textDocument/codeAction', { ...query, context: { only: ['source'] } }), [])
  const [fix] = await call('textDocument/codeAction', query)
  assert.equal(fix.kind, 'quickfix')
  const [edit] = fix.edit.changes[uri]
  assert.deepEqual(edit.range, d.range)
  assert.equal(edit.newText, 'Counter')
  const change = (version, text) => notify('textDocument/didChange', {
    textDocument: { uri, version }, contentChanges: [{ text }],
  })
  change(2, draft.replace('Coutner', edit.newText))
  assert.deepEqual(await diagnostics(), [])
  change(1, '<Again />')
  assert.deepEqual(await call('textDocument/codeAction', query), [])
  const cursor = { textDocument, position: { line: 1, character: 9 } }
  const target = await call('textDocument/definition', cursor)
  assert.equal(target.uri, url(component))
  assert.match((await call('textDocument/hover', cursor)).contents.value, /Counter.kiem/)
  assert.ok((await call('textDocument/hover', cursor)).contents.value.includes(url(component) + '#L1,1'))
  const choices = await call('textDocument/completion', cursor)
  const item = choices.find(item => item.label === 'Counter')
  assert.deepEqual(item.textEdit.range, edit.range)
  change(3, '<div data-each="post of posts">{{ post.title }}</div>')
  assert.deepEqual(await diagnostics(), [])
  const follow = (character, feature = 'definition') => call('textDocument/' + feature,
    { textDocument, position: { line: 0, character } })
  const post = await follow(35)
  assert.equal(post.uri, uri)
  assert.deepEqual(post.range, { start: { line: 0, character: 16 }, end: { line: 0, character: 20 } })
  for (const pos of [16, 25]) {
    const source = await follow(pos)
    assert.equal(source.uri, url(loader))
    assert.deepEqual(source.range.start, { line: 3, character: 4 })
  }
  const title = await follow(41)
  assert.equal(title.uri, url(loader))
  assert.deepEqual(title.range.start, { line: 4, character: 8 })
  const tip = await follow(36, 'hover')
  assert.equal(tip.range.start.character, 34)
  assert.ok(tip.contents.value.includes(uri + '#L1,17'))
  assert.ok(tip.contents.value.includes(url(loader) + '#L4,5'))
  const attr = { textDocument, position: { line: 0, character: 11 } }
  const list = await call('textDocument/completion', attr)
  assert.ok(list.some(item => item.label === 'data-each' && item.textEdit.range.start.character === 5))
  assert.match((await call('textDocument/hover', attr)).contents.value, /data-each/)
  change(4, '<div></p>')
  assert.equal((await diagnostics())[0].code, 'MISMATCHED_TAG')
  const format = (options = { tabSize: 4, insertSpaces: true }, version) =>
    call('textDocument/formatting', { textDocument: { uri, version }, options })
  assert.deepEqual(await format(), [])
  const compact = '<main><p>🌱 {{title}}</p></main>'
  change(5, compact)
  assert.deepEqual(await diagnostics(), [])
  assert.equal(await format(undefined, 4), null)
  const [formatted] = await format()
  assert.deepEqual(formatted.range, {
    start: { line: 0, character: 0 }, end: { line: 0, character: compact.length },
  })
  assert.equal(formatted.newText, '<main>\n    <p>🌱 {{ title }}</p>\n</main>')
  change(6, formatted.newText.replaceAll('\n', '\r\n') + '\r\n')
  assert.deepEqual(await diagnostics(), [])
  assert.deepEqual(await format(), [])
  const [tabs] = await format({ tabSize: 2, insertSpaces: false })
  assert.deepEqual(tabs.range.end, { line: 3, character: 0 })
  assert.equal(tabs.newText, '<main>\r\n\t<p>🌱 {{ title }}</p>\r\n</main>\r\n')
  change(7, '<img src="/logo.png">')
  const [warning] = await diagnostics()
  assert.equal(warning.code, 'MISSING_ALT')
  assert.equal(warning.severity, 2)
  assert.equal(warning.data.severity, 'warning')
  for (const trigger of ['!', '>', '=', ' '])
    assert.ok(init.capabilities.completionProvider.triggerCharacters.includes(trigger))
  const outer = '<div data-state=\'{"drops":0,"open":true}\'>'
  const inner = '  🌿<section data-state=\'{"drops":2,"local":false}\'>'
  const paragraph = '    <p data-show="drpos>=2">{{ message }}</p>'
  const template = body => [outer, inner, body, '  </section>', '</div>'].join('\r\n')
  const point = character => ({ line: 2, character })
  const feature = (method, at) => call('textDocument/' + method, { textDocument, position: point(at) })
  change(8, template(paragraph))
  const [typo] = await diagnostics()
  const key = paragraph.indexOf('drpos')
  const keyRange = { start: point(key), end: point(key + 5) }
  assert.equal(typo.code, 'UNKNOWN_STATE_KEY')
  assert.deepEqual(typo.range, keyRange)
  const actions = { textDocument, range: typo.range, context: { diagnostics: [typo] } }
  const [correction] = await call('textDocument/codeAction', actions)
  assert.deepEqual(correction.edit.changes[uri], [{ range: keyRange, newText: 'drops' }])
  change(9, template(paragraph.replace('drpos', 'drops')))
  assert.deepEqual(await diagnostics(), [])
  assert.deepEqual(await call('textDocument/codeAction', actions), [])
  const local = await feature('definition', key + 2)
  const at = inner.indexOf('drops')
  assert.equal(local.uri, uri)
  assert.deepEqual(local.range, { start: { line: 1, character: at }, end: { line: 1, character: at + 5 } })
  const stateTip = await feature('hover', key + 2)
  assert.deepEqual(stateTip.range, keyRange)
  assert.match(stateTip.contents.value, /data-state.*number.*>=/)
  assert.ok(stateTip.contents.value.includes(uri + '#L2,' + (at + 1)))
  assert.equal(await feature('definition', key + 7), null)
  const comparison = await feature('completion', key + 6)
  assert.deepEqual(comparison.map(item => item.label), ['>', '>='])
  assert.deepEqual(comparison[0].textEdit, {
    range: { start: point(key + 5), end: point(key + 7) }, newText: '>',
  })
  const negative = '    <p data-show="!local">Local</p>'
  change(10, template(negative))
  assert.deepEqual(await diagnostics(), [])
  const before = negative.indexOf('local')
  const keys = await feature('completion', before)
  assert.deepEqual(keys.map(item => item.label), ['drops', 'local'])
  assert.deepEqual(keys[0].textEdit.range, { start: point(before), end: point(before + 5) })
  assert.equal((await feature('definition', before + 1)).range.start.character, inner.indexOf('local'))
  writeFileSync(component, '<b data-if="props.featured">Featured</b>')
  change(11, '<main>🌱 <Counter featured="false" /></main>')
  const [flag] = await diagnostics()
  assert.equal(flag.code, 'AMBIGUOUS_FLAG')
  assert.deepEqual(flag.range, { start: { line: 0, character: 18 }, end: { line: 0, character: 26 } })
  assert.equal(flag.relatedInformation[0].location.uri, url(component))
  const photo = '<figure data-scroll="fade-up">Photo</figure>'
  change(12, photo)
  assert.deepEqual(await diagnostics(), [])
  const preset = photo.indexOf('fade-up')
  const config = join(project, 'kiem.config.json')
  writeFileSync(join(root, 'kiem.config.json'), '{"experimental":{"motion":true}}')
  assert.deepEqual(await follow(preset, 'completion'), []) // Parent project cannot opt this site in.
  assert.equal(await follow(preset, 'hover'), null)
  writeFileSync(config, '{"experimental":{"motion":true}}')
  const [fade] = await follow(preset + 5, 'completion')
  assert.deepEqual(fade.textEdit, {
    range: { start: { line: 0, character: preset }, end: { line: 0, character: preset + 7 } }, newText: 'fade-up',
  })
  assert.ok((await follow(preset + 5, 'hover')).contents.value.includes(fade.detail))
  change(13, photo.replace('fade-up', 'fdae-up'))
  const [motionTypo] = await diagnostics()
  assert.equal(motionTypo.code, 'INVALID_MOTION')
  assert.equal(motionTypo.range.start.character, preset)
  const [repair] = await call('textDocument/codeAction', {
    textDocument, range: motionTypo.range, context: { diagnostics: [motionTypo] },
  })
  assert.deepEqual(repair.edit.changes[uri], [{ range: motionTypo.range, newText: 'fade-up' }])
  // The extension watches the config. Revalidate the same unsaved buffer on
  // edits, deletion and recreation without waiting for a template edit.
  const refreshConfig = () => notify('workspace/didChangeWatchedFiles', { changes: [] })
  writeFileSync(config, '{"experimental":{"motion":false}}')
  refreshConfig()
  assert.deepEqual(await diagnostics(), [])
  assert.deepEqual(await call('textDocument/codeAction', { textDocument, range: motionTypo.range }), [])
  writeFileSync(config, '{"experimental":{"motion":true}}')
  refreshConfig()
  assert.deepEqual(await diagnostics(), [motionTypo])
  rmSync(config)
  refreshConfig()
  assert.deepEqual(await diagnostics(), [])
  writeFileSync(config, '{"experimental":{"motion":true}}')
  refreshConfig()
  assert.deepEqual(await diagnostics(), [motionTypo])
  change(14, photo)
  assert.deepEqual(await diagnostics(), [])
  for (const value of ['{"experimental":{"motion":false}}', '{"experimental":']) {
    writeFileSync(config, value)
    assert.deepEqual(await follow(preset, 'completion'), [])
    assert.equal(await follow(preset, 'hover'), null)
    assert.ok((await follow(2, 'completion')).some(item => item.label === 'figure'))
  }
  const form = `<form data-state='{"n":1}'><button data-on-click="n++">+</button></form>`
  change(15, form)
  const [implicit] = await diagnostics()
  assert.equal(implicit.code, 'IMPLICIT_FORM_SUBMIT')
  assert.equal(implicit.severity, 2)
  const [buttonFix] = await call('textDocument/codeAction', {
    textDocument, range: implicit.range, context: { diagnostics: [implicit] },
  })
  assert.deepEqual(buttonFix.edit.changes[uri], [{ range: implicit.range, newText: 'type="button" data-on-click' }])
  change(16, form.replace('data-on-click', 'type="submit" data-on-click'))
  assert.deepEqual(await diagnostics(), [])
  notify('textDocument/didClose', { textDocument })
  assert.deepEqual(await diagnostics(), [])
  // Empty collections still have a schema. The provider and config supply
  // navigation without any document, loader, or installed Markdown reader.
  writeFileSync(config, '{"blog":{"source":"writing"}}')
  const blog = { uri: url(join(project, 'src/pages/blog/index.kiem')) }
  const each = '<p data-each="post of posts">{{ post.titel }}</p>'
  notify('textDocument/didOpen', { textDocument: { ...blog, text: each, version: 1 } })
  const { params } = await next()
  assert.equal(params.uri, blog.uri)
  assert.equal(params.diagnostics[0].data.edit.after, 'post.title')
  const ask = (method, character) => call('textDocument/' + method, { textDocument: blog, position: { line: 0, character } })
  const [field] = await ask('completion', each.indexOf('titel') + 2)
  assert.equal(field.label, 'title')
  assert.match(field.detail, /blog · static · writing/)
  const posts = each.indexOf('posts') + 1
  assert.match((await ask('hover', posts)).contents.value, /PostSummary\[\]/)
  assert.equal((await ask('definition', posts)).uri, url(config))
  assert.equal(existsSync(sentinel), false)
  assert.equal(await call('shutdown'), null)
  send(child.stdin, { id: 'late', method: 'textDocument/formatting', params: { textDocument } })
  assert.equal((await next()).error.code, -32600)
  notify('exit')
  assert.equal((await done)[0], 0, stderr())
})

test('blog templates agree across the CLI, formatter and language server', { timeout: 60000 },
  t => editorCorpus(t, client(t)))

if (process.env.KIEM_TEST_SERVER) {
  test('the VSIX blocks project commands in an untrusted workspace', async () => {
    const { restrictedCommands } = await import('./fixtures/vsix-host.mjs')
    restrictedCommands(process.env.KIEM_TEST_SERVER)
  })
}
