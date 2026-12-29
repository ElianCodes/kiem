// Run after release:pack. Compare the same static route with and without
// optional features. Each install lives outside the checkout and uses its
// own npm lock, seeded with the same third-party versions as the release.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { release, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { archiveName } from './release.mjs'

const folder = resolve(process.argv[2] ?? '.kiem/artifacts')
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const { name, version } = json(new URL('../package.json', import.meta.url))
const lock = json(new URL('../package-lock.json', import.meta.url))
const pinned = Object.fromEntries(Object.entries(lock.packages).filter(([path, pkg]) =>
  path.startsWith('node_modules/') && pkg.integrity && pkg.resolved?.startsWith('https://registry.npmjs.org/')))
const integrities = new Set(Object.values(pinned).map(pkg => pkg.integrity))
const features = ['tailwind', 'markdown', 'cloudflare']
const temp = mkdtempSync(join(tmpdir(), 'kiem-measure-'))

// Count regular files in the actual install. Ignore npm's hidden lockfile,
// symlinks and foreign-platform optional packages present only in the lock.
function footprint(modules) {
  let installedBytes = 0
  const nativeBinaries = []
  function visit(path) {
    for (const file of readdirSync(join(modules, path), { withFileTypes: true })) {
      const key = path ? path + '/' + file.name : file.name
      if (file.isDirectory()) visit(key)
      if (!file.isFile() || key === '.package-lock.json') continue
      const bytes = lstatSync(join(modules, key)).size
      installedBytes += bytes
      if (/\.(node|so|dll|dylib)$/.test(key)) nativeBinaries.push({ path: key, bytes })
    }
  }
  visit('')
  nativeBinaries.sort((a, b) => a.path.localeCompare(b.path))
  return { installedBytes, nativeBinaries }
}

function measure(full) {
  const cwd = join(temp, full ? 'full' : 'plain')
  const pages = join(cwd, 'src/pages')
  mkdirSync(pages, { recursive: true })
  const run = (command, args) => execFileSync(command, args, { cwd, encoding: 'utf8', timeout: 120000 })
  const write = (file, value) => writeFileSync(join(cwd, file), JSON.stringify(value))
  const devDependencies = {}
  const tarballs = []
  for (const pkg of [name, ...(full ? features.map(feature => '@kiemlabs/' + feature) : [])]) {
    const file = archiveName(pkg, version)
    const path = join(folder, file)
    // Until a feature is extracted, activation uses the bundled implementation.
    if (pkg !== name && !existsSync(path)) continue
    const bytes = readFileSync(path)
    devDependencies[pkg === name ? 'kiem' : pkg] = pathToFileURL(path).href
    tarballs.push({ file, bytes: bytes.length, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') })
  }
  write('package.json', { private: true, type: 'module', devDependencies })
  write('package-lock.json', { lockfileVersion: lock.lockfileVersion, packages: { '': {}, ...pinned } })
  run('npm', ['install', '--ignore-scripts', '--no-fund', '--no-audit', '--include=dev', '--include=optional', '--prefer-offline'])
  const modules = join(cwd, 'node_modules')
  const installed = json(join(cwd, 'package-lock.json')).packages
  let packageCount = 0
  for (const [path, pkg] of Object.entries(installed)) {
    if (!path || !existsSync(join(cwd, path, 'package.json'))) continue
    packageCount++
    if (pkg.inBundle) continue
    assert.ok(integrities.has(pkg.integrity) || tarballs.some(t => t.integrity === pkg.integrity),
      'Unexpected dependency outside the release lock: ' + path)
  }
  const metrics = footprint(modules)
  const core = join(modules, 'kiem')
  const manifest = json(join(core, 'package.json'))
  assert.equal(manifest.name, name)
  assert.equal(manifest.version, version)
  assert.equal(installed['node_modules/kiem'].integrity, tarballs[0].integrity)
  const heading = '<h1 class="font-bold">Timetable</h1>'
  if (full) {
    write('kiem.config.json', Object.fromEntries(features.map(key => [key, true])))
    writeFileSync(join(pages, 'index.md'), heading)
  } else writeFileSync(join(pages, 'index.kiem'), '<main>' + heading + '</main>')
  const { routes } = JSON.parse(run(process.execPath, [join(core, 'bin/kiem.mjs'), 'build', '--json']))
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, '/')
  assert.equal(routes[0].unmeasuredScripts, false)
  assert.equal(existsSync(join(cwd, 'dist/wrangler.jsonc')), full)
  assert.equal(routes[0].stylesheets.length, full ? 1 : 0)
  const client = join(cwd, 'dist/client')
  assert.match(readFileSync(join(client, 'index.html'), 'utf8'), /Timetable/)
  if (full) assert.match(readFileSync(join(client, routes[0].stylesheets[0].source), 'utf8'), /\.font-bold/)
  return { tarballs, packageCount, ...metrics, directBrowserJsBytes: routes[0].jsBytes }
}

try {
  const environment = {
    node: process.version, npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(),
    platform: process.platform, osRelease: release(), arch: process.arch,
  }
  console.log(JSON.stringify({ version, environment, plain: measure(false), full: measure(true) }, null, 2))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
