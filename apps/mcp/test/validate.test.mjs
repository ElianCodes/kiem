import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Miniflare } from 'miniflare'
import * as compiler from 'kiem-snippet/template'
import * as previewCompiler from '../../../lib/template.js'
import { compileSnippet, readFixture, renderSnippet } from '../../playground/browser/snippet.js'
import { checkSize, renderBudget } from '../src/snippet-budget.js'
import { compilerBuild, validateTemplate } from '../src/validate.js'

const counter = `<section data-state='{"count":0}'><button data-on-click="count++">Add one</button>
<output data-value="count"></output></section>`
const typo = '<ul>\r\n🌱 <li data-each="item of items">{{ item.titel }}</li></ul>'
const one = { items: [{ title: 'private-marker' }] }
const code = r => r.diagnostics[0]?.code
const unseen = text => assert.doesNotMatch(text, /private-marker|outbound\.invalid|"html"|"ast"/)

function previewDiagnostic(template, data) {
  try {
    const ast = compileSnippet(previewCompiler, template)
    renderSnippet(previewCompiler, ast, readFixture(JSON.stringify(data)))
  } catch (error) {
    if (!error.diagnostic) throw error
    return { origin: 'source', ...error.diagnostic }
  }
}

test('the pinned release and Playground compiler boundary agree on shared examples', async () => {
  const pkg = JSON.parse(readFileSync('node_modules/kiem-snippet/package.json', 'utf8'))
  assert.equal(compilerBuild.version, pkg.version)
  assert.equal(pkg.name, '@kiemlabs/kiem')
  for (const [template, data, expected] of [
    [counter, {}, undefined],
    ['<div data-bind-data-state="initial"><output data-value="count"></output></div>', { initial: { count: 7 } }, undefined],
    [`<section data-state='{"count":0}'><p data-show="count == 1">One</p></section>`, {}, 'INVALID_SHOW'],
    [typo, { items: [] }, undefined], [typo, one, 'UNKNOWN_PROPERTY'],
    [typo.replace('titel', 'title'), one, undefined],
  ]) {
    const reference = previewDiagnostic(template, data)
    const answer = await validateTemplate({ template, data })
    assert.deepEqual(answer.compiler, compilerBuild)
    assert.equal(code(answer), expected)
    assert.equal(answer.validated, !expected)
    assert.equal(answer.wholeProject, false)
    unseen(JSON.stringify(answer))
    const [diagnostic] = answer.diagnostics
    for (const field of ['code', 'phase', 'severity', 'origin', 'line', 'column', 'endColumn', 'edit'])
      assert.deepEqual(diagnostic?.[field], reference?.[field], field)
    if (expected === 'UNKNOWN_PROPERTY') {
      assert.deepEqual(diagnostic.edit, { before: 'item.titel', after: 'item.title' })
      assert.equal(typo.split('\n')[1].slice(diagnostic.column - 1, diagnostic.endColumn - 1), 'item.titel')
      assert.match(diagnostic.hint, /kiem check/)
    }
  }
})

test('compiling a snippet, rendering it and verifying a project are distinct operations', async () => {
  const source = '<p>{{ title }}</p>'
  const plan = await validateTemplate({ template: source })
  assert.equal(plan.scope, 'compile-only')
  assert.ok(plan.compiled && !plan.rendered && !plan.validated && !plan.wholeProject)
  assert.equal(code(await validateTemplate({ template: source, data: {} })), 'UNKNOWN_PROPERTY')
  const json = '<script type="application/ld+json">{"name": {{ title }}}</script>'
  const result = await validateTemplate({ template: json, data: { title: 'private-marker' } })
  assert.ok(result.validated)
  assert.match(result.notice, /HTML semantics.*script contents.*structured data.*browser behavior.*multiple files/)
  const rendered = renderSnippet(compiler, compileSnippet(compiler, json), { title: 'private-marker' })
  assert.throws(() => JSON.parse(rendered.slice(rendered.indexOf('>') + 1, rendered.lastIndexOf('<'))))
  const component = await validateTemplate({ template: '<Card data-if="hidden" />', data: {} })
  assert.equal(code(component), 'UNKNOWN_COMPONENT')
  assert.match(component.hint, /kiem check locally/)
  const duplicate = await validateTemplate({ template: '<p id="one">A</p><p id="one">B</p>', data: {} })
  assert.ok(duplicate.rendered && !duplicate.validated)
  assert.equal(duplicate.diagnostics[0].origin, 'generated')
  assert.equal(duplicate.diagnostics[0].edit, undefined)
  const malformed = await validateTemplate({ template: source, data: '{"title":"private-marker",}' })
  assert.equal(code(malformed), 'INVALID_JSON')
  assert.equal(malformed.diagnostics[0].file, 'data.json')
  unseen(JSON.stringify(malformed))
  assert.equal(code(await validateTemplate({ template: source, data: '[]' })), 'INVALID_DATA')
})

