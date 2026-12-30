import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { connect } from '../scripts/mcp-client.mjs'
import { project, runCli } from '../lib/mcp-project.js'
import { command } from '../lib/mcp-tools.js'

const checkout = fileURLToPath(new URL('../', import.meta.url))
const bin = join(checkout, 'bin/kiem.mjs')
const version = JSON.parse(readFileSync(join(checkout, 'package.json'))).version
const page = 'src/pages/index.kiem'
const loader = 'src/pages/index.page.ts'
// The server uses Node child processes. Validate the argument boundary on all runtimes.
const nodeTest = process.versions.bun || process.versions.deno ? test.skip : test

function fixture(t, name = 'kiem') {
  const root = mkdtempSync(join(tmpdir(), 'kiem mcp '))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, value) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), value)
  }
  const link = join(root, 'node_modules', name)
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(checkout, link, 'junction')
  write(page, '<h1>Test</h1>')
  return { root, write, link }
}

test('the project command allowlist never accepts source paths, write flags or arbitrary scripts', () => {
  for (const route of ['src/page.kiem', '/../file', '/%2e%2e/file', '//host', '/a%2fb', '/a%5cb', '/a\n', '--help'])
    assert.equal(command('inspect_route', { route }), undefined)
  for (const input of [{ maxJs: '10' }, { maxJs: -1 }, { denyWarnings: true }, { root: '.' }, { static: 1 }])
    assert.equal(command('check_project', input), undefined)
  assert.equal(command('lint_project', { fix: true }), undefined)
  assert.equal(command('inspect_route', {}), undefined)
  assert.equal(command('constructor', {}), undefined)
  assert.deepEqual(command('check_project', { route: '/tags/%C3%A9', seo: true, denyWarnings: true, maxJs: 0 }),
    ['check', '/tags/%C3%A9', '--seo', '--deny-warnings', '--max-js', '0'])
})

nodeTest('discovery and identity do not execute project code, malformed frames recover, and trust is local', async t => {
  const { root, write, link } = fixture(t, '@kiemlabs/kiem')
  write(loader, 'throw Error("do not run")')
  const c = await connect(bin, root, false)
  try {
    c.send('[')
    assert.equal((await c.read()).error.code, -32700)
    c.send(' '.repeat(18000))
    assert.equal((await c.read()).error.code, -32600)
    const { tools } = (await c.request('tools/list')).result
    assert.equal(tools.length, 7)
    for (const tool of tools) assert.equal(tool.inputSchema.additionalProperties, false)
    const { trusted, installation } = await c.call('project_info')
    assert.equal(trusted, false)
    assert.deepEqual(installation, { name: '@kiemlabs/kiem', version, source: 'linked' })
    for (const { name } of tools.slice(1)) {
      const args = ['inspect_route', 'explain_javascript'].includes(name) ? { route: '/' } : {}
      const { result } = await c.request('tools/call', { name, arguments: args })
      assert.ok(result.isError)
      assert.match(result.content[0].text, /--trust-workspace/)
    }
    const { error } = await c.request('tools/call', { name: 'check_project', arguments: { trusted: true } })
    assert.equal(error.code, -32602)
  } finally { await c.close() }
  rmSync(link)
  const start = () => spawnSync(process.execPath, [bin, 'mcp', '--root', root], { encoding: 'utf8', timeout: 15000 })
  const missing = start()
  assert.equal(missing.status, 1)
  assert.equal(missing.stdout, '')
  assert.match(missing.stderr, /Missing local Kiem/)
  write('node_modules/kiem/package.json', '{"name":"another-package"}')
  assert.match(start().stderr, /Incompatible local Kiem/)
})

