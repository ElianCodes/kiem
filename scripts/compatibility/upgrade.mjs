// Compare genuine pinned npm aliases using two trusted sets of release archives.
// Preload third-party tarballs with npm ci. Only loopback traffic is required.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { archiveName } from '../release.mjs'

const measure = process.argv[4] === '--measure'
assert.equal(process.argv.length, measure ? 5 : 4, 'Pass the published and candidate archive directories [--measure]')
const [baseline, candidate] = process.argv.slice(2, 4).map(dir => resolve(dir))
// Pin both archives before running the installer. Keep previous rehearsals reproducible.
const checksums = new Map([
  ['0.0.1-alpha.10', [
    'PvnXECSMgjGBuc/uIYAQY18QL1vYahhOo8KYAMhNvpeyyIj6DcWtl3A0bcBtxDS1TMTRgDiB5N9QUPiPrSVZ4A==',
    'kZjNnSEdim+LG7c27rt4LmDj/gJjPQki7wNFnBDl2svqEZa/0S6QDD1NNxxGcDHGYlzhAeXTp8lufG+jJ2K5yQ==',
  ]],
  ['0.0.1-alpha.11', [
    'NK2lfZbNaK3s/15CCddMwzB0/lVv5+WaUpCDi505BMLnPegOOHejVQDf+OKUf0Zl75pfjAX3DL+NDYYR0gNhTA==',
    'dIwrIAYSBpZhqznPlsAN1cWRS2rlH463JjrV/Ys7f1IKPbY4IH/EOqmqlxtdWzVRWbCnED8WPYwp+wbh79g5kw==',
  ]],
  ['0.0.1-alpha.12', [
    'jACNC/YDU0SLgbiY6VKFdcxlnzfDXujY5Xr4VNl1KGyTRLVqZMTmwomacr+Gw/7PkzTUpNJAQGjH9OClbDiGPg==',
    'uVpMNCONL8Dj2+Y95CGvqWYFXoIKsHcKarzRee5jKS848bjF7gMi6nXlAoV9Yy3ZGaoC1oJXW79aX23++7TgoQ==',
  ]],
])
const baselines = [...checksums.keys()].filter(v => existsSync(join(baseline, archiveName('create-kiem', v))))
assert.equal(baselines.length, 1, 'Expected one known published installer')
const [published] = baselines
const core = '@kiemlabs/kiem'
const pin = version => 'npm:' + core + '@' + version
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const lock = json(new URL('../../package-lock.json', import.meta.url))
const cache = execFileSync('npm', ['config', 'get', 'cache'], { encoding: 'utf8' }).trim()
const root = mkdtempSync(join(tmpdir(), 'kiem-upgrade-'))
const registry = new Map()
const files = new Map()
const server = createServer((req, res) => {
  const key = decodeURIComponent(req.url.slice(1))
  const path = files.get(key)
  if (path && existsSync(path)) res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(readFileSync(path))
  else if (registry.has(key)) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(registry.get(key)))
  else res.writeHead(404).end('Missing from offline fixture: ' + key)
})

function register(manifest, path, integrity) {
  const { name, version } = manifest
  const key = name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz'
  files.set(key, path)
  const metadata = registry.get(name) ?? { name, versions: {}, 'dist-tags': {} }
  metadata.versions[version] = { ...manifest, dist: { integrity, tarball: origin + key } }
  metadata['dist-tags'].latest = version
  registry.set(name, metadata)
}

function archive(directory, name, version, expected) {
  const path = join(directory, archiveName(name, version))
  const manifest = JSON.parse(execFileSync('tar', ['-xOf', path, 'package/package.json']))
  assert.equal(manifest.name, name)
  assert.equal(manifest.version, version)
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64')
  if (expected) assert.equal(integrity, 'sha512-' + expected, 'Unexpected published archive: ' + name)
  register(manifest, path, integrity)
  console.log(name, version, integrity)
  return integrity
}

async function npm(cwd, ...args) {
  await promisify(execFile)('npm', args, {
    cwd, timeout: 120000, env: {
      PATH: process.env.PATH, HOME: root, CI: 'true', npm_config_registry: origin,
      npm_config_cache: join(root, 'cache'), npm_config_yes: 'true', npm_config_fetch_retries: '0',
      npm_config_ignore_scripts: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
    },
  })
}

function snapshot(root, normalize = (_, value) => value) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const file = join(entry.parentPath, entry.name)
      return [file.slice(root.length + 1), normalize(file, readFileSync(file))]
    }).sort(([a], [b]) => a.localeCompare(b))
}

// The installed CLI gets a fresh process for each build. Dev stays running between edits.
async function measureDemo(cwd, version, cli) {
  const builds = []
  const edits = []
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    cli(['build'])
    builds.push(Math.round(performance.now() - start))
  }
  const page = join(cwd, 'src/pages/index.kiem')
  const original = readFileSync(page, 'utf8')
  const child = spawn(process.execPath, ['node_modules/kiem/bin/kiem.mjs', 'dev', '--port', '0'],
    { cwd, env: { ...process.env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'inherit'] })
  const closed = once(child, 'close')
  let stdout = ''
  child.stdout.on('data', chunk => { stdout += chunk })
  try {
    const deadline = Date.now() + 30000
    while (!stdout.includes('http://127.0.0.1:') && child.exitCode === null && Date.now() < deadline) await sleep(20)
    const address = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    assert.ok(address, stdout)
    async function read() {
      const response = await fetch(address, { signal: AbortSignal.timeout(10000) })
      assert.equal(response.status, 200)
      return response.text()
    }
    assert.match(await read(), /<h1>Hello, Kiem!<\/h1>/)
    for (let index = 1; index <= 5; index++) {
      const marker = '<h1>Edit ' + index + '</h1>'
      const source = original.replace('<h1>Hello, Kiem!</h1>', marker)
      const start = performance.now()
      writeFileSync(page, source)
      while (!(await read()).includes(marker)) {
        assert.ok(performance.now() - start < 10000, 'Timed out waiting for the edit')
        await sleep(10)
      }
      edits.push(Math.round(performance.now() - start))
    }
    console.log(version, 'demo CLI build ms', builds, 'dev write to response ms', edits)
  } finally {
    child.kill()
    await closed
    writeFileSync(page, original)
  }
}

