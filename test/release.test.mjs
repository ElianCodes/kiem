import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { activateCandidate, archiveName, nextVersion, promoteAlpha, published, publishPackages, releasePackages, versionFiles } from '../scripts/release.mjs'

test('versions distinguish a fresh alpha, another alpha and a stable release', () => {
  assert.equal(nextVersion('0.0.1-alpha', 'current'), '0.0.1-alpha')
  assert.equal(nextVersion('0.0.1-alpha', 'alpha'), '0.0.1-alpha.1')
  assert.equal(nextVersion('0.0.1-alpha.9', 'alpha'), '0.0.1-alpha.10')
  assert.equal(nextVersion('0.0.1-alpha.10', 'stable'), '0.0.1')
  assert.equal(nextVersion('0.0.1', 'alpha'), '0.0.2-alpha')
  assert.equal(nextVersion('1.2.3', 'patch'), '1.2.4')
  assert.equal(nextVersion('1.2.3', 'minor'), '1.3.0')
  assert.equal(nextVersion('1.2.3', 'major'), '2.0.0')
  assert.throws(() => nextVersion('1.2.3', 'stable'))
  assert.throws(() => nextVersion('1.2.3', 'latest'))
  for (const invalid of ['01.2.3', '1.0.0-rc', '0.0.1-alpha.03', '1.2.3\nfoo=bar'])
    assert.throws(() => nextVersion(invalid, 'alpha'))
})

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'kiem-version-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const badges = ['starter/src/pages/index.kiem', 'starter/src/pages/guide.kiem', 'site/src/components/SiteHeader.kiem']
  const guides = ['README.md', 'packages/create-kiem/README.md', 'starter/src/content/guide.md',
    'site/src/pages/index.kiem', 'site/src/content/docs/getting-started.md', 'site/src/content/docs/cli.md']
  const lookups = ['site/src/content/docs/runtimes.md', 'site/src/content/docs/troubleshooting.md']
  const optional = releasePackages().slice(1, -1).map(pkg => pkg.path + '/package.json')
  for (const file of ['scripts/release-packages.json', ...optional,
    'package.json', 'packages/create-kiem/package.json', 'package-lock.json', ...badges, ...guides, ...lookups]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    copyFileSync(new URL('../' + file, import.meta.url), join(dir, file))
  }
  const read = path => readFileSync(join(dir, path), 'utf8')
  return { dir, read, json: path => JSON.parse(read(path)), badges, guides, lookups }
}

test('the release PR updates all public manifests, the lock, badges and all installation examples together', t => {
  const { dir, read, json, badges, guides, lookups } = fixture(t)
  let previous = json('package.json').version
  for (const bump of ['alpha', 'stable', 'alpha']) {
    const { version, tag } = versionFiles(dir, bump)
    assert.equal(version, nextVersion(previous, bump))
    assert.equal(tag, bump === 'stable' ? 'latest' : 'alpha')
    const lock = json('package-lock.json')
    const generator = json('packages/create-kiem/package.json')
    assert.equal(lock.version, version)
    for (const { name, path } of releasePackages(dir)) {
      const pkg = json(path ? path + '/package.json' : 'package.json')
      assert.equal(pkg.name, name)
      assert.equal(pkg.version, version)
      assert.equal(pkg.publishConfig.tag, tag)
      assert.equal(lock.packages[path].version, version)
    }
    for (const pkg of [generator, lock.packages['packages/create-kiem']])
      assert.equal(pkg.dependencies.kiem, 'npm:@kiemlabs/kiem@' + version)
    assert.equal(lock.packages['apps/playground'].devDependencies.kiem, 'file:../..')
    assert.equal(lock.packages.site.devDependencies.kiem, 'file:..')
    for (const path of badges) assert.ok(read(path).includes('>' + version + '</span>'))
    for (const path of guides) {
      assert.ok(read(path).includes('npm create kiem my-site'), path)
      assert.ok(!read(path).includes('kiem@' + (tag === 'latest' ? 'alpha' : 'latest')))
    }
    for (const path of lookups) {
      assert.ok(read(path).includes('create-kiem@' + tag), path)
      assert.ok(!read(path).includes('kiem@' + (tag === 'latest' ? 'alpha' : 'latest')))
    }
    for (const path of ['README.md', 'packages/create-kiem/README.md'])
      assert.ok(read(path).includes('npm create kiem@' + tag + ' my-site'), path)
    assert.deepEqual(versionFiles(dir), { version, tag })
    previous = version
  }
})

