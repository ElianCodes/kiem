import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

test('why explains filters and offers a next step before loading the project', () => {
  const help = run('why', '--help', '--root', 'no-such-directory').stdout
  assert.match(help, /^kiem why \[route\]/)
  assert.match(help, /kiem why \/ --js --css/)
  assert.match(help, /kiem why \/guide --server/)
  assert.match(help, /kiem why --css --json/)
  assert.match(help, /kiem inspect.*kiem check/)
  assert.equal(cli(0, 'help', 'why').help, help.trim())
  assert.match(cli(1, 'why', '--styles').error.message, /kiem why --help/)
  assert.match(cli(1, 'why', '--static').error.message, /kiem why --help/)
  assert.equal(cli(1, 'check', '--css').error.code, 'USAGE')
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
  const violation = cli(1, 'check', '/', '--max-js=0')
  assert.equal(violation.error.code, 'CONSTRAINT')
  assert.equal(violation.hint, 'kiem why / --js')
  assert.equal(cli(1, 'inspect', '/missing').error.code, 'ROUTE_NOT_FOUND')
})

test('why defaults to every route and allows independent or combined filters', () => {
  const all = cli(0, 'why').reasons
  assert.match(all['/'].join('\n'), /index\.kiem.*No page loader/)
  assert.match(all['/'].join('\n'), /index\.kiem → src\/components\/CounterDemo\.kiem → src\/components\/Counter\.kiem/)
  assert.match(all['/'].join('\n'), /public\/style\.css/)
  assert.match(all['/guide'].join('\n'), /build time.*guide\.page\.ts/)
  assert.match(all['/guide'].join('\n'), /No browser JavaScript/)
  const css = cli(0, 'why', '/', '--css').reasons['/']
  assert.ok(css.length && css.every((line) => line.startsWith('CSS')))
  assert.deepEqual(cli(0, 'inspect', '/', '--css').reasons['/'], css)
  const assets = cli(0, 'why', '/', '--js', '--css').reasons['/']
  assert.deepEqual(assets, [...cli(0, 'why', '/', '--js').reasons['/'], ...css])
  assert.deepEqual(cli(0, 'why', '/', '--css', '--server', '--js').reasons['/'], all['/'])
})

test('why traces emitted styles and mixed scripts without counting CSS against the JS budget', (t) => {
  const root = emptyRoot(t)
  const page = join(root, 'src/pages')
  mkdirSync(page, { recursive: true })
  mkdirSync(join(root, 'public'))
  const css = 'h1 {color: green}'
  const inline = 'p::after {content: "🌱"}'
  const js = 'console.log(42)'
  writeFileSync(join(root, 'public/theme.css'), css)
  writeFileSync(join(root, 'public/app.js'), js)
  writeFileSync(join(page, 'blog.page.ts'), 'export const load = () => ({ visible: false })')
  writeFileSync(
    join(page, 'blog.kiem'),
    `<base href="/">
    <link rel="stylesheet" href="theme.css?v=1">
    <link rel="alternate Stylesheet" href="/theme.css?v=1#same">
    <link rel="stylesheet" href="https://cdn.invalid/theme.css?token=redacted">
    <link rel="stylesheet" href="/missing.css">
    <link rel="stylesheet" data-if="visible" href="/hidden.css">
    <link rel="icon" href="/icon.svg">
    <style>${inline}</style>
    <div data-state='{"n":1}'><span data-value="n">1</span></div>
    <script src="/app.js"></script>
    <script>1</script>`,
  )
  const why = cli(0, 'why', '/blog', '--root', root)
  const [route] = why.routes
  assert.deepEqual(route.stylesheets, [
    { source: '/theme.css', bytes: Buffer.byteLength(css) },
    { source: 'https://cdn.invalid/theme.css', bytes: null },
    { source: '/missing.css', bytes: null },
    { source: 'inline <style>', bytes: Buffer.byteLength(inline) },
  ])
  const reasons = why.reasons['/blog'].join('\n')
  assert.match(reasons, /\/missing\.css \(unknown size\)/)
  assert.match(reasons, /Script · \/app\.js/)
  assert.match(reasons, /Kiem runtime/)
  assert.doesNotMatch(JSON.stringify(why), /redacted/)
  const runtime = route.scripts.find((s) => s.source.startsWith('/_kiem/client-'))
  assert.equal(route.jsBytes, runtime.bytes + Buffer.byteLength(js) + 1)
  assert.equal(route.unmeasuredScripts, false)
  cli(0, 'check', '/blog', '--max-js', String(route.jsBytes), '--root', root)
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
  assert.match(local(0, 'why', '/tracker', '--css').reasons['/tracker'][0], /No stylesheet/)
  local(0, 'add', 'tailwind')
  const reports = local(0, 'why', '--css')
  for (const route of reports.routes) {
    assert.equal(route.stylesheets[0].source, '/_kiem/tailwind.css')
    assert.ok(route.stylesheets[0].bytes > 0)
    assert.match(reports.reasons[route.path][0], /generated by Tailwind/)
  }
  assert.match(reports.reasons['/post/[id]'].join('\n'), /No request was simulated/)
  assert.equal(local(1, 'check', '/post/abc', '--static').error.code, 'CONSTRAINT')
  assert.match(local(1, 'check', '/tracker', '--max-js=10kb').error.message, /unmeasured/)
  assert.equal(existsSync(join(root, 'dist')), false)
})
