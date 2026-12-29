import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { older, planUpdate } from '../scripts/examples/plan.mjs'

const before = '0.0.1-alpha.8'
const release = '0.0.1-alpha.9'
const alias = version => 'npm:@kiemlabs/kiem@' + version
const read = (dir, name = 'package.json') => JSON.parse(readFileSync(join(dir, name)))
const write = (dir, name, data) => writeFileSync(join(dir, name), JSON.stringify(data))

function directory(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-example-test-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  return root
}

function lock(dir) {
  const { name, devDependencies } = read(dir)
  const packages = { '': { name, devDependencies } }
  for (const [key, pin] of Object.entries(devDependencies)) {
    const name = key === 'kiem' ? '@kiemlabs/kiem' : key
    const version = pin.replace('npm:@kiemlabs/kiem@', '')
    packages['node_modules/' + key] = {
      name, version, resolved: 'https://registry.npmjs.org/' + name + '/-/example-' + version + '.tgz', integrity: 'fixture',
    }
  }
  write(dir, 'package-lock.json', { name, lockfileVersion: 3, packages })
}

function project(dir, config = {}, version = before) {
  mkdirSync(dir, { recursive: true })
  write(dir, 'package.json', {
    name: 'example', private: true, scripts: { postinstall: 'exit 1' }, devDependencies: { kiem: alias(version) },
  })
  write(dir, 'kiem.config.json', config)
  lock(dir)
}

function install(dir) {
  assert.deepEqual(readdirSync(dir), ['package.json'])
  assert.ok(!read(dir).scripts)
  lock(dir)
}

test('orders alpha releases numerically, including promotions', () => {
  const versions = ['0.0.1-alpha', '0.0.1-alpha.0', release, '0.0.1-alpha.10', '0.0.1', '0.0.2-alpha']
  for (const [i, a] of versions.entries())
    for (const [j, b] of versions.entries()) assert.equal(older(a, b), i < j)
})

test('migrates enabled providers at alpha.9, keeps Motion built in and skips retries', async t => {
  const root = directory(t)
  project(root, { node: true, markdown: true, tailwind: true, experimental: { motion: true } })
  writeFileSync(join(root, '.npmrc'), 'registry=https://example.invalid')
  const noInstall = { install: () => assert.fail('Unexpected npm call') }
  const empty = { files: [], projects: 0, total: 1 }
  assert.deepEqual(await planUpdate(root, before, noInstall), empty)
  assert.deepEqual(await planUpdate(root, release, { install }), {
    files: ['package.json', 'package-lock.json'], projects: 1, total: 1,
  })
  assert.equal(read(root).scripts.postinstall, 'exit 1')
  for (const version of [release, '0.0.1-alpha.10', '0.0.1', '0.0.2-alpha']) {
    await planUpdate(root, version, { install })
    assert.deepEqual(read(root).devDependencies, {
      kiem: alias(version), '@kiemlabs/markdown': version, '@kiemlabs/node': version, '@kiemlabs/tailwind': version,
    })
    assert.deepEqual(await planUpdate(root, version, noInstall), empty)
  }
  await assert.rejects(planUpdate(root, '0.0.1', noInstall), /downgrade/)
})

test('updates a collection together and leaves current demos and the root alone', async t => {
  const root = directory(t)
  write(root, 'package.json', { name: 'kiem-examples' })
  project(join(root, 'demos/motion'), { experimental: { motion: true } }, release)
  project(join(root, 'integrations/cloudflare'), { cloudflare: true })
  project(join(root, 'integrations/node'), { node: true })
  let calls = 0
  await assert.rejects(planUpdate(root, release, { install(dir) {
    if (++calls === 2) throw Error('npm failed')
    install(dir)
  } }), /npm failed/)
  assert.equal(read(join(root, 'integrations/cloudflare')).devDependencies.kiem, alias(before))
  assert.deepEqual(await planUpdate(root, release, { install }), {
    files: ['integrations/cloudflare/package.json', 'integrations/cloudflare/package-lock.json',
      'integrations/node/package.json', 'integrations/node/package-lock.json'],
    projects: 2, total: 3,
  })
  assert.deepEqual(read(root), { name: 'kiem-examples' })
  assert.deepEqual(read(join(root, 'demos/motion')).devDependencies, { kiem: alias(release) })
  assert.equal(read(join(root, 'integrations/cloudflare')).devDependencies['@kiemlabs/cloudflare'], release)
})

test('rejects unsafe inputs and stale npm results before writing', async t => {
  const root = directory(t)
  project(root)
  for (const value of ['latest', '^1.0.0', '0.0.1-alpha.09', 'file:..'])
    await assert.rejects(planUpdate(root, value, { install }), /exact/)
  await assert.rejects(planUpdate(root, release, { install(dir) {
    project(dir)
  } }), /Stale/)
  const manifest = read(root)
  assert.equal(manifest.devDependencies.kiem, alias(before))
  const linked = read(root, 'package-lock.json')
  linked.packages['node_modules/kiem'].link = true
  write(root, 'package-lock.json', linked)
  await assert.rejects(planUpdate(root, release, { install }), /registry/)
  write(root, 'package-lock.json', { lockfileVersion: 2 })
  await assert.rejects(planUpdate(root, release, { install }), /v3/)
  write(root, 'package.json', { ...manifest, dependencies: { unsafe: 'file:../other' } })
  await assert.rejects(planUpdate(root, release, { install }), /Unsupported/)
  write(root, 'package.json', { ...manifest, devDependencies: { kiem: alias('^1.0.0') } })
  await assert.rejects(planUpdate(root, release, { install }), /exact/)
  project(root)
  rmSync(join(root, 'package-lock.json'))
  symlinkSync(join(root, 'package.json'), join(root, 'package-lock.json'))
  await assert.rejects(planUpdate(root, release, { install }), /regular file/)
})
