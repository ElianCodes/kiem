// Exercise the actual packed commands with fresh npm state. No Kiem
// package is requested from a public registry, even if a version is missing.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { checkPackedMcp } from './mcp-client.mjs'
import { archiveName, releasePackages } from './release.mjs'

assert.equal(process.argv.length, 3, 'Usage: node scripts/release-smoke.mjs <tarball-directory>')
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const { name: framework, version, publishConfig } = json(new URL('../package.json', import.meta.url))
const channel = publishConfig?.tag ?? 'latest'
const lock = json(new URL('../package-lock.json', import.meta.url))
const folder = resolve(process.argv[2])
const releases = releasePackages().map(pkg => pkg.name)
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
  return stdout
}

function builtTailwind(client) {
  const html = readFileSync(join(client, 'index.html'), 'utf8')
  const link = html.match(/href="(\/_kiem\/tailwind-([0-9a-f]{12})\.css)"/)
  assert.ok(link, 'Missing generated Tailwind stylesheet')
  const css = readFileSync(join(client, link[1]))
  assert.equal(createHash('sha256').update(css).digest('hex').slice(0, 12), link[2])
  return css.toString()
}

// Include source, generated output, lockfiles and installed packages. A read-only
// command must leave the entire consumer untouched, even when it exits in error.
function projectDigest(root) {
  const hash = createHash('sha256')
  for (const file of readdirSync(root, { recursive: true }).sort()) {
    const path = join(root, file)
    const stat = lstatSync(path)
    hash.update(JSON.stringify([file, stat.mode, stat.size, stat.mtimeMs]))
    if (stat.isFile()) hash.update(readFileSync(path))
    if (stat.isSymbolicLink()) hash.update(readlinkSync(path))
  }
  return hash.digest('hex')
}

function markdownStatus(report, installedVersion) {
  assert.deepEqual(report.activeAdapters, [])
  assert.deepEqual(report.providers.map(p => p.feature).sort(),
    ['blog', 'cloudflare', 'docs', 'markdown', 'motion', 'netlify', 'node', 'tailwind', 'vercel'])
  const pkg = report.providers.find(p => p.feature === 'markdown')
  assert.equal(pkg.kind, 'integration')
  assert.equal(pkg.name, '@kiemlabs/markdown')
  assert.equal(pkg.enabled, true)
  assert.equal(pkg.declared, installedVersion !== null)
  assert.equal(pkg.installed, installedVersion !== null)
  assert.equal(pkg.compatible, installedVersion === version)
  assert.equal(pkg.requiredVersion, version)
  assert.equal(pkg.version, installedVersion)
}

