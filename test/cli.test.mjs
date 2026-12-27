import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const bin = join(repo, 'bin/kiem.mjs')
function run(...args) {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd: repo, encoding: 'utf8', timeout: 20000 })
  assert.ifError(result.error)
  return result
}
function cli(status, ...args) {
  const result = run(...args, '--json')
  assert.equal(result.status, status, result.stderr + result.stdout)
  const payload = JSON.parse(result.stdout)
  assert.equal(payload.ok, status === 0)
  return payload
}
function emptyRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-cli-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('version, help and invalid flags work before loading a project', () => {
  assert.match(run('--version').stdout, /^\d+\.\d+\.\d+/)
  assert.match(run('--help').stdout, /kiem why/)
  assert.equal(cli(1, 'dev', '--port', '99999').error.code, 'USAGE')
  assert.match(run('dev', '--port', 'xyz').stderr, /port/)
  assert.equal(cli(1, 'build', '--dry-run').error.code, 'USAGE')
  assert.equal(cli(1, 'check', '--max-js=NaN').error.code, 'USAGE')
  assert.equal(cli(1, 'make', 'component').error.code, 'USAGE')
  assert.equal(cli(1, 'inspect', '--unknown').error.code, 'USAGE')
  assert.equal(cli(1, 'mkae', 'page', 'oops').error.code, 'USAGE')
})

test('scaffolds local projects and diagnoses them without executing their code', (t) => {
  const root = emptyRoot(t)
  const local = (status, ...args) => cli(status, '--root', root, ...args)
  assert.equal(local(1, 'doctor').error.code, 'NO_PAGES')
  assert.equal(local(0, 'create', 'example', '--dry-run').name, 'example')
  assert.equal(existsSync(join(root, 'example')), false)
  assert.deepEqual(local(0, 'add', 'node', 'markdown', '--dry-run').added, ['node', 'markdown'])
  assert.equal(existsSync(join(root, 'kiem.config.json')), false)
  local(0, 'add', 'node')
  assert.deepEqual(local(0, 'make', 'component', 'Card', '--dry-run').files, ['src/components/Card.kiem'])
  assert.equal(existsSync(join(root, 'src/components/Card.kiem')), false)
  local(0, 'make', 'page', 'index')
  writeFileSync(join(root, 'src/pages/index.page.ts'), 'throw new Error("do not run")')
  const info = local(0, 'doctor')
  assert.deepEqual(info.config, { node: true, markdown: false, cloudflare: false, tailwind: false })
  assert.deepEqual(info.pages, ['index.kiem'])
  assert.match(info.vite, /^\d+/)
  assert.match(info.rolldown, /^\d+/)
  assert.equal(info.pipeline.clientMinifier, 'Oxc')
  assert.deepEqual(local(0, 'add', 'cloudflare', 'tailwind').added, ['cloudflare', 'tailwind'])
  assert.equal(local(0, 'doctor').pipeline.css, 'Tailwind CSS + Oxide')
})

test('checkout commands consistently target the starter while create uses the cwd', () => {
  const starter = join(repo, 'starter')
  assert.equal(cli(0, 'make', 'component', 'DemoForDryRun', '--dry-run').root, starter)
  assert.equal(cli(0, 'add', 'node', '--dry-run').root, starter)
  assert.equal(join(cli(0, 'create', 'demo-dry-run', '--dry-run').root, 'starter'), starter)
})

test('reports provenance and checks the requested route against a byte budget', () => {
  const reports = cli(0, 'routes').routes
  assert.ok(reports.some((r) => r.path === '/guide'))
  assert.ok(reports.some((r) => r.path === '/'))
  const inspect = cli(0, 'inspect', '/')
  assert.equal(inspect.routes.length, 1)
  assert.ok(inspect.routes[0].components.includes('Counter'))
  assert.ok(cli(0, 'why', '/', '--js').reasons['/'].some((line) => line.includes('Counter.kiem')))
  const guide = cli(0, 'check', '/guide/', '--max-js', '0', '--static')
  assert.equal(guide.routes[0].jsBytes, 0)
  assert.equal(cli(1, 'check', '/', '--max-js=0').error.code, 'CONSTRAINT')
  assert.equal(cli(1, 'inspect', '/missing').error.code, 'ROUTE_NOT_FOUND')
})

test('request routes match concrete paths and unknown script sizes fail closed', (t) => {
  const root = emptyRoot(t)
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  local(0, 'make', 'page', 'post/[id]')
  local(0, 'add', 'node')
  writeFileSync(
    join(root, 'src/pages/post/[id].page.ts'),
    `export const render = 'request'
    export function load() { throw new Error('must not fake a request') }`,
  )
  writeFileSync(join(root, 'src/pages/tracker.html'), '<script src="https://example.invalid/a.js"></script>')
  assert.match(local(0, 'why', '/post/abc', '--server').reasons['/post/[id]'][0], /request/)
  assert.equal(local(1, 'check', '/post/abc', '--static').error.code, 'CONSTRAINT')
  assert.match(local(1, 'check', '/tracker', '--max-js=10kb').error.message, /unmeasured/)
  assert.equal(existsSync(join(root, 'dist')), false)
})
