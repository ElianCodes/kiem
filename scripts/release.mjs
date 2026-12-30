import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const root = fileURLToPath(new URL('../', import.meta.url))
const registry = 'https://registry.npmjs.org/'
const generator = 'packages/create-kiem'
const badges = ['starter/src/pages/index.kiem', 'starter/src/pages/guide.kiem', 'site/src/components/SiteHeader.kiem']
const docs = 'site/src/content/docs/'
const tutorial = 'starter/src/content/guide.md'
const guides = ['README.md', generator + '/README.md', 'site/src/pages/index.kiem']
// Explicit allowlist in publication order. A workspace is never implicitly public.
export function releasePackages(dir = root, historical = false) {
  const path = join(dir, 'scripts/release-packages.json')
  if (historical && !existsSync(path)) return [
    { name: '@kiemlabs/kiem', path: '' }, { name: 'create-kiem', path: generator },
  ]
  const entries = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(entries[0].name, '@kiemlabs/kiem')
  assert.equal(entries[0].path, '')
  assert.equal(entries.at(-1).name, 'create-kiem')
  assert.equal(entries.at(-1).path, generator)
  const names = new Set()
  for (const entry of entries) {
    assert.ok(!names.has(entry.name), 'Duplicate release package ' + entry.name)
    names.add(entry.name)
    if (entry !== entries.at(-1)) assert.match(entry.name, /^@kiemlabs\/[a-z][a-z0-9-]*$/)
    if (entry !== entries[0]) assert.equal(entry.path, 'packages/' + entry.name.split('/').at(-1))
    assert.ok(Array.isArray(entry.files) && entry.files.length, 'Missing package file list for ' + entry.name)
  }
  return entries
}

const dependency = (name, version) => 'npm:' + name + '@' + version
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

// Validate the release before writing. VS Code has a separate version.
export function versionFiles(dir, bump = 'current', { historical = false } = {}) {
  const read = path => readFileSync(join(dir, path), 'utf8')
  const json = path => JSON.parse(read(path))
  const framework = json('package.json')
  const entries = releasePackages(dir, historical)
  const lock = json('package-lock.json')
  const old = framework.version
  const version = nextVersion(old, bump)
  const tag = channel(version)
  // Only reconstruction of a pre-transfer bot proposal can use the former scope.
  const legacy = historical && framework.name === '@eliancodes/kiem'
  const scope = legacy ? '@eliancodes/kiem' : entries[0].name
  const edits = new Map()
  assert.equal(lock.version, old, 'Out-of-sync package-lock.json')
  lock.version = version
  for (const entry of entries) {
    const { path } = entry
    const file = path ? path + '/package.json' : 'package.json'
    const pkg = path ? json(file) : framework
    const locked = lock.packages[path]
    if (path) assert.ok(framework.workspaces.includes(path), 'Missing workspace ' + path)
    assert.equal(pkg.name, path ? entry.name : scope)
    assert.equal(pkg.version, old, pkg.name + ' version mismatch')
    assert.equal(locked?.version, old, 'Out-of-sync package-lock.json for ' + pkg.name)
    assert.ok(!pkg.private, pkg.name + ' is private')
    assert.equal(pkg.publishConfig.registry, registry)
    assert.equal(pkg.publishConfig.access, 'public')
    assert.equal(pkg.publishConfig.tag, channel(old))
    pkg.publishConfig.tag = tag
    for (const record of [pkg, locked]) {
      record.version = version
      if (path === generator) {
        assert.equal(record.dependencies.kiem, dependency(scope, old), 'create-kiem must pin the matching kiem version')
        record.dependencies.kiem = dependency(scope, version)
      }
      for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
        for (const { name } of entries) {
          if (!Object.hasOwn(record[field] ?? {}, name)) continue
          assert.equal(record[field][name], old, pkg.name + ' must pin ' + name)
          record[field][name] = version
        }
      }
    }
    edits.set(file, JSON.stringify(pkg, null, 2) + '\n')
  }
  edits.set('package-lock.json', JSON.stringify(lock, null, 2) + '\n')
  for (const path of badges) {
    const source = read(path)
    const badge = value => '<span class="version">' + value + '</span>'
    assert.ok(source.includes(badge(old)), 'Unexpected version badge in ' + path)
    edits.set(path, source.replace(badge(old), badge(version)))
  }
  // Reconstruct pre-Markdown proposals with the exact source list on their
  // parent commit. Never fall back to the old files for a new proposal.
  const beforeMarkdown = historical && !existsSync(join(dir, tutorial))
  const installs = beforeMarkdown
    ? [...guides, 'starter/src/components/Guide.kiem', 'site/src/shared/reference.ts']
    : [...guides, tutorial, docs + 'getting-started.md', docs + 'cli.md']
  const lookups = beforeMarkdown ? [] : [docs + 'runtimes.md', docs + 'troubleshooting.md']
  for (const path of [...installs, ...lookups]) {
    const source = read(path)
    const command = 'kiem@' + channel(old)
    if (installs.includes(path))
      assert.ok(source.includes('npm create kiem my-site') || (historical && source.includes(command)),
        'Missing install command in ' + path)
    else assert.ok(source.includes('create-' + command), 'Missing installer tag in ' + path)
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
  const entries = releasePackages()
  for (const { path } of entries)
    assert.deepEqual(readFileSync(join(root, path, 'LICENSE')), readFileSync(join(root, 'LICENSE')),
      'The npm packages must ship the same LICENSE')
  mkdirSync(join(root, '.kiem/artifacts'), { recursive: true })
  const results = JSON.parse(execFileSync('npm', [
    'pack', '--json', '--ignore-scripts', '--cache', '.kiem/npm-cache', '--pack-destination', '.kiem/artifacts',
    ...entries.map(entry => entry.path ? './' + entry.path : '.'),
  ], { cwd: root, encoding: 'utf8' }))
  assert.equal(results.length, entries.length)
  for (const { name, files } of entries) {
    const result = results.find(pkg => pkg.name === name)
    assert.equal(result?.version, version, 'Missing or mismatched package ' + name)
    assert.equal(result.filename, archiveName(name, version))
    const paths = result.files.map(file => file.path)
    const required = ['package.json', 'README.md', 'LICENSE', ...files]
    for (const path of required)
      assert.ok(paths.includes(path), 'Missing ' + name + '/' + path)
    for (const path of paths) {
      const compiled = name === entries[0].name && /^lib\/[\w-]+\.(js|d\.ts)$/.test(path)
      assert.ok(required.includes(path) || compiled, 'Unexpected package file ' + path)
    }
    console.log(result.filename, result.integrity)
  }
}

