// Exercise the actual packed commands with fresh npm state. Neither Kiem
// package is requested from a public registry, even if a version is missing.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { archiveName } from './release.mjs'

assert.equal(process.argv.length, 3, 'Usage: node scripts/release-smoke.mjs <tarball-directory>')
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const { name: framework, version, publishConfig } = json(new URL('../package.json', import.meta.url))
const channel = publishConfig?.tag ?? 'latest'
const lock = json(new URL('../package-lock.json', import.meta.url))
const folder = resolve(process.argv[2])
const releases = [framework, 'create-kiem']
const dependency = 'npm:' + framework + '@' + version
const packages = new Map()
const files = new Map()
const downloaded = new Set()
const temp = mkdtempSync(join(tmpdir(), 'kiem-release-'))
const site = join(temp, 'my-site')

// Limit third-party metadata to versions from the checkout's lockfile. Serve
// npm's cached tarballs read-only when available. On a cold cache npm fetches
// the locked public URL itself and checks the same integrity in either case.
function cachedTarball(integrity) {
  if (!integrity.startsWith('sha512-')) return
  const cache = process.env.npm_config_cache || process.env.NPM_CONFIG_CACHE
  const hex = Buffer.from(integrity.slice(7), 'base64').toString('hex')
  for (const dir of [cache, join(homedir(), '.npm')]) {
    if (!dir) continue
    const path = join(dir, '_cacache/content-v2/sha512', hex.slice(0, 2), hex.slice(2, 4), hex.slice(4))
    if (existsSync(path)) return path
  }
}

function register(manifest, integrity, path, upstream) {
  const { name, version } = manifest
  const tag = releases.includes(name) ? channel : 'latest'
  const pack = packages.get(name) ?? { name, 'dist-tags': { latest: version, [tag]: version }, versions: {} }
  const key = name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz'
  if (path) files.set(key, { name, path })
  const dist = { integrity, tarball: path ? registry + key : upstream }
  pack.versions[version] = { ...manifest, dist }
  packages.set(name, pack)
}

const server = createServer((req, res) => {
  const key = decodeURIComponent(req.url.slice(1).split('?')[0])
  const file = files.get(key)
  if (file) {
    downloaded.add(file.name)
    res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(readFileSync(file.path))
  } else if (packages.has(key)) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(packages.get(key)))
  } else res.writeHead(404).end('{"error":"Not in release fixture"}')
})
let registry

function environment() {
  const path = process.env.PATH.split(delimiter).filter(dir => !dir.includes('node_modules/.bin'))
  return {
    PATH: [dirname(process.execPath), ...path].join(delimiter),
    HOME: temp, TMPDIR: temp, CI: 'true', NO_COLOR: '1',
    npm_config_registry: registry, npm_config_replace_registry_host: 'never',
    npm_config_userconfig: join(temp, 'user.npmrc'), npm_config_globalconfig: join(temp, 'global.npmrc'),
    npm_config_cache: join(temp, 'cache'), npm_config_yes: 'true', npm_config_fetch_retries: '0',
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false',
  }
}

async function npm(cwd, ...args) {
  console.log('$ npm ' + args.join(' '))
  const { stdout } = await promisify(execFile)('npm', args, { cwd, timeout: 120000, env: environment() })
  process.stdout.write(stdout)
}

