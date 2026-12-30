import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { Miniflare } from 'miniflare'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { decodeShare, encodeShare } from '../../playground/browser/share.js'
import { examples } from '../../playground/browser/examples.js'
import { currentBuild, defaults as active, previousBuild } from '../../playground/browser/builds.js'

const origin = 'https://play.kiem.build/'
const legacy = project => '#code=1.' + Buffer.from(JSON.stringify(project)).toString('base64url')
const compressed = text => '#code=2.' + deflateSync(text).toString('base64url')

test('the bundled MCP tools exchange browser fragments as untrusted text with no outbound requests', async t => {
  let requests = 0
  const manifest = { mainModule: 'worker.js', modules: {
    'worker.js': { type: 'esm', contents: readFileSync('dist/worker.js', 'utf8') },
  } }
  const mf = new Miniflare({ workers: [{
    config: { name: 'playground', manifest, compatibilityDate: '2026-12-01',
      env: { DOCS_LIMIT: { type: 'rate-limit', namespace: '23090', simple: { limit: 120, period: 60 } } } },
    dev: { outboundService: { type: 'fetcher', handler() { requests++; return new Response(null, { status: 403 }) } } },
  }], host: '127.0.0.1', port: 0 })
  t.after(() => mf.dispose())
  const endpoint = new URL('/mcp', await mf.ready)
  const client = new Client({ name: 'playground-reader', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(endpoint))
  t.after(() => client.close())
  const { tools } = await client.listTools()
  for (const name of ['create_playground', 'read_playground']) {
    const tool = tools.find(t => t.name === name)
    assert.match(tool.description, /explicitly.*remote/)
    assert.equal(tool.annotations.openWorldHint, false)
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.equal(tool.inputSchema.additionalProperties, false)
  }
  async function call(name, args, expectedError) {
    const result = await client.callTool({ name, arguments: args })
    const payload = JSON.parse(result.content[0].text)
    assert.equal(!!result.isError, !!expectedError)
    if (expectedError) {
      assert.equal(payload.error, expectedError)
      assert.ok(payload.hint)
      assert.ok(!result.content[0].text.includes('not-for-diagnostics'))
    }
    return payload
  }
  const create = (project, error) => call('create_playground', project, error)
  const read = (url, error) => call('read_playground', { url }, error)
  async function roundtrip(project, code) {
    const link = await create(project)
    assert.equal(link.url, origin + encodeShare(project))
    assert.deepEqual(decodeShare(new URL(link.url).hash), project)
    const result = await read(link.url)
    for (const item of [link, result]) {
      assert.equal(item.target, origin)
      assert.equal(item.selection, 'pinned')
      assert.equal(item.formatVersion, Number(new URL(link.url).hash[6]))
      assert.deepEqual(item.compiler, currentBuild)
      assert.deepEqual(item.previewRuntime, currentBuild)
      assert.equal(item.untrusted, true)
      assert.equal(item.sourceBytes, Buffer.byteLength(project.template + project.data + project.css))
      assert.deepEqual(item.diagnostics.map(d => d.code), code ? [code] : [])
      assert.ok(!JSON.stringify(item.diagnostics).includes('not-for-diagnostics'))
    }
    for (const [key, value] of Object.entries(project)) assert.equal(result[key], value)
    return link
  }
  const { template, data, css } = examples[0]
  assert.equal((await roundtrip({ template, data, css })).formatVersion, 2)
  const broken = {
    template: '<h1>{{ posts.title }}</h1>\r\n<!-- 🌱 -->\n<script>fetch("https://example.invalid/")</script>',
    data: ' \n {"bad": "not-for-diagnostics", "é": "🌱", } \n',
    css: '\n/* café & 森 */ @import "https://example.invalid/";\n', motion: true,
  }
  const link = await roundtrip(broken, 'INVALID_JSON')
  const browser = await read(encodeShare(broken))
  const previous = await read(legacy(broken))
  assert.deepEqual(previous, { ...browser, formatVersion: 1, selection: 'legacy', compiler: null, previewRuntime: null })
  const oldCompressed = await read(compressed(JSON.stringify(broken)))
  assert.deepEqual(oldCompressed, { ...previous, formatVersion: 2 })
  const mixed = await read(encodeShare(broken, { ...active, compiler: previousBuild.version }))
  assert.deepEqual(mixed.compiler, previousBuild)
  assert.deepEqual(mixed.previewRuntime, currentBuild)
  const absent = await read(encodeShare(broken, { ...active, previewRuntime: '0.0.1-alpha.1' }))
  assert.equal(absent.selection, 'unavailable')
  assert.deepEqual(absent.previewRuntime, { version: '0.0.1-alpha.1', revision: null })
  assert.equal(absent.data, broken.data)
  assert.equal(browser.data, broken.data)
  assert.equal(browser.template, broken.template)
  assert.equal(browser.motion, true)
  assert.equal(browser.css, broken.css)
  await roundtrip({ template: '', data: '[1, 2]', css: '' }, 'INVALID_DATA')
  const defaults = await read((await create({ template: '<hr>' })).url)
  assert.equal(defaults.formatVersion, 2)
  assert.equal(defaults.data, '{}')
  assert.equal(defaults.css, '')
  const object = await read((await create({ template, data: { title: 'Water 🌱' } })).url)
  assert.equal(object.data, '{"title":"Water 🌱"}')
  for (const [url, error] of [
    ['http://play.kiem.build/#code=1.e30', 'invalid_origin'],
    ['https://play.kiem.build.invalid/#code=1.e30', 'invalid_origin'],
    ['https://play.kiem.build@example.invalid/#code=1.e30', 'invalid_origin'],
    [origin + '?private=not-for-diagnostics#code=1.e30', 'invalid_origin'],
    [origin + '#code=999.a', 'unsupported_format'],
    [origin + '#code=1.e30', 'invalid_fragment'],
    [origin + '#code=2.e30', 'invalid_fragment'],
    [compressed('not-for-diagnostics'), 'invalid_fragment'],
    [compressed(' '.repeat(240257)), 'project_too_large'],
    [legacy({ ...broken, ...active, compiler: 'https://other.invalid/script.js' }), 'invalid_fragment'],
    [link.url.slice(0, -6), 'invalid_fragment'],
    ['#code=1.' + 'x'.repeat(325000), 'fragment_too_large'],
  ]) await read(url, error)
  const multi = await client.callTool({ name: 'create_playground',
    arguments: { files: [{ path: 'index.kiem', content: 'not-for-diagnostics' }] } })
  assert.ok(multi.isError)
  assert.match(multi.content[0].text, /Multi-file projects/)
  assert.ok(!JSON.stringify(multi.content).includes('not-for-diagnostics'))

  // Exercise the HTTP envelope, the browser codec and the decoded size separately.
  const boundary = { template: '🌱'.repeat(9999), data: '{}', css: 'é' }
  const large = await roundtrip(boundary)
  assert.equal(large.sourceBytes, 40000)
  const over = { ...boundary, css: 'é!' }
  await create(over, 'project_too_large')
  await read(legacy(over), 'project_too_large')
  await read(compressed(JSON.stringify(over)), 'project_too_large')
  const controls = { template: '\0'.repeat(39998), data: '{}', css: '' }
  const escaped = await roundtrip(controls)
  const oldURL = origin + legacy(controls)
  assert.equal(escaped.formatVersion, 2)
  assert.ok(oldURL.length > 320000 && escaped.url.length < oldURL.length)
  const restored = await read(oldURL)
  assert.equal(restored.formatVersion, 1)
  assert.equal(restored.template, controls.template)
  assert.equal(restored.sourceBytes, 40000)

  const send = body => fetch(endpoint, { method: 'POST', body,
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' } })
  const rpc = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  // Keep the large request boundary even when the new encoder compresses this example.
  const valid = rpc('read_playground', { url: oldURL })
  for (const body of [rpc('search_docs', { query: oldURL }), [valid], rpc('search_docs', { nested: valid }),
    rpc('read_playground', { url: 'x'.repeat(345000) })]) {
    const response = await send(JSON.stringify(body))
    assert.equal(response.status, 413)
    assert.equal(await response.text(), '')
  }
  const single = rpc('read_playground', { url: link.url })
  for (const batch of [[single], [[single]], [rpc('search_docs', { query: 'case' }), single]]) {
    const reply = await send(JSON.stringify(batch))
    assert.equal(reply.status, 400)
    assert.ok(!(await reply.text()).includes('not-for-diagnostics'))
  }
  const response = await send(JSON.stringify(valid))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  await response.arrayBuffer()
  assert.equal(requests, 0)
})
