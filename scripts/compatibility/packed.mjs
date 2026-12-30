// Run after npm run release:pack. Only the test harness imports from the checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { archiveName } from '../release.mjs'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const { name, version } = json(join(repo, 'package.json'))
const archive = pkg => 'file:' + join(repo, '.kiem/artifacts', archiveName(pkg, version))
const scratch = mkdtempSync(join(tmpdir(), 'kiem-compat-'))
const empty = join(scratch, 'empty')
const site = join(scratch, 'site')
const reports = []

function run(cwd, [cmd, ...args], status = 0, input) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120000, input })
  assert.ifError(result.error)
  assert.equal(result.status, status, [cmd, ...args].join(' ') + '\n' + result.stderr + result.stdout)
  return result.stdout.trim()
}

function install(cwd, manifest) {
  writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest))
  run(cwd, ['npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'])
  const pkg = json(join(cwd, 'node_modules/kiem/package.json'))
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, version)
  return [process.execPath, join(cwd, 'node_modules/kiem', pkg.bin.kiem)]
}

function cli(cwd, bin) {
  return (args, status = 0) => {
    const report = JSON.parse(run(cwd, [...bin, ...args, '--json'], status))
    assert.equal(report.ok, status === 0)
    assert.equal(report.diagnosticsVersion, 1)
    if (!args[0].startsWith('-')) assert.equal(report.command, args[0])
    reports.push(report)
    return report
  }
}

function versions(cwd, bin) {
  const invoke = cli(cwd, bin)
  for (const arg of ['version', '--version', '-v']) {
    assert.equal(run(cwd, [...bin, arg]), version)
    const result = invoke([arg])
    assert.equal(result.command, 'version')
    assert.equal(result.version, version)
    assert.deepEqual(result.diagnostics, [])
  }
  assert.equal(invoke(['--help']).command, 'help')
}

function write(file, source) {
  const path = join(site, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, source)
}

function fixtures() {
  write('src/components/Card.kiem', '<b data-if="props.featured">Featured</b>')
  write('src/layouts/Shell.kiem', `<!doctype html><html lang="en"><head>
    <meta data-if="props.noindex" name="robots" content="noindex">
    <slot name="head" /></head><body><slot /></body></html>`)
  for (const [page, flag] of [
    ['bare', key => key], ['quoted', key => key + '="false"'],
    ['on', key => 'data-bind-' + key + '="active"'], ['off', key => 'data-bind-' + key + '="active"'],
  ]) {
    write(`src/pages/${page}.kiem`, `<Shell ${flag('noindex')}>
  <template slot="head"><title>{{ title }}</title></template>
  🌱 <Card ${flag('featured')} />
  <input disabled>
</Shell>`)
    write(`src/pages/${page}.page.ts`, `export const load = () => ({ active: ${page === 'on'}, title: 'A & B' })`)
  }
  write('src/pages/index.kiem', `<details><summary>Menu</summary><a href="/on/">On</a></details>
    <script type="application/json">{}</script>`)
  write('src/pages/counter.kiem', `<div data-state='{"count":0}'>
    <button type="button" data-on-click="count++">Add one</button>
    <output data-value="count">0</output><p data-show="count > 0">Added</p></div>`)
  write('src/pages/signup.kiem', '<form method="post"><button>Sign up</button></form>')
  write('src/pages/signup.page.ts', 'export function POST() { return new Response(null, { status: 204 }) }')
  write('src/pages/live.kiem', '<h1>{{ title }}</h1>')
  write('src/pages/live.page.ts', `export const render = 'request'
    export function load({ request }) { return { title: request.method } }`)

  const tag = '<script type="module" src="/a.js"></script>'
  write('public/a.js', 'import "./other.js"; ')
  write('public/other.js', '// ' + 'a'.repeat(5000))
  write('src/pages/entry.kiem', tag + tag)
  write('src/pages/shared.kiem', tag)
  write('src/pages/external.kiem', '<script src="https://example.invalid/widget.js"></script>')
}

