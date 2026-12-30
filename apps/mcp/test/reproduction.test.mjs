import assert from 'node:assert/strict'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { candidate, evidence, release, reports } from '../../../test/fixtures/playground-reports.mjs'
import { encodeShare } from '../../playground/browser/share.js'
import worker from '../src/worker.js'

// Exercise the real transport and Worker without opening a socket. Only the
// public examples printed in Build with AI enter this reproduction.
async function connect(t) {
  const endpoint = new URL('http://127.0.0.1/mcp')
  const env = { DOCS_LIMIT: { limit: async () => ({ success: true }) } }
  const client = new Client({ name: 'replay-public-report', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(endpoint, {
    fetch(input, init) {
      const request = new Request(input, init)
      assert.equal(request.url, endpoint.href)
      return worker.fetch(request, env)
    },
  }))
  t.after(() => client.close())
  return async (name, args, expectedError) => {
    const response = await client.callTool({ name, arguments: args })
    const answer = JSON.parse(response.content[0].text)
    assert.equal(!!response.isError, !!expectedError)
    assert.equal(answer.error, expectedError)
    return answer
  }
}

function inputs({ template, data, css, motion }) {
  return { template, data, css, ...(motion ? { motion } : {}) }
}

test('replay the Build with AI reports with pinned checks and independent links', async t => {
  const call = await connect(t)
  for (const report of reports) {
    const { original, proposed } = evidence(report.id)
    const source = await call('read_playground', { url: original })
    assert.deepEqual(inputs(source), report.inputs)
    assert.equal(source.selection, 'pinned')
    assert.deepEqual(source.compiler, release)
    assert.deepEqual(source.previewRuntime, release)

    const check = ({ template, data }, error) => call('validate_template', { template, data, ...source.compiler }, error)
    const before = await check(source, report.diagnostic ? 'invalid_snippet' : undefined)
    assert.deepEqual(before.compiler, source.compiler)
    const [diagnostic] = before.diagnostics
    if (report.diagnostic) {
      assert.equal(before.validated, false)
      for (const [field, value] of Object.entries(report.diagnostic)) assert.equal(diagnostic[field], value)
      if (diagnostic.edit) {
        const why = await call('explain_error', {
          code: diagnostic.code, phase: diagnostic.phase, ...source.compiler,
        })
        assert.equal(why.status, 'explained')
        assert.equal(why.revision, source.compiler.revision)
        assert.equal(why.edit, undefined)
        const { line, column, endColumn, edit } = diagnostic
        assert.equal(diagnostic.origin, 'source')
        assert.equal(source.template.split('\n')[line - 1].slice(column - 1, endColumn - 1), edit.before)
        assert.equal(edit.after, report.edit.after)
      }
    } else {
      // A fixture passes even when the Add one button decrements. Only the
      // independent interactive test can compare the observed and intended counts.
      assert.equal(before.validated, true)
      assert.equal(diagnostic, undefined)
      assert.match(before.notice, /browser behavior/)
    }

    const edited = candidate({ ...report, inputs: inputs(source) })
    const after = await check(edited)
    assert.deepEqual(after.compiler, before.compiler)
    assert.ok(after.compiled && after.rendered && after.validated && !after.wholeProject)
    assert.deepEqual(after.diagnostics, [])
    const link = await call('create_playground', edited)
    assert.notEqual(link.url, original)
    assert.equal(link.url, proposed)
    assert.deepEqual(link.compiler, source.compiler)
    assert.deepEqual(link.previewRuntime, source.previewRuntime)
    assert.deepEqual(inputs(await call('read_playground', { url: proposed })), edited)
    assert.deepEqual(await call('read_playground', { url: original }), source)
  }
})

test('a retained Playground compiler can be unavailable to the snippet checker', async t => {
  const call = await connect(t)
  const url = encodeShare(reports[0].inputs, { compiler: '0.0.1-alpha.9', previewRuntime: release.version })
  const { template, data, compiler } = await call('read_playground', { url })
  const unavailable = await call('validate_template', { template, data, ...compiler }, 'unsupported_version')
  assert.notDeepEqual(unavailable.compiler, compiler)
  assert.equal(unavailable.compiled, false)
  const stale = await call('validate_template', { template, data, version: release.version,
    revision: compiler.revision }, 'revision_mismatch')
  assert.equal(stale.compiled, false)
})
