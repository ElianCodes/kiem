import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readConfig } from '../lib/scaffold.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const action = '/api/contact/'
const post = path => `<form method="post" action="${path}"></form>`

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-host-actions-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pages = join(root, 'src/pages')
  mkdirSync(join(pages, 'api'), { recursive: true })
  const config = body => writeFileSync(join(root, 'kiem.config.json'), JSON.stringify(body))
  const page = (source, name = 'index.kiem') => writeFileSync(join(pages, name), source)
  function run(status, ...args) {
    const command = [bin, ...args]
    if (globalThis.Deno) command.unshift('run', '-A')
    const result = spawnSync(process.execPath, command, { cwd: root, encoding: 'utf8', timeout: 20000 })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stderr + result.stdout)
    return result.stdout
  }
  const check = (status, ...args) => JSON.parse(run(status, 'check', '--links', '--json', ...args))
  return { root, config, page, run, check }
}

test('a host declaration distinguishes an unverified POST from a checked link without adding a server', t => {
  const { root, config, page, run, check } = project(t)
  page(`<form method="POST"
    action="${action}?key=private-token"><button>Send</button></form>
    ${post('https://elsewhere.test/submit/')}
    <a href="/">Home</a>`)
  const missing = check(1, '--static')
  const [d] = missing.diagnostics
  assert.deepEqual([d.code, d.origin, d.file, d.line], ['BROKEN_LINK', 'generated', 'src/pages/index.kiem', 2])
  assert.match(d.hint, /hostActions/)
  assert.doesNotMatch(JSON.stringify(missing), /private-token|elsewhere/)
  config({ hostActions: [action] })
  const [report] = check(0, '--static').routes
  assert.deepEqual(report.links, [
    { line: 2, method: 'POST', target: action, kind: 'host' },
    { line: 4, target: '/', kind: 'page' },
  ])
  for (const command of ['check', 'why', 'inspect']) {
    const text = run(0, command, '/', '--links')
    assert.match(text, /POST \/api\/contact\/ · host-managed \(unverified\)/)
    assert.doesNotMatch(text, /private-token|elsewhere/)
    if (command === 'check') assert.match(text, /src\/pages\/index.kiem, HTML line 2/)
  }
  run(0, 'build')
  assert.match(readFileSync(join(root, 'dist/client/index.html'), 'utf8'), /action="\/api\/contact\//)
  for (const file of ['server.mjs', 'worker.mjs', 'server']) assert.equal(existsSync(join(root, 'dist', file)), false)
})

test('only exact POST paths match, independently of reference order, spelling and other broken assets', t => {
  const { config, page, check } = project(t)
  config({ site: 'https://example.test', hostActions: [action] })
  page([
    post('https://example.test' + action), `<a href="${action}">Link</a>`, post('/api/contact'),
    post('/api/contact/nested/'), post('/api/contcat/'), post('/api/%63ontact/'), post('/api/Contact/'),
    '<img src="/missing.svg" alt="">',
  ].join('\n'))
  page(`<form method="get" action="${action}"></form>` + post('../api/contact/'), 'other.kiem')
  const { routes, diagnostics } = check(1)
  assert.deepEqual(routes.find(r => r.path === '/').links.filter(link => link.kind === 'host'),
    [{ line: 1, method: 'POST', target: action, kind: 'host' }])
  assert.deepEqual(routes.find(r => r.path === '/other').links.map(link => link.kind), ['broken', 'host'])
  assert.deepEqual(diagnostics.filter(d => d.route === '/').map(d => d.line), [2, 3, 4, 5, 6, 7, 8])
  assert.ok(diagnostics.every(d => d.code === 'BROKEN_LINK'))
})

test('Kiem POST handlers take precedence and ordinary GET destinations cannot accept POST', t => {
  const { config, page, check } = project(t)
  config({ node: true, hostActions: ['/join/', '/api/7/'] })
  page(post('/join/') + post('/api/7/') + post('/api/read/') + post('/'))
  page('Join', 'join.kiem')
  page('export function POST() { throw new Error("never called") }', 'join.page.ts')
  page('export const GET = () => new Response()', 'api/read.ts')
  page('export const POST = () => new Response()', 'api/[id].ts')
  const result = check(1, '/')
  assert.deepEqual(result.routes[0].links.map(l => [l.target, l.method, l.kind]), [
    ['/join/', 'POST', 'request'], ['/api/7/', 'POST', 'request'],
    ['/api/read/', 'POST', 'broken'], ['/', 'POST', 'broken'],
  ])
  assert.equal(result.diagnostics.length, 2)
})

test('hostActions accepts literal paths only and keeps malformed configuration out of diagnostics', t => {
  const { root, config } = project(t)
  for (const hostActions of [false, null, action, [null], ['//example.test/'], ['https://example.test/'],
    ['/foo//bar'], ['/foo/../bar'], ['/api/*'], ['/api/[slug]'], ['/api/:id'], ['/api/%2F'], ['api/contact'],
    ['/api/#private'], ['/api/?key=private'], ['/api/\\bad'], ['/api/ post']]) {
    config({ hostActions })
    assert.throws(() => readConfig(root), ({ diagnostic: d }) =>
      d.code === 'INVALID_HOST_ACTIONS' && d.file === 'kiem.config.json' && !JSON.stringify(d).includes('private'))
  }
  const hostActions = ['/', '/api/contact', '/api/contact/', '/.netlify/functions/contact-v1.2']
  config({ hostActions })
  assert.deepEqual(readConfig(root).hostActions, hostActions)
})
