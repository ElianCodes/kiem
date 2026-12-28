import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { archiveName, nextVersion, published, publishPair, versionFiles } from '../scripts/release.mjs'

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
  const guides = ['README.md', 'packages/create-kiem/README.md', 'starter/src/components/Guide.kiem',
    'site/src/pages/index.kiem', 'site/src/shared/reference.ts']
  for (const file of ['package.json', 'packages/create-kiem/package.json', 'package-lock.json', ...badges, ...guides]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    copyFileSync(new URL('../' + file, import.meta.url), join(dir, file))
  }
  const read = path => readFileSync(join(dir, path), 'utf8')
  return { dir, read, json: path => JSON.parse(read(path)), badges, guides }
}

test('the release PR updates both manifests, the lock, badges and all installation examples together', t => {
  const { dir, read, json, badges, guides } = fixture(t)
  let previous = json('package.json').version
  for (const bump of ['alpha', 'stable', 'alpha']) {
    const { version, tag } = versionFiles(dir, bump)
    assert.equal(version, nextVersion(previous, bump))
    assert.equal(tag, bump === 'stable' ? 'latest' : 'alpha')
    const lock = json('package-lock.json')
    const generator = json('packages/create-kiem/package.json')
    for (const pkg of [json('package.json'), generator, lock, lock.packages[''], lock.packages['packages/create-kiem']])
      assert.equal(pkg.version, version)
    for (const pkg of [generator, lock.packages['packages/create-kiem']])
      assert.equal(pkg.dependencies.kiem, 'npm:@eliancodes/kiem@' + version)
    assert.equal(lock.packages['apps/playground'].devDependencies.kiem, 'file:../..')
    assert.equal(lock.packages.site.devDependencies.kiem, 'file:..')
    for (const path of badges) assert.ok(read(path).includes('>' + version + '</span>'))
    for (const path of guides) {
      assert.ok(read(path).includes('npm create kiem@' + tag + ' my-site'))
      assert.ok(!read(path).includes('kiem@' + (tag === 'latest' ? 'alpha' : 'latest')))
    }
    assert.deepEqual(versionFiles(dir), { version, tag })
    previous = version
  }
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
  const name = '@eliancodes/kiem'
  const version = '0.0.1-alpha'
  const integrity = 'sha512-test'
  assert.equal(archiveName(name, version), 'eliancodes-kiem-0.0.1-alpha.tgz')
  const request = async (url, options) => {
    assert.match(url, /^https:\/\/registry\.npmjs\.org\/@eliancodes%2fkiem\?check=\d+$/)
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

const pair = ['@eliancodes/kiem', 'create-kiem'].map(name => ({ name, version: '0.0.1-alpha', integrity: name + '-hash' }))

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
  const run = () => publishPair(pair, lookup, upload, ms => { waits.push(ms); elapsed += ms })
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
  await publishPair([pkg], lookup, () => uploads.push(responses.length), async () => {})
  assert.deepEqual(uploads, [3], 'Only a confirmed missing version should start an upload')
  assert.deepEqual(responses, [])
})

test('registry access errors and mismatched integrity after upload fail immediately', async () => {
  const denied = (name, version, ref) => published(name, version, ref, () => new Response(null, { status: 403 }))
  const unexpected = () => assert.fail('Unexpected retry or upload')
  await assert.rejects(publishPair(pair, denied, unexpected, unexpected), /HTTP 403/)
  const uploads = []
  await assert.rejects(publishPair(pair, () => uploads.length ? 'conflict' : null,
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
  const retry = () => publishPair(pair, lookup, upload, async () => {})
  await assert.rejects(retry(), /interrupted/)
  assert.deepEqual([...registry.keys()], ['@eliancodes/kiem'])
  await retry()
  await retry()
  assert.deepEqual(calls, ['@eliancodes/kiem', 'create-kiem', 'create-kiem'])
})

test('a conflicting second package or a registry failure blocks the first upload', async () => {
  const uploads = []
  const publish = lookup => publishPair(pair, lookup, pkg => uploads.push(pkg))
  await assert.rejects(publish(name => name === '@eliancodes/kiem' ? null : 'different'), /different contents/)
  await assert.rejects(publish(() => { throw new Error('npm unavailable') }), /npm unavailable/)
  assert.deepEqual(uploads, [])
})

test('an unverifiable framework upload blocks the generator', async () => {
  const uploads = []
  let elapsed = 0
  await assert.rejects(publishPair(pair, () => null, pkg => uploads.push(pkg.name), ms => { elapsed += ms }), /Cannot verify/)
  assert.ok(elapsed > 300_000 && elapsed <= 360_000)
  assert.deepEqual(uploads, ['@eliancodes/kiem'])
})

test('matching immutable versions with a stale install tag cannot complete a release', async () => {
  const lookup = (name, version, ref) => name === 'create-kiem' && ref === 'alpha' ? null : name + '-hash'
  const uploads = []
  await assert.rejects(publishPair(pair, lookup, pkg => uploads.push(pkg), async () => {}), /create-kiem@alpha/)
  assert.deepEqual(uploads, [])
})