test('only historical proposals may use a tagged installer as the sole getting-started command', t => {
  const { dir, read, json } = fixture(t)
  const tag = json('package.json').publishConfig.tag
  const guide = 'site/src/pages/index.kiem'
  writeFileSync(join(dir, guide), read(guide).replaceAll('npm create kiem my-site', 'npm create kiem@' + tag + ' my-site'))
  assert.throws(() => versionFiles(dir, 'alpha'), /Missing install command/)
  assert.equal(versionFiles(dir, 'alpha', { historical: true }).tag, 'alpha')
  assert.ok(read(guide).includes('npm create kiem@alpha my-site'))
})

test('inconsistent release inputs fail before changing any version', t => {
  const { dir, json, read } = fixture(t)
  const original = read('package.json')
  const generator = json('packages/create-kiem/package.json')
  generator.dependencies.kiem = 'file:../..'
  writeFileSync(join(dir, 'packages/create-kiem/package.json'), JSON.stringify(generator))
  assert.throws(() => versionFiles(dir, 'alpha'), /pin the matching/)
  assert.equal(read('package.json'), original)
})

test('scoped npm packages use a flat archive and verify both immutable versions and dist-tags', async () => {
  const name = '@kiemlabs/kiem'
  const version = '0.0.1-alpha'
  const integrity = 'sha512-test'
  assert.equal(archiveName(name, version), 'kiemlabs-kiem-0.0.1-alpha.tgz')
  const request = async (url, options) => {
    assert.match(url, /^https:\/\/registry\.npmjs\.org\/@kiemlabs%2fkiem\?check=\d+$/)
    assert.equal(options.cache, 'no-store')
    return Response.json({
      name, 'dist-tags': { alpha: version, latest: '0.0.1' },
      versions: { [version]: { name, version, dist: { integrity } } },
    })
  }
  assert.equal(await published(name, version, version, request), integrity)
  assert.equal(await published(name, version, 'alpha', request), integrity)
  assert.equal(await published(name, version, 'latest', request), null)
  assert.equal(await published(name, '0.0.2', '0.0.2', request), null)
  await assert.rejects(published(name, version, version, () => new Response(null, { status: 403 })), /HTTP 403/)
})

const pair = ['@kiemlabs/kiem', 'create-kiem'].map(name => ({ name, version: '0.0.1-alpha', integrity: name + '-hash' }))

test('latest follows verified alphas in numeric order only until a stable release exists', async () => {
  const pkg = { ...pair[1], version: '0.0.1-alpha.10' }
  const { name, version, integrity } = pkg
  const writes = []
  function promote(latest, { alpha = version, digest = integrity, history = {} } = {}) {
    return promoteAlpha(pkg, spec => writes.push(spec), () => Response.json({
      name, 'dist-tags': { alpha, latest },
      versions: { ...history, [version]: { name, version, dist: { integrity: digest } } },
    }))
  }
  for (const latest of [undefined, '0.0.1-alpha', '0.0.1-alpha.9']) {
    assert.equal(await promote(latest), true)
    assert.equal(writes.pop(), name + '@' + version)
  }
  assert.equal(await promote(version), true, 'An already promoted version still needs a public tag check')
  const stable = { '0.0.1': {} }
  assert.equal(await promote('0.0.1', { history: stable }), false)
  assert.equal(await promote('0.0.1-alpha.9', { history: stable }), false)
  for (const latest of ['0.0.1-alpha.11', '0.0.1-beta.1', '0.0.2-alpha',
    '0.0.1-alpha5', '0.0.1-alpha.1-alpha.2', '0.0.1-alpha.0x4'])
    await assert.rejects(promote(latest), /unexpected latest/)
  await assert.rejects(promote(version, { alpha: '0.0.1-alpha.11' }), /alpha tag moved/)
  await assert.rejects(promote(version, { digest: 'other' }), /Unverified archive/)
  assert.deepEqual(writes, [])
})

