// Plan in an unprivileged checkout. Never give npm a target's config, scripts or lockfile.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'

const registry = 'https://registry.npmjs.org/'
const alias = 'npm:@kiemlabs/kiem@'
const providers = ['cloudflare', 'markdown', 'netlify', 'node', 'tailwind', 'vercel']
const json = value => JSON.stringify(value, null, 2) + '\n'

// Same release channels as release.mjs. A bare alpha precedes alpha.0 and stable comes last.
function parts(version) {
  const match = typeof version === 'string' &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-alpha(?:\.(0|[1-9]\d*))?)?$/.exec(version)
  assert.ok(match, 'Expected an exact stable or alpha Kiem version')
  const [, major, minor, patch, alpha, sequence] = match
  return [major, minor, patch, alpha ? 0 : 1, sequence ?? -1].map(BigInt)
}

export function older(before, after) {
  const a = parts(before)
  const b = parts(after)
  const i = a.findIndex((value, i) => value !== b[i])
  return i !== -1 && a[i] < b[i]
}

function read(path) {
  const stat = lstatSync(path)
  assert.ok(stat.isFile() && stat.nlink === 1, 'Expected a regular file: ' + path)
  return JSON.parse(readFileSync(path, 'utf8'))
}

function folders(root) {
  assert.ok(lstatSync(root).isDirectory(), 'Expected a project directory')
  if (lstatSync(join(root, 'kiem.config.json'), { throwIfNoEntry: false })) return ['']
  assert.equal(read(join(root, 'package.json')).name, 'kiem-examples')
  return ['demos', 'integrations'].flatMap(group => {
    const dir = join(root, group)
    assert.ok(lstatSync(dir).isDirectory(), 'Expected a directory: ' + group)
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      assert.ok(!entry.isSymbolicLink(), 'Unexpected symlink in ' + group)
      if (!entry.isDirectory() || entry.name.startsWith('.')) return []
      assert.match(entry.name, /^[a-z0-9][a-z0-9-]*$/)
      return [group + '/' + entry.name]
    }).sort()
  })
}

function checkLock(lock, manifest) {
  assert.equal(lock.lockfileVersion, 3, 'Expected npm lockfile v3')
  const packages = lock.packages
  assert.equal(lock.name, manifest.name, 'Unexpected npm project')
  assert.deepEqual(packages?.['']?.devDependencies, manifest.devDependencies, 'Stale package-lock.json')
  assert.equal(packages['node_modules/kiem']?.name, '@kiemlabs/kiem', 'Expected the Kiem alias')
  for (const [path, entry] of Object.entries(packages)) {
    if (!path) continue
    assert.ok(path.startsWith('node_modules/') && !entry.link &&
      (entry.inBundle || (entry.resolved?.startsWith(registry) && entry.integrity)), 'Expected npm registry packages')
  }
  for (const [name, pin] of Object.entries(manifest.devDependencies)) {
    const entry = packages['node_modules/' + name]
    assert.equal(entry?.version, name === 'kiem' ? pin.slice(alias.length) : pin, 'Wrong lock version for ' + name)
  }
}

function update(manifest, config, version) {
  const deps = manifest.devDependencies
  assert.ok(config && typeof config === 'object' && !Array.isArray(config), 'Expected a Kiem config object')
  assert.match(manifest.name, /^[a-z0-9][a-z0-9-]*$/)
  assert.ok(deps?.kiem?.startsWith(alias), 'Expected the npm:@kiemlabs/kiem alias')
  for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'workspaces'])
    assert.ok(!Object.hasOwn(manifest, key), 'Unsupported manifest field: ' + key)
  for (const [name, pin] of Object.entries(deps)) {
    assert.ok(name === 'kiem' || providers.some(provider => name === '@kiemlabs/' + provider),
      'Unsupported example dependency: ' + name)
    assert.ok(!older(version, name === 'kiem' ? pin.slice(alias.length) : pin), 'Refusing to downgrade ' + name)
  }
  const next = { ...deps, kiem: alias + version }
  const split = !older(version, '0.0.1-alpha.9')
  for (const feature of providers) {
    const name = '@kiemlabs/' + feature
    if (Object.hasOwn(config, feature)) assert.equal(typeof config[feature], 'boolean', 'Invalid feature: ' + feature)
    if (Object.hasOwn(deps, name) || (split && config[feature] === true)) next[name] = version
  }
  return next
}

// Use the same selection rules when rehearsing unpublished archives.
export { folders as projectFolders, update as projectDependencies }

function install(cwd, home, offlineCache) {
  execFileSync('npm', [
    'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund',
    '--registry=' + registry, '--userconfig=' + join(home, 'user-empty'), '--globalconfig=' + join(home, 'global-empty'),
    ...(offlineCache ? ['--offline', '--cache=' + resolve(offlineCache)] : []),
  ], {
    cwd, env: { HOME: home, PATH: dirname(process.execPath) + ':/usr/bin:/bin' }, timeout: 120_000,
  })
}

export async function planUpdate(root, version, options = {}) {
  parts(version)
  root = resolve(root)
  const projects = folders(root)
  assert.ok(projects.length, 'No Kiem projects found')
  const changes = new Map()
  const home = mkdtempSync(join(tmpdir(), 'kiem-example-plan-'))
  try {
    for (const folder of projects) {
      const dir = join(root, folder)
      assert.ok(!lstatSync(join(dir, 'npm-shrinkwrap.json'), { throwIfNoEntry: false }), 'Unsupported npm shrinkwrap')
      const manifest = read(join(dir, 'package.json'))
      const config = read(join(dir, 'kiem.config.json'))
      const next = update(manifest, config, version)
      checkLock(read(join(dir, 'package-lock.json')), manifest)
      if (JSON.stringify(next) === JSON.stringify(manifest.devDependencies)) continue

      const cwd = mkdtempSync(join(home, 'project-'))
      const { name, version: projectVersion, engines, license } = manifest
      writeFileSync(join(cwd, 'package.json'), json({ name, version: projectVersion, license, engines, devDependencies: next }))
      await (options.install ?? install)(cwd, home, options.offlineCache)
      const lock = read(join(cwd, 'package-lock.json'))
      manifest.devDependencies = next
      checkLock(lock, manifest)
      changes.set(posix.join(folder, 'package.json'), json(manifest))
      changes.set(posix.join(folder, 'package-lock.json'), json(lock))
    }
    // A bad project or failed install must leave the entire collection untouched.
    for (const [path, content] of changes) writeFileSync(join(root, path), content)
    return { files: [...changes.keys()], projects: changes.size / 2, total: projects.length }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 4, 'Usage: node scripts/examples/plan.mjs <target-folder> <version>')
  console.log(JSON.stringify(await planUpdate(process.argv[2], process.argv[3])))
}
