import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import releases from '../../../scripts/docs/releases.json' with { type: 'json' }

export async function smoke(url, revision) {
  assert.match(revision, /^[0-9a-f]{40}$/)
  const probe = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' })
  assert.equal(probe.status, 405)
  assert.equal(probe.headers.get('x-kiem-revision'), revision)
  const client = new Client({ name: 'kiem-deployment-check', version: '1' })
  try {
    await client.connect(new StreamableHTTPClientTransport(url))
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map(t => t.name).sort(), ['create_playground', 'explain_error', 'get_docs', 'get_examples', 'read_playground', 'search_docs', 'validate_template'])
    async function call(name, args) {
      const result = await client.callTool({ name, arguments: args })
      assert.ok(!result.isError)
      return JSON.parse(result.content[0].text)
    }
    // Fixed public fixture only. Never print the link or user-supplied source.
    const example = { template: '<p>{{ title }}</p>', data: '{ "title": "🌱" }', css: 'p { color: green }' }
    const checked = await call('validate_template', { template: example.template, data: example.data })
    assert.ok(checked.compiled && checked.rendered && checked.validated && !checked.wholeProject)
    assert.equal(checked.diagnostics.length, 0)
    assert.match(checked.compiler.revision, /^[0-9a-f]{40}$/)
    const link = await call('create_playground', example)
    const restored = await call('read_playground', { url: link.url })
    assert.ok(Object.entries(example).every(([key, value]) => restored[key] === value))
    assert.equal(restored.formatVersion, link.formatVersion)
    assert.equal(restored.diagnostics.length, 0)
    const latest = Object.keys(releases).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
    assert.deepEqual(checked.compiler, { version: latest, revision: releases[latest].revision })
    const state = await call('validate_template', {
      version: latest, revision: releases[latest].revision,
      template: '<div data-bind-data-state="initial"><output data-value="count"></output></div>',
      data: JSON.stringify({ initial: { count: 7 } }),
    })
    assert.ok(state.rendered && state.validated)
    assert.equal(state.diagnostics.length, 0)
    const translations = await call('search_docs', { query: 'i18n translations', limit: 1 })
    assert.equal(translations.results[0]?.id, 'routing#languages')
    assert.equal(translations.revision, releases[latest].revision)
    console.log('Verified', latest, 'state binding and translated routing lookup')
    for (const version of [undefined, 'main']) {
      const found = await call('search_docs', { query: 'data-show', version, limit: 1 })
      assert.equal(found.version, version ?? latest)
      const example = await call('get_examples', { query: 'native-form', version, revision: found.revision, limit: 1 })
      assert.equal(example.revision, found.revision)
      assert.equal(example.results[0].kind, 'runnable')
      assert.match(example.results[0].files['src/pages/signup.page.ts'], /function POST/)
      const explanation = await call('explain_error', { code: 'MISSING_STATE', phase: 'validate', version })
      assert.equal(explanation.revision, found.revision)
      assert.equal(explanation.status, 'explained')
      assert.ok(explanation.source.includes('/' + found.revision + '/src/template.ts#L'))
      assert.equal(found.revision, version ? revision : releases[latest].revision)
      assert.equal(found.results[0].id, 'state#visibility')
      const section = await call('get_docs', {
        topic: found.results[0].id, version: found.version, revision: found.revision,
      })
      assert.equal(section.revision, found.revision)
      assert.equal(section.id, 'state#visibility')
      assert.match(section.markdown, /data-show=/)
      console.log('Verified', section.version, section.revision, section.id)

      const motion = await call('search_docs', { query: 'kiem add motion', version, limit: 1 })
      assert.equal(motion.version, found.version)
      assert.equal(motion.revision, found.revision)
      assert.equal(motion.results[0]?.id, 'cli#motion')
      const guide = await call('get_docs', {
        topic: motion.results[0].id, version: motion.version, revision: motion.revision,
      })
      assert.equal(guide.id, 'cli#motion')
      assert.match(guide.markdown, /npm run kiem -- add motion/)
      console.log('Verified', guide.version, guide.revision, guide.id)
    }
  } finally { await client.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await smoke(new URL('https://mcp.kiem.build/mcp'), process.argv[2])