test('both alpha tags verify before latest advances, with the framework visible before the installer', async () => {
  const events = []
  let delayed = true
  const lookup = (name, version, ref) => {
    if (!ref) return null
    events.push('verify ' + name + '@' + ref)
    if (name === pair[0].name && ref === 'latest' && delayed) {
      delayed = false
      return null
    }
    return name + '-hash'
  }
  await publishPackages(pair, lookup, pkg => events.push('publish ' + pkg.name), () => {}, pkg => {
    events.push('promote ' + pkg.name)
    return true
  })
  assert.deepEqual(events, [
    'publish @kiemlabs/kiem', 'verify @kiemlabs/kiem@0.0.1-alpha',
    'publish create-kiem', 'verify create-kiem@0.0.1-alpha',
    'verify @kiemlabs/kiem@alpha', 'verify create-kiem@alpha',
    'promote @kiemlabs/kiem', 'verify @kiemlabs/kiem@latest', 'verify @kiemlabs/kiem@latest',
    'promote create-kiem', 'verify create-kiem@latest',
  ])
})

test('stable releases skip promotion and later alphas do not expect latest to move', async () => {
  const unexpected = () => assert.fail('Unexpected write or retry')
  await publishPackages(pair.map(pkg => ({ ...pkg, version: '0.0.1' })), name => name + '-hash',
    unexpected, unexpected, unexpected)
  await publishPackages(pair, (name, version, ref) => {
    assert.notEqual(ref, 'latest')
    return name + '-hash'
  }, unexpected, unexpected, () => false)
})

test('slow registry replication and tag updates only delay reads, including after a retry', async () => {
  let elapsed = 0
  const visible = new Map()
  const lookup = (name, version, ref) => {
    const time = visible.get(name)
    if (time === undefined || elapsed < time || (ref === 'alpha' && elapsed < time + 30_000)) return null
    return name + '-hash'
  }
  const upload = pkg => {
    assert.ok(!visible.has(pkg.name))
    if (pkg === pair[1]) assert.equal(lookup(pair[0].name), pair[0].integrity)
    visible.set(pkg.name, elapsed + 75_000)
  }
  const waits = []
  const run = () => publishPackages(pair, lookup, upload, ms => { waits.push(ms); elapsed += ms })
  await run()
  assert.deepEqual([...visible.keys()], pair.map(pkg => pkg.name))
  assert.deepEqual(waits.slice(0, 4), [3000, 6000, 12000, 20000])
  assert.ok(elapsed >= 180_000 && elapsed <= 360_000)
  await run()
})

test('transient registry failures before or after upload do not trigger duplicate publishes', async () => {
  const pkg = pair[0]
  const { name, version, integrity } = pkg
  const metadata = { name, 'dist-tags': { alpha: version }, versions: { [version]: { name, version, dist: { integrity } } } }
  const responses = [429, 503, new TypeError('fetch failed'), 404, new DOMException('timeout', 'TimeoutError'), 200, 200]
  const request = () => {
    const result = responses.shift()
    if (typeof result !== 'number') throw result
    return result === 200 ? Response.json(metadata) : new Response(null, { status: result })
  }
  const lookup = (name, version, ref) => published(name, version, ref, request)
  const uploads = []
  await publishPackages([pkg], lookup, () => uploads.push(responses.length), async () => {})
  assert.deepEqual(uploads, [3], 'Only a confirmed missing version should start an upload')
  assert.deepEqual(responses, [])
})

