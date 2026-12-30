import test from 'node:test'
import assert from 'node:assert/strict'
import { Miniflare } from 'miniflare'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { queries, paraphrases } from '../../../test/fixtures/docs-search.mjs'
import indexes from '../src/indexes.json' with { type: 'json' }
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

test('public docs over stateless Streamable HTTP', async t => {
  const manifest = { mainModule: "worker.js", modules: { "worker.js": { type: "esm", contents: readFileSync("dist/worker.js", "utf8") } } }
  const mf = new Miniflare({ workers: [{ config: { name: "docs", manifest,
    env: { DOCS_LIMIT: { type: 'rate-limit', namespace: '23090', simple: { limit: 2000, period: 60 } } }, compatibilityDate: "2026-12-01" } }], host: "127.0.0.1", port: 0 })
  t.after(() => mf.dispose())
  const url = new URL('/mcp', await mf.ready)
  assert.equal((await fetch(url)).status, 405)
  assert.equal((await fetch(url, { method: 'POST', headers: { Origin: 'https://other.invalid' } })).status, 403)
  const client = new Client({ name: 'docs-reader', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(url))
  try {
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map(x => x.name).sort(), ['create_playground', 'explain_error', 'get_docs', 'get_examples', 'read_playground', 'search_docs', 'validate_template'])
    assert.ok(tools.every(x => x.annotations.readOnlyHint))
    async function call(name, args, error = false) {
      const r = await client.callTool({ name, arguments: args })
      assert.equal(!!r.isError, error, r.content[0].text.slice(0, 180))
      return JSON.parse(r.content[0].text)
    }
    for (const [query, id, scope] of [...queries, ...paraphrases]) {
      const r = await call('search_docs', { query, version: 'main', limit: 1 })
      assert.equal(r.results[0]?.id ?? null, id, query)
      if (scope) assert.match(r.results[0].scope, scope)
    }
    const old = 'v0.0.1-alpha.4'
    const counter = await call('get_examples', { query: 'counter', version: old, limit: 1 })
    assert.equal(counter.results.length, 1)
    assert.match(counter.results[0].files['src/components/Counter.kiem'], /count\+\+/)
    assert.equal((await call('get_examples', { query: 'data-show', version: 'v0.0.1-alpha.2' }, true)).error, 'unsupported_version')
    assert.equal((await call('get_examples', { query: 'menu', version: old })).status, 'no_documented_match')
    for (const args of [{ limit: 4 }, { file: 'src/private.ts' }, { query: ' ' }, { query: 'x'.repeat(201) }])
      assert.ok((await client.callTool({ name: 'get_examples', arguments: { query: 'form', ...args } })).isError)
    const choices = await call('explain_error', { code: 'INVALID_SHOW', version: old }, true)
    assert.equal(choices.error, 'ambiguous_phase')
    assert.ok(choices.phases.includes('compile'))
    const explanation = await call('explain_error', { code: 'INVALID_SHOW', phase: 'compile', version: old })
    assert.equal(explanation.revision, choices.revision)
    assert.match(explanation.examples[0].before, /drops > limit/)
    assert.equal((await call('explain_error', { code: 'UNKNOWN_EXAMPLE' }, true)).error, 'unknown_code')
    assert.equal((await call('explain_error', { code: 'MISSING_STATE', version: 'future' }, true)).error, 'unsupported_version')
    for (const [query, id] of [
      ['data-show', 'state#visibility'], ['conditional visibility', 'state#visibility'],
      ['INVALID_SHOW', 'troubleshooting#property'], ['UNKNOWN_PROPERTY', 'diagnostics#scope'],
      ['submit JSON', 'forms#api'], ['JSON-LD', 'cli#check'],
    ]) {
      const { version, revision, results } = await call('search_docs', { query, version: old, limit: 1 })
      const [hit] = results
      assert.equal(hit.id, id)
      const { topic, section } = hit
      const answer = await call('get_docs', { topic, section, version, revision })
      assert.equal(answer.id, id)
      assert.equal(answer.revision, revision)
      assert.deepEqual(answer.related, hit.related)
      if (query === 'submit JSON') assert.match(hit.scope, /returns JSON.*not show how to send/)
      if (query === 'UNKNOWN_PROPERTY') assert.equal(answer.kind, 'intentional-failure')
      if (query === 'JSON-LD') assert.deepEqual(answer.notes.map(note => note.kind), ['limitation', 'proposal'])
    }
    const early = await call('search_docs', { query: 'data-show', version: '0.0.1-alpha.2' }, true)
    assert.equal(early.error, 'unsupported_version')
    assert.equal(early.results, undefined)
    assert.equal((await call('search_docs', { query: 'data-fabricated' })).status, 'no_documented_match')
    for (const { version, revision, pages } of indexes) {
      for (const page of pages) {
        const match = await call('search_docs', { query: page.id, version, revision, limit: 1 })
        assert.equal(match.results[0]?.topic, page.id, version + ' ' + page.id)
        const full = await call('get_docs', { topic: page.id, version, revision })
        for (const s of page.sections) {
          const r = await call('get_docs', { topic: s.id, version, revision })
          assert.equal(r.markdown, s.markdown)
          assert.ok(full.markdown.includes(r.markdown))
          assert.equal(r.revision, revision)
          assert.equal(r.version, version)
          assert.equal(r.source, page.source)
        }
      }
    }
    const latest = await call('search_docs', { query: '--seo' })
    assert.equal(latest.version, '0.0.1-alpha.12')
    assert.ok(latest.defaulted)
    assert.equal(latest.results[0]?.id, 'cli#seo')
    const motion = await call('search_docs', { query: 'kiem add motion' })
    assert.equal(motion.results[0]?.id, 'cli#motion')
    const beforeMotion = await call('search_docs', { query: 'kiem add motion', version: '0.0.1-alpha.6' })
    assert.equal(beforeMotion.status, 'no_documented_match')
    const previous = await call('search_docs', { query: '--seo', version: '0.0.1-alpha.5' })
    assert.equal(previous.version, '0.0.1-alpha.5')
    assert.equal(previous.status, 'no_documented_match')
    for (const [args, code] of [
      [{ version: 'latest' }, 'unsupported_version'], [{ revision: '0'.repeat(40) }, 'revision_mismatch'],
      [{ topic: 'absent' }, 'unknown_topic'], [{ section: 'absent' }, 'unknown_section'],
    ]) assert.equal((await call('get_docs', { topic: 'state', ...args }, true)).error, code)
    for (const args of [{ query: ' ' }, { query: 'a'.repeat(201) }, { query: 'cli', limit: 11 },
      { query: 'cli', url: 'https://other.invalid/' }])
      assert.ok((await client.callTool({ name: 'search_docs', arguments: args })).isError)
    const { version, revision, results } = await call('search_docs', { query: 'data-show' })
    const answer = await call('get_docs', { version, revision, topic: results[0].id })
    const example = answer.markdown.match(/^```kiem[^\n]*\n([\s\S]*?)\n```/m)[1]
    const cwd = mkdtempSync(join(tmpdir(), 'kiem-mcp-'))
    t.after(() => rmSync(cwd, { force: true, recursive: true }))
    mkdirSync(join(cwd, 'src/pages'), { recursive: true })
    writeFileSync(join(cwd, 'src/pages/index.kiem'), example)
    const cli = (...args) => execFileSync(process.execPath, [resolve('../../bin/kiem.mjs'), ...args], { cwd })
    cli('check', '--static', '--links')
    cli('build')
    assert.match(readFileSync(join(cwd, 'dist/client/index.html'), 'utf8'), /<p[^>]*hidden[^>]*>Bring one extra chair/)
  } finally { await client.close() }
})
