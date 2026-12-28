import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const root = fileURLToPath(new URL('../', import.meta.url))
const registry = 'https://registry.npmjs.org/'
const generator = 'packages/create-kiem'
const badges = ['starter/src/pages/index.kiem', 'starter/src/pages/guide.kiem', 'site/src/components/SiteHeader.kiem']
const guides = ['README.md', generator + '/README.md', 'starter/src/components/Guide.kiem',
  'site/src/pages/index.kiem', 'site/src/shared/reference.ts']
const names = ['@eliancodes/kiem', 'create-kiem']
const dependency = version => 'npm:' + names[0] + '@' + version
export const archiveName = (name, version) => name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz'

export function nextVersion(version, bump) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-alpha(?:\.(0|[1-9]\d*))?)?$/.exec(version)
  assert.ok(match, 'Expected a stable version or X.Y.Z-alpha[.N]')
  const [, major, minor, patch, alpha, sequence] = match
  const core = [major, minor, patch].join('.')
  const increment = n => String(BigInt(n) + 1n)
  switch (bump) {
    case 'current': return version
    case 'alpha': return alpha ? core + '-alpha.' + increment(sequence ?? 0)
      : [major, minor, increment(patch)].join('.') + '-alpha'
    case 'stable':
      assert.ok(alpha, 'Only an alpha can be promoted to stable')
      return core
    case 'patch': return [major, minor, increment(patch)].join('.')
    case 'minor': return [major, increment(minor), 0].join('.')
    case 'major': return increment(major) + '.0.0'
    default: throw new Error('Choose current, alpha, stable, patch, minor or major')
  }
}

const channel = version => version.includes('-') ? 'alpha' : 'latest'

// Validate the whole release before touching any file. Only the two public
// npm packages share a version. The extension has its own VS Code version.
export function versionFiles(dir, bump = 'current') {
  const read = path => readFileSync(join(dir, path), 'utf8')
  const json = path => JSON.parse(read(path))
  const framework = json('package.json')
  const create = json(generator + '/package.json')
  const lock = json('package-lock.json')
  const old = framework.version
  const version = nextVersion(old, bump)
  const tag = channel(version)
  const edits = new Map()
  for (const [i, pkg] of [framework, create].entries()) {
    assert.equal(pkg.name, names[i])
    assert.equal(pkg.version, old, pkg.name + ' version mismatch')
    assert.ok(!pkg.private, pkg.name + ' is private')
    assert.equal(pkg.publishConfig.registry, registry)
    assert.equal(pkg.publishConfig.access, 'public')
    assert.equal(pkg.publishConfig.tag, channel(old))
    pkg.publishConfig.tag = tag
  }
  for (const pkg of [framework, create, lock, lock.packages[''], lock.packages[generator]]) {
    assert.equal(pkg.version, old, 'Out-of-sync package-lock.json')
    pkg.version = version
  }
  for (const pkg of [create, lock.packages[generator]]) {
    assert.equal(pkg.dependencies.kiem, dependency(old), 'create-kiem must pin the matching kiem version')
    pkg.dependencies.kiem = dependency(version)
  }
  for (const [path, pkg] of [['package.json', framework], [generator + '/package.json', create], ['package-lock.json', lock]])
    edits.set(path, JSON.stringify(pkg, null, 2) + '\n')
  for (const path of badges) {
    const source = read(path)
    const badge = value => '<span class="version">' + value + '</span>'
    assert.ok(source.includes(badge(old)), 'Unexpected version badge in ' + path)
    edits.set(path, source.replace(badge(old), badge(version)))
  }
  for (const path of guides) {
    const source = read(path)
    const command = 'kiem@' + channel(old)
    assert.ok(source.includes(command), 'Missing install command in ' + path)
    edits.set(path, source.replaceAll(command, 'kiem@' + tag))
  }
  if (version !== old) {
    for (const [path, content] of edits)
      if (content !== read(path)) writeFileSync(join(dir, path), content)
  }
  return { version, tag }
}

function archive(name, version) {
  return join(root, '.kiem/artifacts', archiveName(name, version))
}