test('all public packages tolerate registry lag across candidate, alpha and latest writes', async () => {
  const packages = releasePackages().map(({ name }) => ({ name, version: '0.0.1-alpha.9', integrity: name + '-hash' }))
  const visible = new Map()
  let elapsed = 0
  const lookup = (name, version, ref = version) =>
    visible.get(name + '@' + ref) <= elapsed ? name + '-hash' : null
  const write = (pkg, ref = pkg.version) => {
    const key = pkg.name + '@' + ref
    assert.ok(!visible.has(key), 'Repeated write of ' + key)
    if (ref !== pkg.version) {
      const required = ref === 'alpha' ? pkg.version : 'alpha'
      for (const { name, version, integrity } of packages)
        assert.equal(lookup(name, version, required), integrity)
    }
    visible.set(key, elapsed + 15_000)
    return true
  }
  await publishPackages(packages, lookup, write, ms => { elapsed += ms }, pkg => write(pkg, 'latest'), write)
  assert.equal(visible.size, packages.length * 3)
  assert.ok(elapsed <= 10 * 60_000)
})

test('slow candidate replication overlaps only for integrations and keeps the installer last', async () => {
  const packages = releasePackages().map(({ name }) => ({ name, version: pair[0].version, integrity: name + '-hash' }))
  const registry = new Map()
  let elapsed = 0
  const lookup = name => registry.get(name) <= elapsed ? name + '-hash' : null
  const upload = pkg => {
    if (pkg !== packages[0]) assert.equal(lookup(packages[0].name), packages[0].integrity)
    if (pkg === packages.at(-1)) {
      for (const { name, integrity } of packages.slice(1, -1)) assert.equal(lookup(name), integrity)
    }
    registry.set(pkg.name, elapsed + 210_000)
  }
  await publishPackages(packages, lookup, upload, ms => { elapsed += ms })
  assert.deepEqual([...registry.keys()], packages.map(pkg => pkg.name))
  assert.equal(new Set([...registry.values()]).size, 3)
  assert.ok(elapsed >= 630_000 && elapsed < 700_000)
})

test('a failed integration check stops the installer and both tags, then a retry rechecks prior uploads', async () => {
  const packages = releasePackages().map(({ name }) => ({ name, version: pair[0].version, integrity: name + '-hash' }))
  const registry = new Map([[packages[0].name, packages[0].integrity]])
  const uploads = []
  const tags = []
  let slow = true
  const lookup = name => slow && name === packages[2].name ? null : registry.get(name) ?? null
  const run = () => publishPackages(packages, lookup, ({ name, integrity }) => {
    assert.ok(!registry.has(name))
    uploads.push(name)
    registry.set(name, integrity)
  }, () => {}, pkg => tags.push(pkg.name), pkg => tags.push(pkg.name))
  await assert.rejects(run(), /Cannot verify/)
  assert.deepEqual(uploads, packages.slice(1, -1).map(pkg => pkg.name))
  assert.deepEqual(tags, [])
  slow = false
  await run()
  assert.deepEqual(uploads, packages.slice(1).map(pkg => pkg.name))
  assert.deepEqual(tags, [...packages, ...packages].map(pkg => pkg.name))
})

test('registry access errors and mismatched integrity after upload fail immediately', async () => {
  const denied = (name, version, ref) => published(name, version, ref, () => new Response(null, { status: 403 }))
  const unexpected = () => assert.fail('Unexpected retry or upload')
  await assert.rejects(publishPackages(pair, denied, unexpected, unexpected), /HTTP 403/)
  const uploads = []
  await assert.rejects(publishPackages(pair, () => uploads.length ? 'conflict' : null,
    pkg => uploads.push(pkg.name), unexpected), /different contents/)
  assert.deepEqual(uploads, [pair[0].name])
})

