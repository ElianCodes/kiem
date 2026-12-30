// Run after npm run build. Pack once, then compare clean consumers against
// Node on the same host. npm handles installation for every runtime.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const target = process.argv[2]
assert.ok(['node', 'bun', 'deno'].includes(target), 'Usage: node scripts/packed-runtime.mjs node|bun|deno [expected-version]')
const repo = fileURLToPath(new URL('../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'kiem-packed-'))
const installer = join(scratch, 'installer')
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const { name, version } = json(join(repo, 'package.json'))

function run(cwd, [cmd, ...args], status = 0) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120000 })
  if (result.error) throw result.error
  assert.equal(result.status, status, [cmd, ...args].join(' ') + '\n' + result.stderr + result.stdout)
  return result.stdout.trim()
}

function install(cwd, file, manifest) {
  manifest.devDependencies = { ...manifest.devDependencies, kiem: 'file:' + file }
  writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest))
  // Resolve third-party dependencies once so all consumers use the same tree.
  if (cwd !== installer) copyFileSync(join(installer, 'package-lock.json'), join(cwd, 'package-lock.json'))
  const command = cwd === installer ? ['install', '--prefer-offline'] : ['ci', '--offline']
  run(cwd, ['npm', ...command, '--ignore-scripts', '--no-fund', '--no-audit'])
  assert.equal(json(join(cwd, 'node_modules/kiem/package.json')).version, version)
}

function compare(runtime, file, bin) {
  const cwd = join(scratch, runtime)
  const executable = runtime === 'deno'
    ? ['deno', 'run', '--no-prompt', '--allow-read', '--allow-write', '--allow-env', '--allow-ffi']
    : [runtime]
  run(scratch, [...executable, bin, 'create', runtime, '--template', 'demo', '--json'])
  const manifest = json(join(cwd, 'package.json'))
  assert.equal(manifest.devDependencies.kiem, 'npm:' + name + '@' + version)
  install(cwd, file, manifest)

  // Exercise the generated tasks as a user would. A Node shebang alone
  // would otherwise let Bun silently fall back to the installed Node.
  const task = runtime === 'deno' ? ['deno', 'task', 'kiem']
    : runtime === 'bun' ? ['bun', '--bun', 'run', 'kiem'] : ['npm', 'run', '--silent', 'kiem', '--']
  const cli = (args, status) => JSON.parse(run(cwd, [...task, ...args, '--json'], status))
  const doctor = cli(['doctor'])
  console.log('CLI', doctor.runtime.name, doctor.runtime.version, '· Kiem', doctor.version)
  assert.equal(doctor.runtime.name, runtime)
  assert.equal(doctor.version, version)
  if (runtime === 'node') assert.equal(doctor.runtime.version, process.versions.node)
  else if (process.argv[3]) assert.equal(doctor.runtime.version, process.argv[3])

  writeFileSync(join(cwd, 'src/pages/about.kiem'), '<h1>About 🌱</h1>')
  const checked = cli(['check'])
  const built = cli(['build'])
  assert.deepEqual(checked.routes, built.routes)
  assert.equal(built.routes.length, 2)
  assert.ok(built.routes.some(r => r.jsBytes > 0) && built.routes.some(r => r.jsBytes === 0))
  const client = join(cwd, 'dist/client')
  const files = readdirSync(client, { recursive: true }).filter(f => /\.(?:html|js)$/.test(f)).sort()
  assert.equal(files.filter(f => f.endsWith('.html')).length, 2)
  assert.ok(files.some(f => f.endsWith('.js')))
  const output = files.map(f => [f, readFileSync(join(client, f))])
  writeFileSync(join(cwd, 'src/pages/about.kiem'), '<h1>About</h1>\n<Missing />')
  const { diagnostics } = cli(['check'], 1)
  assert.equal(diagnostics[0].code, 'UNKNOWN_COMPONENT')
  assert.equal(diagnostics[0].line, 2)
  console.log(built.routes.map(r => r.path + ' ' + r.jsBytes + ' B JS').join(' · '), '·', diagnostics[0].code)
  return { routes: built.routes, output, diagnostics }
}

try {
  const archive = run(repo, ['npm', 'pack', '--silent', '--ignore-scripts', '--pack-destination', scratch])
  const file = join(scratch, archive)
  mkdirSync(installer)
  install(installer, file, { private: true })
  const bin = join(installer, 'node_modules/kiem/bin/kiem.mjs')
  const baseline = compare('node', file, bin)
  if (target !== 'node') assert.deepEqual(compare(target, file, bin), baseline)
  console.log('PASS packed CLI · routes, HTML, client JS and diagnostics')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