async function dev() {
  console.log('$ npm run dev -- --port 0')
  // npm starts a shell and Vite. Give this test its own process group so a
  // startup timeout or a failed assertion cannot leave a server running.
  const child = spawn('npm', ['run', 'dev', '--', '--port', '0'], {
    cwd: site, env: environment(), detached: true, stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = new Promise(resolve => child.once('close', resolve))
  const stop = () => {
    if (!child.pid) return
    try { process.kill(-child.pid, 'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') throw error }
  }
  process.once('exit', stop)
  let timer
  try {
    const url = await new Promise((resolve, reject) => {
      let output = ''
      timer = setTimeout(() => reject(new Error('Dev startup timed out: ' + output)), 30000)
      child.once('error', reject)
      child.once('exit', code => reject(new Error('Dev exited (' + code + '): ' + output)))
      child.stdout.setEncoding('utf8').on('data', chunk => {
        output += chunk
        const address = output.match(/http:\/\/127\.0\.0\.1:\d+\//)
        if (address) resolve(address[0])
      })
    })
    const get = path => fetch(new URL(path, url), { redirect: 'error', signal: AbortSignal.timeout(10000) })
    const home = await get('/')
    assert.equal(home.status, 200)
    const html = await home.text()
    assert.ok(html.includes('/@vite/client') && html.includes('data-on-click="count++"'))
    assert.equal((await get('/_kiem/tailwind.css')).status, 200)
    assert.equal((await get('/guide/')).status, 404)
    console.log('PASS dev counter and Tailwind, no local guide')
  } finally {
    clearTimeout(timer)
    stop()
    await closed
    process.off('exit', stop)
  }
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  registry = 'http://127.0.0.1:' + server.address().port + '/'
  for (const [key, pkg] of Object.entries(lock.packages)) {
    const name = key.split('node_modules/').at(-1)
    if (!pkg.integrity || releases.includes(name) || !pkg.resolved?.startsWith('https://registry.npmjs.org/')) continue
    register({ ...pkg, name }, pkg.integrity, cachedTarball(pkg.integrity), pkg.resolved)
  }
  for (const name of releases) {
    const path = join(folder, archiveName(name, version))
    const manifest = JSON.parse(execFileSync('tar', ['-xOf', path, 'package/package.json'], { encoding: 'utf8' }))
    assert.equal(manifest.name, name)
    assert.equal(manifest.version, version)
    assert.equal(manifest.publishConfig?.tag ?? 'latest', channel)
    assert.ok(!manifest.private, name + ' is still private')
    if (name === 'create-kiem') {
      assert.equal(manifest.dependencies.kiem, dependency)
      assert.ok(manifest.dependencies['@clack/prompts'])
    } else assert.ok(!manifest.dependencies['@clack/prompts'])
    register(manifest, 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64'), path)
  }
  // With no terminal or explicit flags, creation must stay free of subprocess side effects.
  await npm(temp, 'create', 'kiem', 'minimal-site')
  for (const name of releases) assert.ok(downloaded.has(name), 'npm did not download ' + name)
  const minimal = join(temp, 'minimal-site')
  assert.equal(json(join(minimal, 'package.json')).devDependencies.kiem, dependency)
  assert.ok(existsSync(join(minimal, 'src/pages/index.kiem')))
  for (const path of ['.git', 'node_modules', 'package-lock.json', 'kiem.config.json', 'src/components', 'src/pages/guide.kiem'])
    assert.ok(!existsSync(join(minimal, path)), 'Unexpected path in minimal template: ' + path)

  await npm(temp, 'create', 'kiem@' + channel, 'my-site', '--', '--template', 'demo', '--add', 'tailwind', '--git', '--install')
  assert.equal(json(join(site, 'package.json')).devDependencies.kiem, dependency)
  assert.ok(existsSync(join(site, '.git/HEAD')))
  assert.equal(json(join(site, 'kiem.config.json')).tailwind, true)
  const installed = join(site, 'node_modules/kiem')
  assert.ok(lstatSync(installed).isDirectory(), 'Expected an installed package, not a checkout link')
  assert.equal(json(join(installed, 'package.json')).version, version)
  assert.equal(json(join(installed, 'package.json')).name, framework)
  const bin = join(installed, 'bin/kiem.mjs')
  for (const cwd of [mkdtempSync(join(temp, 'empty-')), site]) {
    const invoke = arg => JSON.parse(execFileSync(process.execPath, [bin, arg, '--json'], {
      cwd, env: environment(), encoding: 'utf8', timeout: 20000,
    }))
    for (const arg of ['version', '--version', '-v']) {
      assert.deepEqual(invoke(arg), { command: 'version', diagnosticsVersion: 1, ok: true, diagnostics: [], version })
    }
    assert.equal(invoke('--help').command, 'help')
  }
  execFileSync(process.execPath, ['--input-type=module', '-e', "await import('kiem/types')"], { cwd: site, env: environment() })
  const installedPackages = json(join(site, 'package-lock.json')).packages
  assert.ok(!Object.keys(installedPackages).some(path => path.includes('node_modules/@clack/')),
    'The generator’s prompts must not be installed in the generated project')
  const entry = installedPackages['node_modules/kiem']
  assert.equal(entry.resolved, packages.get(framework).versions[version].dist.tarball)
  assert.equal(entry.integrity, packages.get(framework).versions[version].dist.integrity)
  await dev()
  await npm(site, 'run', 'check')
  await npm(site, 'run', 'build')
  const client = join(site, 'dist/client')
  const html = readFileSync(join(client, 'index.html'), 'utf8')
  assert.ok(html.includes(`<meta name="generator" content="Kiem v${version}">`))
  assert.match(html, /data-on-click="count\+\+"/)
  const script = html.match(/src="(\/_kiem\/client-[\w-]+\.js)"/)?.[1]
  assert.ok(script && readFileSync(join(client, script)).length, 'Missing counter runtime')
  for (const href of ['https://kiem.build/guide/', 'https://kiem.build/docs/cli/', '/_kiem/tailwind.css'])
    assert.ok(html.includes('href="' + href + '"'), 'Missing link to ' + href)
  assert.ok(!existsSync(join(client, 'guide')))
  for (const file of ['style.css', '_kiem/tailwind.css']) assert.ok(readFileSync(join(client, file)).length)
  console.log('PASS isolated npm install and production build · Kiem ' + version)
} finally {
  server.close()
  server.closeAllConnections()
  rmSync(temp, { recursive: true, force: true })
}
