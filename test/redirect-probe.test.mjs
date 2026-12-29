import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { handoffs, migrationChecks, probe } from '../scripts/redirect-probe.mjs'

const options = { target: 'vercel', origin: 'https://preview.example.org', revision: 'abcdef1' }

test('migration probe checks 68 moves and 36 direct destinations with bounded, anonymous requests', async () => {
  const checks = migrationChecks()
  const pending = new Map(checks.map(check => [check.method + check.path + check.query, check]))
  assert.equal(pending.size, 104)
  assert.equal(checks.filter(c => c.to).length, 68)
  let active = 0, peak = 0
  const report = await probe(options, async (url, init) => {
    const parsed = new URL(url)
    assert.equal(parsed.origin, options.origin)
    assert.equal(init.redirect, 'manual')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.headers, undefined)
    assert.ok(init.signal)
    const key = init.method + parsed.pathname + parsed.search
    const { to, query } = pending.get(key)
    pending.delete(key)
    active++
    peak = Math.max(peak, active)
    await Promise.resolve()
    active--
    return to ? new Response(null, { status: 301, headers: { Location: to + query } }) : new Response(null)
  })
  assert.equal(pending.size, 0)
  assert.equal(report.passed, 104)
  assert.equal(report.revision, options.revision)
  assert.ok(peak >= 1 && peak <= 4)
})

test('foreign destinations, HTML refreshes and query loss fail without following redirects or echoing values', async () => {
  const requests = []
  const report = await probe(options, async url => {
    requests.push(new URL(url).origin)
    if (url.includes('rss.xml')) return new Response('<meta http-equiv="refresh" content="0">')
    if (url.includes('web%20development')) throw Error('fetch failed?private=secret')
    if (url.includes('open%20source'))
      return new Response(null, { status: 301, headers: { Location: '/blog/tags/open-source' } })
    return Response.redirect('https://elsewhere.invalid/?private=secret', 301)
  })
  assert.equal(requests.length, 104)
  assert.ok(requests.every(host => host === options.origin))
  assert.equal(report.passed, 4)
  assert.ok(report.failures.some(f => f.stage === 'destination'))
  assert.ok(report.failures.some(f => f.stage === 'move' && f.query))
  assert.doesNotMatch(JSON.stringify(report), /secret|elsewhere|utm_source|one&|escaped=/)
})

test('unsupported platforms and non-origin URLs make no requests', async () => {
  let requests = 0
  const send = async () => { requests++ }
  for (const origin of ['file:///tmp/site', 'https://user:pass@example.org', 'https://example.org/a',
    'https://example.org?token=secret', 'https://example.org#hash', 'https://example.org/../'])
    await assert.rejects(probe({ ...options, origin }, send))
  for (const target of Object.keys(handoffs)) {
    const report = await probe({ ...options, target }, send)
    assert.equal(report.executor, 'unsupported')
    assert.ok(report.fix)
  }
  assert.equal(requests, 0)
})

test('unsupported host reports retain the tested revision in both formats', () => {
  const script = fileURLToPath(new URL('../scripts/redirect-probe.mjs', import.meta.url))
  const args = [script, '--target', 'files', '--origin', options.origin, '--revision', options.revision]
  const run = (...extra) => {
    const result = spawnSync(process.execPath, [...args, ...extra], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    return result.stdout
  }
  const report = JSON.parse(run('--json'))
  assert.equal(report.revision, options.revision)
  assert.equal(run().trim(), ['files', 'unsupported', options.revision, 'No HTTP checks', handoffs.files].join(' '))
})