class TransientLookupError extends Error {}

async function registryMetadata(name, request = fetch) {
  // Avoid reusing the CDN response from before the upload, including on a job retry.
  const url = registry + name.replace('/', '%2f') + '?check=' + Date.now()
  let metadata
  try {
    const response = await request(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    if (response.status === 404) return null
    if (response.status === 408 || response.status === 429 || response.status >= 500)
      throw new TransientLookupError('HTTP ' + response.status)
    assert.ok(response.ok, 'npm lookup failed for ' + name + ' (HTTP ' + response.status + ')')
    metadata = await response.json()
  } catch (error) {
    if (error.name === 'TimeoutError' || error instanceof TypeError)
      throw new TransientLookupError(error.message, { cause: error })
    throw error
  }
  assert.equal(metadata.name, name)
  assert.ok(metadata.versions, 'npm returned no versions for ' + name)
  return metadata
}

export async function published(name, version, ref = version, request = fetch) {
  const metadata = await registryMetadata(name, request)
  if (!metadata) return null
  if (ref !== version && metadata['dist-tags']?.[ref] !== version) return null
  const pkg = metadata.versions[version]
  if (!pkg) return null
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, version)
  assert.ok(pkg.dist?.integrity, 'npm returned no integrity for ' + name)
  return pkg.dist.integrity
}

function waitForRegistry(ms, target, reason) {
  console.log('Checking ' + target + ': ' + reason + '. Retrying in ' + Math.ceil(ms / 1000) + 's.')
  return sleep(ms)
}

// Check every immutable version before any upload. An interrupted
// upload can be retried from the same commit without republishing the first.
export async function publishPackages(packages, lookup, publish, wait = waitForRegistry, promote, activate) {
  // Keep six minutes per missing version/tag. Allow for three slow candidate
  // batches plus tag propagation, reserving five minutes for setup and writes.
  let remaining = 20 * 60_000
  async function check(pkg, ref) {
    const target = pkg.name + '@' + (ref ?? pkg.version)
    const reserve = Math.max(0, remaining - 6 * 60_000)
    for (let delay = 3000; ; delay = Math.min(20_000, delay * 2)) {
      const start = Date.now()
      let reason = 'not visible yet'
      try {
        const integrity = await lookup(pkg.name, pkg.version, ref)
        if (integrity !== null) {
          assert.equal(integrity, pkg.integrity, target + ' already exists with different contents')
          return true
        }
        // Only a successful preflight read can mark a package for upload.
        if (ref === undefined) return false
      } catch (error) {
        if (!(error instanceof TransientLookupError)) throw error
        reason = error.message
      }
      remaining -= Date.now() - start
      if (remaining <= reserve) throw new Error('Cannot verify ' + target + ': ' + reason + '. Retry the failed release job.')
      const pause = Math.min(remaining - reserve, delay)
      await wait(pause, target, reason)
      remaining -= pause
    }
  }
  assert.ok(packages.length && packages.every(pkg => pkg.version === packages[0].version),
    'All packages must share one release version')
  const pending = new Set()
  for (const pkg of packages) {
    if (!await check(pkg)) pending.add(pkg)
    else console.log('Already verified ' + pkg.name + '@' + pkg.version + ', skipping upload.')
  }
  // The six independent integrations can propagate together. Keep npm writes
  // serial and preserve the framework and installer verification barriers,
  // even when a retry skips either of those packages.
  const groups = packages.length === 1 ? [packages]
    : [[packages[0]], packages.slice(1, -1), [packages.at(-1)]]
  for (const group of groups) {
    const uploads = group.filter(pkg => pending.has(pkg))
    for (const pkg of uploads) await publish(pkg)
    for (const pkg of uploads) await check(pkg, pkg.version)
  }
  // The candidate tag is public, but neither install channel moves until
  // every immutable version has been verified. Re-run safely after interruption.
  for (const pkg of packages) {
    const tag = channel(pkg.version)
    if (activate) await activate(pkg, tag)
    await check(pkg, tag)
  }
  // Promote the installer last, after its exact framework dependency is available.
  if (promote) {
    for (const pkg of packages) {
      if (channel(pkg.version) === 'alpha' && await promote(pkg)) await check(pkg, 'latest')
    }
  }
}