// A genuine second tarball makes npm update the manifest, both lockfiles and
// installed files together. Never edit a release archive or spoof a cache entry.
const markdownName = '@kiemlabs/markdown'
const previous = '0.0.0'
function registerOldMarkdown() {
  const dir = mkdtempSync(join(temp, 'old-markdown-'))
  const pkg = { name: markdownName, version: previous, exports: { '.': './index.mjs', './package.json': './package.json' } }
  mkdirSync(join(dir, 'package'))
  writeFileSync(join(dir, 'package/package.json'), JSON.stringify(pkg))
  writeFileSync(join(dir, 'package/index.mjs'), 'throw Error("Incompatible package executed")')
  const archive = join(dir, 'fixture.tgz')
  execFileSync('tar', ['-czf', archive, 'package'], { cwd: dir })
  register(pkg, 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64'), archive)
}

async function packageLifecycle(root, bin, cli) {
  const project = file => join(root, file)
  const metadata = () => ['package.json', 'package-lock.json', 'kiem.config.json'].map(file => readFileSync(project(file)))
  const manifest = () => json(project('package.json')).devDependencies
  const locked = () => json(project('package-lock.json')).packages['node_modules/' + markdownName]
  const config = () => json(project('kiem.config.json'))
  const fails = code => error => error.code === 1 && JSON.parse(error.stdout).diagnostics[0].code === code
  async function preview(command, feature) {
    const before = projectDigest(root)
    const plan = await cli(command, feature, '--dry-run')
    assert.equal(plan.dryRun, true)
    assert.deepEqual(plan.changes.map(change => change.feature), [feature])
    assert.equal(projectDigest(root), before, command + ' preview wrote to the project')
  }
  async function inUse(feature) {
    const before = projectDigest(root)
    await assert.rejects(cli('remove', feature), fails('INTEGRATION_IN_USE'))
    assert.equal(projectDigest(root), before, 'Refused removal changed the project')
  }

  markdownStatus(await cli('doctor'), version)
  await preview('remove', 'markdown')
  await inUse('markdown')
  await npm(root, 'install', '--save-dev', '--save-exact', '--ignore-scripts', markdownName + '@' + previous)
  assert.equal(locked().version, previous)
  markdownStatus(await cli('list'), previous)
  await assert.rejects(cli('doctor'), fails('INCOMPATIBLE_INTEGRATION'))
  await preview('update', 'markdown')

  // An empty offline cache cannot supply the replacement. Check rollback before
  // retrying against the fixture registry with the normal, populated cache.
  const before = metadata()
  await assert.rejects(promisify(execFile)(process.execPath, [bin, 'update', 'markdown', '--json'], {
    cwd: root, timeout: 50000,
    env: { ...environment(), npm_config_cache: join(temp, 'empty-cache'), npm_config_offline: 'true' },
  }), fails('INTEGRATION_INSTALL_FAILED'))
  assert.deepEqual(metadata(), before)
  await cli('update', 'markdown')
  assert.equal(manifest()[markdownName], version)
  assert.equal(locked().integrity, packages.get(markdownName).versions[version].dist.integrity)
  markdownStatus(await cli('list'), version)
  assert.equal((await cli('build')).routes.length, 2)
  const aligned = projectDigest(root)
  assert.deepEqual((await cli('update', 'markdown')).files, [])
  assert.equal(projectDigest(root), aligned)

  // Simulate an interrupted installation with a correct manifest pin.
  rmSync(project('node_modules/' + markdownName), { recursive: true })
  await cli('update', 'markdown')
  markdownStatus(await cli('doctor'), version)
  assert.equal(readFileSync(project('src/pages/hello.md'), 'utf8'), '# Hello Kiem')
  rmSync(project('src/pages/hello.md'))
  const page = project('src/pages/index.kiem')
  const original = readFileSync(page)
  writeFileSync(page, '<article data-markdown="post" />')
  await inUse('markdown')
  writeFileSync(page, original)
  mkdirSync(project('src/styles'), { recursive: true })
  const theme = project('src/styles/tailwind.css')
  const css = '@theme { --color-keep: #246; }'
  writeFileSync(theme, css)
  await inUse('tailwind')
  await preview('remove', 'markdown')
  await cli('remove', 'markdown')
  assert.deepEqual(manifest(), { kiem: dependency, '@kiemlabs/tailwind': version })
  assert.equal(locked(), undefined)
  const removed = (await cli('list')).providers.find(pkg => pkg.feature === 'markdown')
  assert.ok(!removed.enabled && !removed.installed && !removed.declared)
  assert.equal(config().experimental.motion, true)
  const dependencies = metadata().slice(0, 2)
  await cli('remove', 'motion')
  assert.deepEqual(metadata().slice(0, 2), dependencies)
  assert.ok(!config().experimental?.motion)
  assert.equal(config().tailwind, true)
  assert.equal(config().experimental.keep, 'unchanged')
  assert.deepEqual(readFileSync(page), original)
  assert.equal(readFileSync(theme, 'utf8'), css)
  assert.equal((await cli('build')).routes.length, 1)
  console.log('PASS package inspection, offline rollback, exact upgrade, repair, protected removals and rebuild')
}

// Exercise each adapter in an independent project. The installed CLI has no
// access to sibling workspaces and the generated server runs without dev tools.
async function adapter(root, name) {
  const dist = join(root, 'dist')
  const dynamic = name === 'node' || name === 'cloudflare'
  if (dynamic) {
    mkdirSync(join(root, 'src/pages/api'))
    writeFileSync(join(root, 'src/pages/api/health.ts'), 'export function GET() { return new Response("online") }')
  } else {
    writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({
      [name]: true, redirects: [{ from: '/old', to: '/', status: 301 }],
    }))
  }
  await npm(root, 'run', 'build')
  assert.ok(existsSync(join(dist, 'client/index.html')))
  if (dynamic) {
    // Drop the installed dependencies before importing the production entry.
    rmSync(join(root, 'node_modules'), { recursive: true, force: true })
    const request = new Request('https://example.test/api/health')
    const entry = name === 'node' ? 'server/entry.mjs' : 'worker.mjs'
    if (name === 'node') assert.ok(existsSync(join(dist, 'server.mjs')))
    else assert.match(json(join(dist, 'wrangler.jsonc')).main, /worker[.]mjs$/)
    const runtime = await import(pathToFileURL(join(dist, entry)).href)
    const response = name === 'node' ? await runtime.handler(request) : await runtime.default.fetch(request, {})
    assert.equal(response.status, 200)
    assert.equal(await response.text(), 'online')
  } else if (name === 'netlify') {
    assert.match(readFileSync(join(dist, 'client/_redirects'), 'utf8'), /^\/old\/?\s+\/\s+301!?$/m)
  } else {
    const out = join(dist, '.vercel/output')
    const config = json(join(out, 'config.json'))
    assert.equal(config.version, 3)
    assert.ok(config.routes.some(route => route.src?.includes('old') && route.status === 301))
    assert.deepEqual(readFileSync(join(out, 'static/index.html')), readFileSync(join(dist, 'client/index.html')))
  }
  console.log('PASS isolated adapter output · ' + name)
}