function checkExamples(invoke) {
  const { routes } = invoke(['build'])
  for (const [page, visible] of [['bare', false], ['quoted', true], ['on', true], ['off', false]]) {
    const html = readFileSync(join(site, 'dist/client', page, 'index.html'), 'utf8')
    const { document } = new JSDOM(html).window
    assert.equal(!!document.querySelector('b'), visible, page)
    assert.equal(!!document.head.querySelector('meta[name=robots][content=noindex]'), visible, page)
    assert.equal(document.title, 'A & B')
    assert.equal(document.querySelector('input').disabled, true)
  }
  const { diagnostics } = invoke(['lint', '--fix'])
  assert.equal(diagnostics.length, 4)
  for (const d of diagnostics) {
    assert.equal(d.code, 'AMBIGUOUS_FLAG')
    assert.match(d.file, /^src\/pages\/(bare|quoted)\.kiem$/)
    const line = readFileSync(join(site, d.file), 'utf8').split('\n')[d.line - 1]
    const key = line.slice(d.column - 1, d.endColumn - 1)
    assert.ok(['featured', 'noindex'].includes(key))
    assert.equal(d.related[0].file, key === 'featured' ? 'src/components/Card.kiem' : 'src/layouts/Shell.kiem')
    assert.equal(d.edit, undefined)
  }
  assert.equal(invoke(['lint', '--deny-warnings'], 1).error.code, 'LINT_WARNINGS')

  const home = invoke(['check', '/', '--static', '--max-js', '0']).routes[0]
  assert.equal(home.jsBytes, 0)
  assert.deepEqual(home.dataBlocks, [{ type: 'application/json', bytes: 2 }])
  const counter = routes.find(r => r.path === '/counter')
  assert.ok(counter.jsBytes > 0 && counter.clientFeatures.includes('step'))
  for (const [path, mode] of [['/signup', 'static'], ['/live', 'request']]) {
    const failure = invoke(['check', path, '--static', '--max-js', '0'], 1)
    assert.equal(failure.routes[0].mode, mode)
    assert.equal(failure.routes[0].jsBytes, 0)
    assert.deepEqual(failure.diagnostics.map(d => d.code), ['REQUEST_ROUTE'])
  }

  for (const [args, status] of [
    [['why', '/entry', '--js'], 0], [['check', '/shared', '--max-js', '50'], 0],
    [['check', '/entry', '--max-js', '20'], 1],
  ]) {
    const report = invoke(args, status)
    assert.deepEqual(report.jsMeasurement, {
      scope: 'direct', unit: 'bytes', compression: 'none', followsImports: false, executesScripts: false,
    })
    const [route] = report.routes
    assert.equal(route.jsBytes, 21)
    assert.deepEqual(route.scripts, [{ source: '/a.js', bytes: 21 }])
    assert.equal(route.unmeasuredScripts, false)
    if (status) {
      assert.equal(report.error.code, 'CONSTRAINT')
      assert.equal(report.diagnostics[0].code, 'JS_BUDGET')
    }
  }
  const unknown = invoke(['check', '/external', '--max-js', '1mb'], 1)
  assert.equal(unknown.diagnostics[0].code, 'UNMEASURED_JS')
  assert.equal(unknown.routes[0].unmeasuredScripts, true)
}

function checkEdit(invoke) {
  const file = 'src/pages/notes.kiem'
  const source = '<article data-each="post of posts">\r\n🌱 <h2>{{ posts.title }}</h2></article>'
  write(file, source)
  write('src/pages/notes.page.ts', 'export const load = () => ({ posts: [{ title: "Basil" }] })')
  const [d] = invoke(['check'], 1).diagnostics
  assert.equal(d.code, 'UNKNOWN_PROPERTY')
  assert.equal(d.origin, 'source')
  assert.equal(d.file, file)
  assert.deepEqual(d.edit, { before: 'posts.title', after: 'post.title' })
  const lines = readFileSync(join(site, file), 'utf8').split('\r\n')
  const line = lines[d.line - 1]
  assert.equal(line.slice(d.column - 1, d.endColumn - 1), d.edit.before)
  lines[d.line - 1] = line.slice(0, d.column - 1) + d.edit.after + line.slice(d.endColumn - 1)
  write(file, lines.join('\r\n'))
  assert.deepEqual(invoke(['check', '/notes']).diagnostics, [])
}

try {
  mkdirSync(empty)
  const installer = join(scratch, 'installer')
  mkdirSync(installer)
  const bin = install(installer, { private: true, devDependencies: { kiem: archive(name) } })
  versions(empty, bin)
  cli(scratch, bin)(['create', 'site', '--template', 'minimal', '--add', 'node', '--no-install', '--no-git'])
  const manifest = json(join(site, 'package.json'))
  assert.equal(manifest.devDependencies.kiem, 'npm:' + name + '@' + version)
  assert.equal(manifest.devDependencies['@kiemlabs/node'], version)
  manifest.devDependencies = { kiem: archive(name), '@kiemlabs/node': archive('@kiemlabs/node') }
  const installed = install(site, manifest)
  versions(site, installed)
  copyFileSync(new URL('imports.mts', import.meta.url), join(site, 'imports.mts'))
  run(site, [process.execPath, join(repo, 'node_modules/typescript/bin/tsc'), '--strict', '--noEmit',
    '--skipLibCheck', '--module', 'NodeNext', '--resolveJsonModule', 'imports.mts'])
  run(site, [process.execPath, 'imports.mts'])
  const tests = readFileSync(join(repo, 'test/testing.test.mjs'), 'utf8')
  write('testing.test.mjs', tests.replace("'../lib/testing.js'", "'kiem/testing'"))
  run(site, [process.execPath, '--test', 'testing.test.mjs'])
  const invoke = cli(site, installed)
  fixtures()
  checkExamples(invoke)
  checkEdit(invoke)
  if (process.argv.includes('--schema')) {
    const schema = join(site, 'node_modules/kiem/diagnostics.schema.json')
    run(site, ['python3', fileURLToPath(new URL('validate.py', import.meta.url)), schema], 0, JSON.stringify(reports))
    console.log('Validated against packed diagnostics.schema.json')
  }
  const failed = reports.filter(r => !r.ok).length
  console.log(`Kiem ${version} · ${reports.length - failed} successes · ${failed} expected failures`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