// A late retry must never point a release channel at an older version.
export async function activateCandidate({ name, version, integrity }, tag, addTag, request = fetch) {
  assert.equal(tag, channel(version))
  const data = await registryMetadata(name, request)
  assert.equal(data?.versions[version]?.dist?.integrity, integrity, 'Unverified archive for ' + name)
  const current = data['dist-tags']?.[tag]
  if (current === version) return
  assert.equal(data['dist-tags']?.candidate, version, 'The candidate tag moved on ' + name)
  if (current) {
    const parts = value => {
      const match = /^(\d+)\.(\d+)\.(\d+)(?:-alpha(?:\.(\d+))?)?$/.exec(value)
      assert.ok(match, 'Unexpected version ' + value)
      return [...match.slice(1, 4).map(BigInt), value.includes('-') ? 0n : 1n, BigInt(match[4] ?? -1)]
    }
    const before = parts(current)
    const after = parts(version)
    const i = before.findIndex((value, index) => value !== after[index])
    assert.ok(i >= 0 && before[i] < after[i], 'Refusing to downgrade ' + name + '@' + tag)
  }
  await addTag(name + '@' + version, tag)
}

// Until the first stable release, plain npm create should install the current alpha.
// Check the public package history on each attempt, including job reruns.
export async function promoteAlpha({ name, version, integrity }, addTag, request = fetch) {
  const data = await registryMetadata(name, request)
  assert.ok(data, 'Missing package ' + name)
  assert.equal(data.versions[version]?.dist?.integrity, integrity, 'Unverified archive for ' + name)
  assert.equal(data['dist-tags']?.alpha, version, 'The alpha tag moved during publication')
  if (Object.keys(data.versions).some(v => /^\d+\.\d+\.\d+$/.test(v))) return false
  const latest = data['dist-tags'].latest
  if (latest === version) return true
  if (latest) {
    const alpha = /^(\d+\.\d+\.\d+)-alpha(?:\.(0|[1-9]\d*))?$/
    const next = alpha.exec(version)
    const prior = alpha.exec(latest)
    assert.ok(next && prior && prior[1] === next[1] && BigInt(prior[2] ?? 0) < BigInt(next[2] ?? 0),
      'Refusing to overwrite an unexpected latest tag on ' + name)
  }
  await addTag(name + '@' + version)
  return true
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
    assert.equal(process.env.GITHUB_REPOSITORY, 'Kiemlabs/kiem')
    assert.equal(process.env.GITHUB_REF, 'refs/heads/main', 'Publish from main in GitHub Actions')
    assert.equal(arg, version, 'Confirm the exact version being released')
    const packages = releasePackages().map(({ name }) => {
      const file = archive(name, version)
      const integrity = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')
      return { name, version, file, integrity }
    })
    const addTag = (spec, target) => execFileSync('npm', ['dist-tag', 'add', spec, target, '--registry', registry],
      { stdio: 'inherit', cwd: root })
    await publishPackages(packages, published, pkg => {
      execFileSync('npm', ['publish', pkg.file, '--ignore-scripts', '--access', 'public',
        '--registry', registry, '--tag', 'candidate'], { stdio: 'inherit', cwd: root })
    }, waitForRegistry, pkg => promoteAlpha(pkg, spec => addTag(spec, 'latest')),
      (pkg, target) => activateCandidate(pkg, target, addTag))
  } else throw new Error('Expected version, pack or publish')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(...process.argv.slice(2))