// Run the installed CLI against the bare starter to isolate Motion from the
// counter runtime and Tailwind stylesheet in the demo project.
function motion(root, bin) {
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [bin, ...args, '--json'], {
    cwd: root, env: environment(), encoding: 'utf8', timeout: 20000,
  }))
  const client = join(root, 'dist/client')
  const build = count => {
    const cards = ['A', 'B'].map((name, i) => `<figure${i < count ? ' data-scroll="fade-up"' : ''}>${name}</figure>`)
    writeFileSync(join(root, 'src/pages/index.kiem'), cards.join('\n'))
    const [page] = run('build').routes
    const html = readFileSync(join(client, 'index.html'), 'utf8')
    assert.equal(page.jsBytes, 0)
    assert.doesNotMatch(html, /<script\b/i)
    assert.equal(html.match(/data-scroll="fade-up"/g)?.length ?? 0, count)
    return page
  }
  assert.deepEqual(build(2).stylesheets, [])
  run('add', 'motion')
  assert.equal(json(join(root, 'kiem.config.json')).experimental.motion, true)
  const two = build(2)
  const sheet = join(client, two.motion.source)
  const css = readFileSync(sheet, 'utf8')
  assert.deepEqual(two.stylesheets, [{ source: two.motion.source, bytes: Buffer.byteLength(css) }])
  assert.equal(two.motion.presets.included, 1)
  assert.equal(css.match(/@keyframes/g)?.length, 1)
  assert.match(css, /@keyframes kiem-scroll-fade-up/)
  assert.equal(run('why', '/', '--motion', '--source').routes[0].motion.css, css)
  assert.deepEqual(build(1).stylesheets, two.stylesheets)
  assert.equal(readFileSync(sheet, 'utf8'), css)
  assert.deepEqual(build(0).stylesheets, [])
  assert.ok(!existsSync(sheet), 'Unused Motion CSS survived the rebuild')
  console.log('PASS Motion opt-in, two uses share one stylesheet, last removal drops it · 0 B JS')
}