nodeTest('local diagnostics preserve valid failures, edit locations, generated links and project script boundaries', async t => {
  const { root, write } = fixture(t)
  write('package.json', JSON.stringify({ type: 'module', scripts: {
    check: 'node prepare.mjs && kiem check --static --links && tsc --noEmit',
  } }))
  write('prepare.mjs', 'import {copyFileSync} from "node:fs"; copyFileSync("records.json","prepared.json")')
  write('records.json', '[{"title":"Seed"}]')
  write(page, '<article data-each="post of posts">\n  <h2>{{ posts.title }}</h2>\n</article>')
  write(loader, `import { readFileSync, writeFileSync } from 'node:fs'
    export function load() {
      console.log('hidden')
      writeFileSync('ran','yes')
      return { posts: JSON.parse(readFileSync('prepared.json', 'utf8')) }
    }`)
  const c = await connect(bin, root, true)
  t.after(c.close)
  async function compare(name, args) {
    const { execution, ...report } = await c.call(name, args)
    assert.match(execution.projectCheck, /was not run/)
    const cli = spawnSync(process.execPath, [bin, ...execution.argv], { cwd: root, encoding: 'utf8', timeout: 20000 })
    assert.equal(cli.status, execution.exit, cli.stderr)
    assert.deepEqual(report, JSON.parse(cli.stdout))
    return report
  }
  assert.ok((await compare('diagnose_project')).ok)
  assert.ok(!existsSync(join(root, 'ran')))
  const check = () => c.call('check_project', { static: true, links: true })
  assert.equal((await check()).ok, false)
  assert.ok(!existsSync(join(root, 'prepared.json')))
  write('prepared.json', '[]')
  assert.ok((await check()).ok, 'stale zero rows mask the broken binding')
  assert.equal(spawnSync(process.execPath, ['prepare.mjs'], { cwd: root }).status, 0)
  const { diagnostics: [d], ok } = await compare('check_project', { static: true, links: true })
  assert.equal(ok, false)
  assert.equal(d.code, 'UNKNOWN_PROPERTY')
  assert.deepEqual([d.line, d.column, d.endColumn], [2, 10, 21])
  assert.equal(d.related[0].file, loader)
  assert.equal(d.origin, 'source')
  assert.ok(existsSync(join(root, 'ran')))
  const apply = () => {
    const lines = readFileSync(join(root, page), 'utf8').split('\n')
    const line = lines[d.line - 1]
    if (line.slice(d.column - 1, d.endColumn - 1) !== d.edit.before) return false
    lines[d.line - 1] = line.replace(d.edit.before, d.edit.after)
    write(page, lines.join('\n'))
    return true
  }
  assert.ok(apply())
  assert.ok(!apply())
  assert.deepEqual((await check()).diagnostics, [])
  write('prepared.json', '[]')
  assert.ok((await check()).ok)
  assert.equal(readFileSync(join(root, 'prepared.json'), 'utf8'), '[]')
  write(page, `<form data-state='{"n":1}'><button data-on-click="n++">Add</button></form>`)
  const lint = await compare('lint_project', { denyWarnings: true })
  assert.equal(lint.diagnostics[0].severity, 'warning')
  assert.equal(lint.ok, false)
  write(page, '<a href="/nowhere/">Missing</a>')
  assert.equal((await check()).diagnostics[0].origin, 'generated')
})