function pack({ version }) {
  mkdirSync(join(root, '.kiem/artifacts'), { recursive: true })
  const results = JSON.parse(execFileSync('npm', [
    'pack', '--json', '--ignore-scripts', '--cache', '.kiem/npm-cache', '--pack-destination', '.kiem/artifacts', '.', './' + generator,
  ], { cwd: root, encoding: 'utf8' }))
  assert.equal(results.length, names.length)
  for (const name of names) {
    const result = results.find(pkg => pkg.name === name)
    assert.equal(result.version, version)
    assert.equal(result.filename, archiveName(name, version))
    const paths = result.files.map(file => file.path)
    const required = ['package.json', 'README.md']
    if (name === names[0]) {
      required.push('bin/kiem.mjs', 'bin/kiem-lsp.mjs', 'lib/cli.js', 'lib/lsp.js', 'lib/route.d.ts',
        'templates/minimal/src/pages/index.kiem', 'templates/demo/src/pages/index.kiem',
        'templates/demo/src/components/Counter.kiem', 'templates/demo/public/style.css', 'diagnostics.schema.json')
    } else required.push('index.mjs')
    for (const path of required)
      assert.ok(paths.includes(path), 'Missing ' + name + '/' + path)
    for (const path of paths) {
      const compiled = name === names[0] && /^lib\/[\w-]+\.(js|d\.ts)$/.test(path)
      assert.ok(required.includes(path) || compiled, 'Unexpected package file ' + path)
    }
    console.log(result.filename, result.integrity)
  }
}

export async function published(name, version, ref = version, request = fetch) {
  const response = await request(registry + name.replace('/', '%2f'), { signal: AbortSignal.timeout(15000) })
  if (response.status === 404) return null
  assert.ok(response.ok, 'npm lookup failed for ' + name + ' (HTTP ' + response.status + ')')
  const metadata = await response.json()
  assert.equal(metadata.name, name)
  if (ref !== version && metadata['dist-tags']?.[ref] !== version) return null
  const pkg = metadata.versions?.[version]
  if (!pkg) return null
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, version)
  assert.ok(pkg.dist?.integrity, 'npm returned no integrity for ' + name)
  return pkg.dist.integrity
}

// Check both immutable versions before publishing either. A failed second
// upload can be retried from the same commit without republishing the first.
export async function publishPair(packages, lookup, publish, wait = sleep) {
  const pending = []
  for (const pkg of packages) {
    const existing = await lookup(pkg.name, pkg.version)
    if (existing === null) pending.push(pkg)
    else assert.equal(existing, pkg.integrity, pkg.name + ' already exists with different contents')
  }
  async function verify(pkg, ref) {
    let integrity
    for (let attempt = 0; attempt < 8; attempt++) {
      if (attempt) await wait(3000)
      integrity = await lookup(pkg.name, pkg.version, ref)
      if (integrity !== null) break
    }
    assert.equal(integrity, pkg.integrity, 'Cannot verify ' + pkg.name + '@' + ref)
  }
  for (const pkg of pending) {
    await publish(pkg)
    await verify(pkg, pkg.version)
  }
  // An immutable version alone does not make npm create kiem@alpha work.
  for (const pkg of packages) await verify(pkg, channel(pkg.version))
}

async function run(command, arg) {
  const { version, tag } = versionFiles(root, command === 'version' ? arg : 'current')
  console.log('Kiem ' + version + ' · npm ' + tag)
  if (command === 'version') {
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, 'version=' + version + '\ntag=' + tag + '\n')
  } else if (command === 'pack') {
    pack({ version })
  } else if (command === 'publish') {
    assert.equal(process.env.GITHUB_REPOSITORY, 'ElianCodes/kiem')
    assert.equal(process.env.GITHUB_REF, 'refs/heads/main', 'Publish from main in GitHub Actions')
    assert.equal(arg, version, 'Confirm the exact version being released')
    const packages = names.map(name => {
      const file = archive(name, version)
      const integrity = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')
      return { name, version, file, integrity }
    })
    await publishPair(packages, published, pkg => {
      execFileSync('npm', ['publish', pkg.file, '--ignore-scripts', '--access', 'public',
        '--registry', registry, '--tag', tag], { stdio: 'inherit', cwd: root })
    })
  } else throw new Error('Expected version, pack or publish')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(...process.argv.slice(2))