async function dev(root, check) {
  console.log('$ npm run dev -- --port 0')
  // npm starts a shell and Vite. Give this test its own process group so a
  // startup timeout or a failed assertion cannot leave a server running.
  const child = spawn('npm', ['run', 'dev', '--', '--port', '0'], {
    cwd: root, env: environment(), detached: true, stdio: ['ignore', 'pipe', 'inherit'],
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
    const get = (path, options) => fetch(new URL(path, url), { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) })
    await check(get)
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
    } else assert.ok(!manifest.dependencies?.['@clack/prompts'])
    register(manifest, 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64'), path)
  }
  registerOldMarkdown()
  // With no terminal or explicit flags, creation must stay free of subprocess side effects.
  await npm(temp, 'create', 'kiem', 'minimal-site')
  for (const name of [framework, 'create-kiem']) assert.ok(downloaded.has(name), 'npm did not download ' + name)
  const minimal = join(temp, 'minimal-site')
  assert.equal(json(join(minimal, 'package.json')).devDependencies.kiem, dependency)
  assert.ok(existsSync(join(minimal, 'src/pages/index.kiem')))
  for (const path of ['.git', 'node_modules', 'package-lock.json', 'kiem.config.json', 'src/components', 'src/pages/guide.kiem',
    'AGENTS.md', '.cursor', '.mcp.json', '.vscode', '.codex'])
    assert.ok(!existsSync(join(minimal, path)), 'Unexpected path in minimal template: ' + path)

  const createDemo = ['create', 'kiem@' + channel, 'my-site', '--', '--template', 'demo', '--add', 'tailwind,motion',
    '--agents', 'instructions,cursor,claude,vscode,codex', '--git', '--install']
  const agentPlan = JSON.parse(await npm(temp, '--silent', ...createDemo, '--dry-run', '--json'))
  assert.ok(agentPlan.dryRun && agentPlan.agents.length === 5 && !existsSync(site))
  await npm(temp, ...createDemo)
  for (const { file, content } of agentPlan.agents) assert.equal(readFileSync(join(temp, file), 'utf8'), content)
  assert.equal(readFileSync(join(site, 'AGENTS.md'), 'utf8'),
    readFileSync(new URL('../templates/agents/AGENTS.md', import.meta.url), 'utf8'))
  const url = 'https://mcp.kiem.build/mcp'
  assert.deepEqual(json(join(site, '.cursor/mcp.json')).mcpServers['kiem-docs'], { url })
  assert.deepEqual(json(join(site, '.mcp.json')).mcpServers['kiem-docs'], { type: 'http', url })
  assert.deepEqual(json(join(site, '.vscode/mcp.json')).servers['kiem-docs'], { type: 'http', url })
  assert.equal(readFileSync(join(site, '.codex/config.toml'), 'utf8'), '[mcp_servers.kiem-docs]\nurl = "' + url + '"\n')
  assert.deepEqual(json(join(site, 'package.json')).devDependencies, { kiem: dependency, '@kiemlabs/tailwind': version })
  assert.ok(existsSync(join(site, '.git/HEAD')))
  const config = json(join(site, 'kiem.config.json'))
  assert.equal(config.tailwind, true)
  assert.equal(config.experimental.motion, true)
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
  await npm(minimal, 'install', '--ignore-scripts')
  const modules = join(minimal, 'node_modules')
  for (const name of releases.slice(1)) assert.ok(!existsSync(join(modules, name)), 'Unexpected in plain install: ' + name)
  const minimalBin = join(modules, 'kiem/bin/kiem.mjs')
  await checkPackedMcp(minimalBin, minimal, version, environment())
  motion(minimal, minimalBin)
  const output = join(minimal, 'dist/client/index.html')
  const original = readFileSync(output)
  const adapters = ['node', 'cloudflare', 'netlify', 'vercel']
  const loader = join(minimal, 'src/pages/index.page.ts')
  writeFileSync(loader, 'throw new Error("Missing packages must be diagnosed before importing loaders")')
  await dev(minimal, async get => {
    for (const feature of ['tailwind', 'markdown', ...adapters]) {
      writeFileSync(join(minimal, 'kiem.config.json'), JSON.stringify({ [feature]: true }))
      const page = await get('/', { headers: { Accept: 'application/json' } })
      assert.equal(page.status, 500)
      const [diagnostic] = (await page.json()).diagnostics
      assert.equal(diagnostic.code, 'MISSING_INTEGRATION')
      assert.ok(diagnostic.hint.includes('kiem add ' + feature))
      for (const command of ['doctor', 'check', 'build']) {
        await assert.rejects(promisify(execFile)(process.execPath, [minimalBin, command, '--json'],
          { cwd: minimal, env: environment(), timeout: 20000 }), error => {
          const [diagnostic] = JSON.parse(error.stdout).diagnostics
          return error.code === 1 && diagnostic.code === 'MISSING_INTEGRATION' &&
            diagnostic.file === 'kiem.config.json' && diagnostic.hint.includes('kiem add ' + feature)
        })
      }
      assert.ok(!existsSync(join(modules, '@kiemlabs', feature)))
      assert.deepEqual(readFileSync(output), original)
    }
  })
  rmSync(loader)
  for (const name of releases.slice(1, -1)) {
    const feature = name.split('/').at(-1)
    const project = 'integration-' + feature
    const consumer = join(temp, project)
    execFileSync(process.execPath, [minimalBin, 'create', project, '--add', feature, '--no-install', '--json'],
      { cwd: temp, env: environment(), timeout: 20000 })
    assert.deepEqual(json(join(consumer, 'package.json')).devDependencies, { kiem: dependency, [name]: version })
    assert.equal(json(join(consumer, 'kiem.config.json'))[feature], true)
    assert.ok(!existsSync(join(consumer, 'node_modules')))
    await npm(consumer, 'install', '--ignore-scripts')
    const entry = json(join(consumer, 'package-lock.json')).packages['node_modules/' + name]
    assert.equal(entry.integrity, packages.get(name).versions[version].dist.integrity)
    assert.ok(downloaded.has(name), 'Missing packed integration ' + name)
    execFileSync(process.execPath, ['--input-type=module', '-e', 'await import(process.argv[1])', name],
      { cwd: consumer, env: environment() })
    if (adapters.includes(feature)) await adapter(consumer, feature)
  }
  // Rehearse a legacy project with flags and no dependencies yet.
  const cli = (...args) => promisify(execFile)(process.execPath, [minimalBin, ...args, '--json'],
    { cwd: minimal, env: environment(), timeout: 50000 }).then(result => JSON.parse(result.stdout))
  const legacy = '{ "markdown": true, "tailwind": true, "experimental": { "motion": true, "keep": "unchanged" } }'
  writeFileSync(join(minimal, 'kiem.config.json'), legacy)
  const beforeInspection = projectDigest(minimal)
  markdownStatus(await cli('list'), null)
  await assert.rejects(cli('doctor'), error => {
    const report = JSON.parse(error.stdout)
    markdownStatus(report, null)
    return error.code === 1 && report.diagnostics[0].code === 'MISSING_INTEGRATION'
  })
  assert.equal(projectDigest(minimal), beforeInspection)
  const preview = await cli('add', 'tailwind', 'markdown', '--dry-run')
  assert.deepEqual(preview.installPackages, ['@kiemlabs/tailwind@' + version, '@kiemlabs/markdown@' + version])
  assert.deepEqual(json(join(minimal, 'package.json')).devDependencies, { kiem: dependency })
  await cli('add', 'tailwind', 'markdown')
  assert.equal(readFileSync(join(minimal, 'kiem.config.json'), 'utf8'), legacy)
  assert.deepEqual(json(join(minimal, 'package.json')).devDependencies, {
    kiem: dependency, '@kiemlabs/tailwind': version, '@kiemlabs/markdown': version,
  })
  assert.deepEqual((await cli('add', 'tailwind', 'markdown')).files, [])
  writeFileSync(join(minimal, 'src/pages/hello.md'), '# Hello Kiem')
  writeFileSync(join(minimal, 'src/pages/index.kiem'), '<h1 class="font-bold">Hello</h1>')
  assert.equal((await cli('build')).routes.length, 2)
  assert.match(builtTailwind(join(minimal, 'dist/client')), /\.font-bold/)
  assert.match(readFileSync(join(minimal, 'dist/client/hello/index.html'), 'utf8'), /Hello Kiem/)
  await packageLifecycle(minimal, minimalBin, cli)
  await dev(site, async get => {
    const home = await get('/')
    assert.equal(home.status, 200)
    const html = await home.text()
    assert.ok(html.includes('/@vite/client') && html.includes('data-on-click="count++"'))
    const css = await get('/_kiem/tailwind.css')
    assert.equal(css.status, 200)
    assert.equal(css.headers.get('cache-control'), 'no-store')
    assert.equal((await get('/guide/')).status, 404)
    console.log('PASS dev counter and Tailwind, no local guide')
  })
  await npm(site, 'run', 'check')
  await npm(site, 'run', 'build')
  const client = join(site, 'dist/client')
  const html = readFileSync(join(client, 'index.html'), 'utf8')
  assert.ok(html.includes(`<meta name="generator" content="Kiem v${version}">`))
  assert.match(html, /data-on-click="count\+\+"/)
  assert.doesNotMatch(html, /\/_kiem\/motion-/)
  const script = html.match(/src="(\/_kiem\/client-[\w-]+\.js)"/)?.[1]
  assert.ok(script && readFileSync(join(client, script)).length, 'Missing counter runtime')
  for (const href of ['https://kiem.build/guide/', 'https://kiem.build/docs/cli/'])
    assert.ok(html.includes('href="' + href + '"'), 'Missing link to ' + href)
  assert.ok(!existsSync(join(client, 'guide')))
  assert.ok(readFileSync(join(client, 'style.css')).length)
  assert.ok(builtTailwind(client).length)
  console.log('PASS isolated npm install and production build · Kiem ' + version)
} finally {
  server.close()
  server.closeAllConnections()
  rmSync(temp, { recursive: true, force: true })
}