test('work and expansion are checked before rendering, including JSON, escapes and nested loops', async () => {
  const many = { rows: Array(100).fill(1), value: { marker: '%'.repeat(150) }, label: '"'.repeat(120) }
  for (const inner of [
    '<b data-each="other of rows">{{ other }}</b>',
    '<p data-bind-data-state="value"></p>',
    `<p data-state='{"label":"${'%'.repeat(100)}{{row}}"}'></p>`,
    '<p data-bind-title="label"></p>', '<p data-text="label"></p>',
    '<script type="application/json" data-json="value"></script>',
    '<span>' + '🌱'.repeat(150) + '</span>',
    '<code data-syntax="js">x</code>',
  ]) {
    const ast = compileSnippet(compiler, '<div data-each="row of rows">' + inner + '</div>')
    let calls = 0
    const fake = { render() { calls++; return '' }, validate() { calls++; return '' } }
    assert.throws(() => renderSnippet(fake, ast, many, { budget: renderBudget, checkSize }),
      e => ['SNIPPET_LIMIT', 'LOCAL_ONLY'].includes(e.diagnostic.code))
    assert.equal(calls, 0)
  }
  assert.throws(() => checkSize('🌱'.repeat(12289)), e => e.diagnostic.code === 'SNIPPET_LIMIT')
  const template = '<p>OK</p>'
  for (const times of [[0, 251], [0, 1, 251]]) {
    const result = await validateTemplate({ template, data: {} }, () => times.shift())
    assert.equal(code(result), 'SNIPPET_TIMEOUT')
    assert.ok(!result.validated)
  }
  for (const data of [{ rows: Array(257).fill(1) }, { a: Array.from({ length: 64 }, () => Array(20).fill(1)) },
    '{"a":' + '['.repeat(2000) + ']'.repeat(2000) + '}'])
    assert.equal(code(await validateTemplate({ template, data })), 'SNIPPET_LIMIT')
  assert.equal(code(await validateTemplate({ template: '<a>'.repeat(257) })), 'SNIPPET_LIMIT')
  assert.equal(code(await validateTemplate({ template: '<div>'.repeat(26) + '{{x}}' + '</div>'.repeat(26), data: { x: 1 } })), 'SNIPPET_LIMIT')
})

test('bundled SDK accepts one public fixture, bounds both directions and never follows supplied code or URLs', async t => {
  let requests = 0
  const manifest = { mainModule: 'worker.js', modules: {
    'worker.js': { type: 'esm', contents: readFileSync('dist/ready/worker.js', 'utf8') },
  } }
  const mf = new Miniflare({ workers: [{
    config: { name: 'snippets', manifest, compatibilityDate: '2026-12-01',
      env: { DOCS_LIMIT: { type: 'rate-limit', namespace: '23090', simple: { limit: 120, period: 60 } } } },
    dev: { outboundService: { type: 'fetcher', handler() { requests++; return new Response(null, { status: 403 }) } } },
  }], host: '127.0.0.1', port: 0 })
  t.after(() => mf.dispose())
  const endpoint = new URL('/mcp', await mf.ready)
  const client = new Client({ name: 'snippet-test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(endpoint))
  t.after(() => client.close())
  const name = 'validate_template'
  const tool = (await client.listTools()).tools.find(t => t.name === name)
  assert.match(tool.description, /explicitly.*public.*remote.*private/)
  assert.equal(tool.annotations.openWorldHint, false)
  assert.equal(tool.annotations.readOnlyHint, true)
  assert.equal(tool.inputSchema.additionalProperties, false)
  const call = async args => {
    const result = await client.callTool({ name, arguments: args })
    const text = result.content[0].text
    unseen(text)
    assert.ok(Buffer.byteLength(text) <= 4096)
    const parsed = JSON.parse(text)
    assert.deepEqual(parsed.compiler, compilerBuild)
    assert.equal(!!result.isError, !!parsed.error)
    return parsed
  }
  assert.ok((await call({ template: counter, data: {}, version: 'v' + compilerBuild.version, revision: compilerBuild.revision })).validated)
  assert.equal((await call({ template: counter, version: 'main' })).error, 'unsupported_version')
  assert.equal((await call({ template: counter, revision: '0'.repeat(40) })).error, 'revision_mismatch')
  assert.equal(code(await call({ template: typo, data: one })), 'UNKNOWN_PROPERTY')
  assert.equal(code(await call({ template: '<i data-bind-id="id"></i><b data-bind-id="id"></b>',
    data: { id: 'private-marker' } })), 'DUPLICATE_ID')
  assert.equal(code(await call({ template: counter, data: '{' })), 'INVALID_JSON')
  assert.ok((await call({ template: '🌱'.repeat(2048) })).compiled)
  assert.equal(code(await call({ template: '🌱'.repeat(2048) + 'x' })), 'SNIPPET_LIMIT')
  assert.equal(code(await call({ template: '<p>{{' + 'a'.repeat(6000) + '}}</p>', data: {} })), 'UNKNOWN_PROPERTY')
  const nested = { rows: JSON.parse('['.repeat(100) + ']'.repeat(100)) }
  assert.equal(code(await call({ template: counter, data: nested })), 'SNIPPET_LIMIT')
  const template = `<script type="module">import 'https://outbound.invalid/'; throw Error('private-marker')</script>
<img src="https://outbound.invalid/" onload="fetch('https://outbound.invalid/')">`
  assert.ok((await call({ template, data: {} })).validated)
  const extra = await client.callTool({ name, arguments: { template, loader: "throw Error('private-marker')" } })
  assert.ok(extra.isError)
  unseen(JSON.stringify(extra))
  const send = body => fetch(endpoint, { method: 'POST', body: JSON.stringify(body),
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' } })
  const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { template } } }
  assert.equal((await send([message, message])).status, 400)
  assert.equal((await send([[message]])).status, 400)
  assert.equal((await send({ ...message, id: 'a'.repeat(129) })).status, 400)
  assert.equal((await send({ ...message, extra: 'x'.repeat(16384) })).status, 413)
  assert.equal(requests, 0)
})