async function inspect(cwd, version, integrity, budget) {
  const pkg = json(join(cwd, 'package.json'))
  const entry = json(join(cwd, 'package-lock.json')).packages['node_modules/kiem']
  assert.equal(pkg.devDependencies.kiem, pin(version))
  assert.equal(entry.name, core)
  assert.equal(entry.version, version)
  assert.equal(entry.integrity, integrity)
  function cli(args, status = 0) {
    const result = spawnSync(process.execPath, ['node_modules/kiem/bin/kiem.mjs', ...args, '--json'],
      { cwd, encoding: 'utf8', timeout: 60000 })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stderr + result.stdout)
    const report = JSON.parse(result.stdout)
    assert.equal(report.command, args[0])
    assert.equal(report.diagnosticsVersion, 1)
    assert.equal(report.ok, status === 0)
    return report
  }
  assert.equal(cli(['version']).version, version)
  const check = cli(['check', '--static', '--links', '--max-js', String(budget)])
  assert.deepEqual(check.diagnostics, [])
  const { routes, jsMeasurement } = cli(['build'])
  assert.deepEqual(routes.map(r => [r.path, r.mode]), [['/', 'static']])
  const [route] = routes
  assert.equal(route.jsBytes, check.routes[0].jsBytes)
  assert.equal(route.jsBytes > 0, budget > 0)
  assert.equal(route.unmeasuredScripts, false)
  assert.equal(route.generator.value, 'Kiem v' + version)
  route.generator.value = 'Kiem v<version>'
  const output = snapshot(join(cwd, 'dist/client'), (file, bytes) => {
    if (!file.endsWith('.html')) return bytes
    const tag = '<meta name="generator" content="Kiem v' + version + '">'
    const html = bytes.toString()
    assert.ok(html.includes(tag))
    return html.replace(tag, '<meta name="generator">')
  })
  if (measure && budget > 0) await measureDemo(cwd, version, cli)
  const broken = join(cwd, 'src/pages/broken.kiem')
  writeFileSync(broken, '<h1>Test</h1>\n<Missing />', { flag: 'wx' })
  const { diagnostics, error } = cli(['check'], 1)
  rmSync(broken)
  assert.equal(diagnostics[0].code, 'UNKNOWN_COMPONENT')
  assert.equal(diagnostics[0].line, 2)
  console.log(version, route.jsBytes, 'B direct JS ·', output.map(([file]) => file).join(' · '), error.code)
  return { routes, jsMeasurement, diagnostics, error, output }
}

let origin
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = 'http://127.0.0.1:' + server.address().port + '/'
  // npm ci populated this content-addressed cache. npm checks the integrity again.
  for (const [key, pkg] of Object.entries(lock.packages)) {
    if (!pkg.integrity?.startsWith('sha512-') || !pkg.resolved?.startsWith('https://registry.npmjs.org/')) continue
    const name = key.split('node_modules/').at(-1)
    const hex = Buffer.from(pkg.integrity.slice(7), 'base64').toString('hex')
    const path = join(cache, '_cacache/content-v2/sha512', hex.slice(0, 2), hex.slice(2, 4), hex.slice(4))
    register({ ...pkg, name }, path, pkg.integrity)
  }
  const [frameworkHash, installerHash] = checksums.get(published)
  const old = archive(baseline, core, published, frameworkHash)
  archive(baseline, 'create-kiem', published, installerHash)
  const candidates = readdirSync(candidate).filter(name => /^kiemlabs-kiem-.*\.tgz$/.test(name))
  assert.equal(candidates.length, 1, 'Expected exactly one candidate framework archive')
  const version = candidates[0].slice('kiemlabs-kiem-'.length, -4)
  assert.notEqual(version, published)
  const next = archive(candidate, core, version)
  for (const [template, budget] of [['minimal', 0], ['demo', 3000]]) {
    console.log(template)
    await npm(root, 'create', 'kiem@' + published, template, '--', '--template', template, '--no-git', '--no-install')
    const cwd = join(root, template)
    const sources = () => ['src', 'public'].map(dir => existsSync(join(cwd, dir)) ? snapshot(join(cwd, dir)) : [])
    const original = sources()
    await npm(cwd, 'install')
    const before = await inspect(cwd, published, old, budget)
    await npm(cwd, 'install', '--save-dev', '--save-exact', 'kiem@' + pin(version))
    const after = await inspect(cwd, version, next, budget)
    assert.deepEqual(sources(), original)
    assert.deepEqual(after, before)
    console.log('PASS source and public files, routes, direct budgets, output and diagnostics')
    rmSync(cwd, { recursive: true, force: true })
  }
} finally {
  server.close()
  rmSync(root, { recursive: true, force: true })
}