test('publishing waits for registry visibility and resumes after a failed generator upload', async () => {
  const calls = []
  const registry = new Map()
  let lag = 0
  const lookup = async name => lag-- > 0 ? null : registry.get(name) ?? null
  const upload = async pkg => {
    calls.push(pkg.name)
    if (calls.length === 2) throw new Error('upload interrupted')
    registry.set(pkg.name, pkg.integrity)
    lag = 2
  }
  const retry = () => publishPackages(pair, lookup, upload, async () => {})
  await assert.rejects(retry(), /interrupted/)
  assert.deepEqual([...registry.keys()], ['@kiemlabs/kiem'])
  await retry()
  await retry()
  assert.deepEqual(calls, ['@kiemlabs/kiem', 'create-kiem', 'create-kiem'])
})

test('a conflicting second package or a registry failure blocks the first upload', async () => {
  const uploads = []
  const publish = lookup => publishPackages(pair, lookup, pkg => uploads.push(pkg))
  await assert.rejects(publish(name => name === '@kiemlabs/kiem' ? null : 'different'), /different contents/)
  await assert.rejects(publish(() => { throw new Error('npm unavailable') }), /npm unavailable/)
  assert.deepEqual(uploads, [])
})

test('an unverifiable framework upload blocks the generator', async () => {
  const uploads = []
  let elapsed = 0
  await assert.rejects(publishPackages(pair, () => null, pkg => uploads.push(pkg.name), ms => { elapsed += ms }), /Cannot verify/)
  assert.ok(elapsed > 300_000 && elapsed <= 360_000)
  assert.deepEqual(uploads, ['@kiemlabs/kiem'])
})

test('matching immutable versions with a stale install tag cannot complete a release or promote latest', async () => {
  const lookup = (name, version, ref) => name === 'create-kiem' && ref === 'alpha' ? null : name + '-hash'
  const uploads = []
  const write = pkg => uploads.push(pkg)
  await assert.rejects(publishPackages(pair, lookup, write, async () => {}, write), /create-kiem@alpha/)
  assert.deepEqual(uploads, [])
})

test('an additional public workspace follows the release, private projects stay independent', t => {
  const { dir, json } = fixture(t)
  const write = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value))
  const path = 'packages/example'
  const name = '@kiemlabs/example'
  const entries = json('scripts/release-packages.json')
  entries.splice(1, 0, { name, path, files: ['index.mjs'] })
  write('scripts/release-packages.json', entries)
  const core = json('package.json')
  core.workspaces.push(path)
  write('package.json', core)
  const { version, publishConfig } = core
  mkdirSync(join(dir, path))
  const dependencies = { '@kiemlabs/kiem': version }
  const workspace = { name, version, publishConfig, dependencies }
  write(path + '/package.json', workspace)
  const lock = json('package-lock.json')
  lock.packages[path] = { name, version, dependencies }
  write('package-lock.json', lock)
  const next = versionFiles(dir, 'alpha').version
  const updated = json('package-lock.json').packages
  for (const pkg of [json(path + '/package.json'), updated[path]]) {
    assert.equal(pkg.version, next)
    assert.equal(pkg.dependencies['@kiemlabs/kiem'], next)
  }
  assert.deepEqual(updated.site, lock.packages.site)
  entries.splice(1, 0, entries[1])
  write('scripts/release-packages.json', entries)
  assert.throws(() => versionFiles(dir, 'alpha'), /Duplicate release package/)
  assert.equal(json('package.json').version, next)
})