nodeTest('trace a shared layout, inert JSON, one interactive route and server and host evidence', async t => {
  const { root, write } = fixture(t)
  write('src/layouts/Journal.kiem', '<!doctype html><html lang="en"><head><title>Journal</title></head><body><main><slot /></main></body></html>')
  write('src/components/Counter.kiem', `<div data-state='{"n":0}'><button type="button" data-on-click="n++">Add</button><output data-value="n">0</output></div>`)
  write(page, '<Journal><h1>Notes</h1><a href="/blog/">Seed</a></Journal>')
  const article = '<Journal><h1>Seed</h1><script type="application/json">{}</script></Journal>'
  const post = 'src/pages/blog.kiem'
  write(post, article)
  const c = await connect(bin, root, true)
  t.after(c.close)
  const budget = () => c.call('check_project', { static: true, maxJs: 0 })
  const explain = route => c.call('explain_javascript', { route })
  assert.ok((await budget()).ok)
  write(post, article.replace('</Journal>', '<Counter /></Journal>'))
  const routes = await c.call('list_routes')
  assert.equal(routes.routes.find(r => r.path === '/').jsBytes, 0)
  const report = await explain('/blog')
  const [blog] = report.routes
  assert.ok(blog.jsBytes > 0)
  assert.equal(blog.dataBlocks[0].bytes, 2)
  assert.ok(blog.clientFeatures)
  assert.match(report.reasons['/blog'].join(' '), /Counter.kiem/)
  assert.equal(report.jsMeasurement.followsImports, false)
  const { execution, ...over } = await budget()
  assert.equal(execution.exit, 1)
  assert.equal(over.diagnostics[0].code, 'JS_BUDGET')
  const cli = spawnSync(process.execPath, [bin, 'check', '--static', '--max-js', '0', '--json'],
    { cwd: root, encoding: 'utf8', timeout: 20000 })
  assert.deepEqual(over, JSON.parse(cli.stdout))
  write(post, article)
  assert.ok((await budget()).ok)
  assert.equal((await explain('/unknown')).error.code, 'ROUTE_NOT_FOUND')
  write(post, '<script src="https://example.invalid/client.js"></script>')
  assert.equal((await budget()).diagnostics[0].code, 'UNMEASURED_JS')
  write('kiem.config.json', '{"node":true,"hostActions":["/host/"]}')
  write('src/pages/sign.kiem', '<form method="post" action="/host/"></form>')
  write('src/pages/sign.page.ts', 'export const POST = () => new Response("OK")')
  write('src/pages/live.kiem', '<Counter />')
  write('src/pages/live.page.ts', 'export const render = "request"')
  const sign = await c.call('inspect_route', { route: '/sign', links: true, server: true })
  assert.equal(sign.routes[0].mode, 'static')
  assert.match(sign.reasons['/sign'].join(' '), /POST.*host-managed/)
  const live = await explain('/live')
  assert.equal(live.routes[0].mode, 'request')
  assert.match(live.reasons['/live'].join(' '), /Possible client bindings/)
})

nodeTest('recheck symlink boundaries, abort runaway commands on cancellation, deadline and EOF', async t => {
  const { root, write, link } = fixture(t)
  const sources = join(root, 'src/pages')
  mkdirSync(join(root, 'assets'))
  symlinkSync(join(root, 'assets'), join(sources, 'internal'), 'junction')
  symlinkSync(checkout, join(root, 'assets/outside'), 'junction')
  const session = await connect(bin, root, true)
  try {
    const { result } = await session.request('tools/call', { name: 'lint_project' })
    assert.ok(result.isError)
    assert.match(result.content[0].text, /outside the selected workspace/)
  } finally { await session.close() }
  rmSync(join(root, 'assets/outside'))
  // A second installation with the same version executes its own CLI.
  rmSync(link)
  write('local/package.json', JSON.stringify({ name: '@kiemlabs/kiem', version }))
  write('local/bin/kiem.mjs', `import { writeFileSync } from 'node:fs'
    writeFileSync('running', String(process.pid)); setInterval(() => {}, 1000)`)
  symlinkSync(join(root, 'local'), link, 'junction')
  const running = join(root, 'running')
  const until = async check => {
    for (let i = 0; i < 250; i++) {
      if (check()) return
      await sleep(40)
    }
    assert.fail('Timed out waiting for isolated worker')
  }
  for (const cancel of [true, false]) {
    const c = await connect(bin, root, true)
    let stopped
    try {
      c.send({ id: 100, method: 'tools/call', params: { name: 'diagnose_project' } })
      await until(() => existsSync(running) && readFileSync(running).length)
      const pid = Number(readFileSync(running, 'utf8'))
      stopped = () => {
        try { process.kill(pid, 0); return false } catch (e) { return e.code === 'ESRCH' }
      }
      if (cancel) {
        c.send({ method: 'notifications/cancelled', params: { requestId: 100 } })
        await until(stopped)
        assert.deepEqual((await c.request('ping')).result, {})
      } else {
        c.send({ method: 'notifications/cancelled', params: { requestId: 101 } })
        assert.deepEqual((await c.request('ping')).result, {})
        assert.equal(stopped(), false)
      }
      rmSync(running)
    } finally { await c.close() }
    await until(stopped)
  }
  await assert.rejects(runCli(project(root), ['doctor'], new AbortController().signal, 25), /timed out/)
})
