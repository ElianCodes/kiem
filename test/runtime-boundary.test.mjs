import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { compileDocument } from '../lib/compiler.js'
import { requestHandler } from '../lib/route.js'

// Follow the emitted modules. Type-only references in route.ts reach build
// tooling, but those declarations must never pull it into a request handler.
function dependencies(entry) {
  const visited = new Set()
  const external = new Set()
  function visit(file) {
    if (visited.has(file.href)) return
    visited.add(file.href)
    const source = readFileSync(file, 'utf8')
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (fileName.startsWith('.')) visit(new URL(fileName, file))
      else external.add(fileName)
    }
    function inspect(node) {
      if (ts.isIdentifier(node))
        assert.ok(!['process', 'Buffer', 'Bun', 'Deno', 'require', '__dirname', '__filename'].includes(node.text),
          node.text + ' in ' + file.pathname)
      ts.forEachChild(node, inspect)
    }
    inspect(ts.createSourceFile(file.pathname, source, ts.ScriptTarget.Latest))
  }
  visit(new URL('../lib/' + entry + '.js', import.meta.url))
  return [...external].sort()
}

test('the compiler and shared handler keep platform imports behind their hosts', () => {
  for (const entry of ['compiler', 'route', 'template']) assert.deepEqual(dependencies(entry), ['parse5'])
  for (const entry of ['client', 'highlight']) assert.deepEqual(dependencies(entry), [])
})

test('in-memory page compilation and Fetch handlers need only supplied code and data', async () => {
  const template = compileDocument({
    version: 1, file: 'memory:hello.kiem', kind: 'page', source: '<h1>{{ greeting }} {{ name }}</h1>',
  })
  const page = { pattern: '/hello/[name]', template, components: {}, clientSources: [] }
  const api = { pattern: '/echo', methods: ['POST'], loader: 'memory:echo.ts' }
  const handle = requestHandler([
    [page, { load({ env, params, headers }) {
      headers.set('x-name', params.name)
      return { greeting: env.greeting, name: params.name }
    } }],
    [api, { async POST({ request }) { return Response.json({ body: await request.text() }) } }],
  ], ['/static'])
  const response = await handle(new Request('https://kiem.test/hello/Elian'), { greeting: 'Hello & welcome' })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-name'), 'Elian')
  assert.match(await response.text(), /<h1>Hello &amp; welcome Elian<\/h1>/)
  const echoed = await handle(new Request('https://kiem.test/echo', { method: 'POST', body: '🌱' }))
  assert.deepEqual(await echoed.json(), { body: '🌱' })
  assert.equal(await handle(new Request('https://kiem.test/static')), undefined)
})