test('interrupted integration release resumes before any install tag is promoted', async () => {
  const extra = { ...pair[0], name: '@kiemlabs/example', integrity: 'example-hash' }
  const packages = [pair[0], extra, pair[1]]
  const uploaded = new Map()
  const promotions = []
  const activations = []
  const attempts = []
  const run = () => publishPackages(packages, name => uploaded.get(name) ?? null, pkg => {
    attempts.push(pkg.name)
    if (attempts.length === 2) throw Error('interrupted')
    uploaded.set(pkg.name, pkg.integrity)
  }, () => {}, pkg => {
    assert.equal(uploaded.size, 3)
    promotions.push(pkg.name)
    return true
  }, (pkg, tag) => {
    assert.equal(uploaded.size, 3)
    assert.equal(tag, 'alpha')
    activations.push(pkg.name)
  })
  await assert.rejects(run(), /interrupted/)
  assert.deepEqual(activations, [])
  assert.deepEqual(promotions, [])
  await run()
  assert.deepEqual(attempts, [pair[0].name, extra.name, extra.name, pair[1].name])
  assert.deepEqual(promotions, packages.map(pkg => pkg.name))
  assert.deepEqual(activations, promotions)
})

test('a lost response after a dist-tag write resumes without publishing or tagging twice', async () => {
  const packages = releasePackages().map(({ name }) => ({ name, version: '0.0.1-alpha.9', integrity: name + '-hash' }))
  const registry = new Map()
  const writes = []
  const request = url => {
    const name = decodeURIComponent(new URL(url).pathname.slice(1))
    return registry.has(name) ? Response.json(registry.get(name)) : new Response(null, { status: 404 })
  }
  const upload = ({ name, version, integrity }) => {
    assert.ok(!registry.has(name))
    registry.set(name, { name, 'dist-tags': { candidate: version },
      versions: { [version]: { name, version, dist: { integrity } } } })
  }
  const tag = (spec, target = 'latest') => {
    const name = spec.slice(0, spec.lastIndexOf('@'))
    const tags = registry.get(name)['dist-tags']
    assert.ok(!tags[target])
    tags[target] = tags.candidate
    writes.push(name + '@' + target)
    if (name === packages[1].name) throw Error('lost response')
  }
  const run = () => publishPackages(packages, (name, version, ref) => published(name, version, ref, request),
    upload, () => assert.fail('Unexpected retry'), pkg => promoteAlpha(pkg, tag, request),
    (pkg, target) => activateCandidate(pkg, target, tag, request))
  await assert.rejects(run(), /lost response/)
  assert.equal(writes.length, 2)
  await assert.rejects(run(), /lost response/)
  assert.equal(writes.length, packages.length + 2)
  await run()
  assert.deepEqual(writes, ['alpha', 'latest'].flatMap(target => packages.map(pkg => pkg.name + '@' + target)))
})

test('candidate activation checks the archive and never rolls back a channel on retry', async () => {
  const pkg = { ...pair[0], version: '0.0.1-alpha.10' }
  const writes = []
  const activate = (current, candidate = pkg.version, integrity = pkg.integrity, tag = 'alpha') =>
    activateCandidate(pkg, tag, (...args) => writes.push(args), () => Response.json({
      name: pkg.name, versions: { [pkg.version]: { dist: { integrity } } }, 'dist-tags': { [tag]: current, candidate },
    }))
  await activate('0.0.1-alpha.9')
  await activate(pkg.version, '0.0.1-alpha.11')
  await assert.rejects(activate('0.0.1-alpha.11'), /downgrade/)
  await assert.rejects(activate('0.0.1-alpha.9', '0.0.1-alpha.11'), /tag moved/)
  await assert.rejects(activate(undefined, pkg.version, 'bad'), /Unverified/)
  assert.deepEqual(writes, [[pkg.name + '@' + pkg.version, 'alpha']])
  pkg.version = '0.0.1'
  await activate('0.0.1-alpha.10', pkg.version, pkg.integrity, 'latest')
  assert.deepEqual(writes.at(-1), [pkg.name + '@0.0.1', 'latest'])
})
