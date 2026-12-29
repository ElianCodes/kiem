import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { add, create } from '../lib/scaffold.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const registry = ['tailwind', 'markdown']
const name = '@kiemlabs/tailwind'
const aliased = 'npm:@kiemlabs/kiem@' + version
const initial = { private: true, packageManager: 'npm@11.0.0', devDependencies: { kiem: aliased, unrelated: 'file:../local' } }

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem add-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function provide(root, feature) {
  const dir = join(root, 'node_modules', '@kiemlabs', feature)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name: '@kiemlabs/' + feature, version, exports: { '.': './index.mjs', './package.json': './package.json' },
  }))
  writeFileSync(join(dir, 'index.mjs'), 'throw Error("do not import")')
}

test('create includes exact additional dev dependencies even without installation', t => {
  const root = project(t)
  const options = { features: ['motion', 'markdown', 'tailwind', 'markdown'] }
  const plan = create(root, 'demo', true, options, registry)
  assert.deepEqual(plan.features, ['motion', 'markdown', 'tailwind'])
  assert.deepEqual(readdirSync(root), [])
  create(root, 'demo', false, options, registry)
  const { devDependencies } = JSON.parse(readFileSync(join(root, 'demo/package.json'), 'utf8'))
  assert.match(devDependencies.kiem, /^(file:|npm:@kiemlabs\/kiem@)/)
  assert.deepEqual(devDependencies, { kiem: devDependencies.kiem, [name]: version, '@kiemlabs/markdown': version })
})

test('one multi-add previews and installs only requested packages before updating the config', t => {
  const root = project(t)
  const config = join(root, 'kiem.config.json')
  const manifest = join(root, 'package.json')
  const original = '{"tailwind":true,"other":{"keep":"value"}}'
  writeFileSync(config, original)
  writeFileSync(manifest, JSON.stringify(initial))
  const features = ['tailwind', 'motion', 'markdown', 'tailwind']
  let calls = 0
  const run = (cwd, manager) => {
    calls++
    assert.equal(cwd, root)
    assert.equal(manager, 'npm')
    assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')), {
      ...initial, devDependencies: { ...initial.devDependencies, [name]: version, '@kiemlabs/markdown': version },
    })
    assert.equal(readFileSync(config, 'utf8'), original)
    for (const feature of registry) provide(cwd, feature)
    writeFileSync(join(root, 'package-lock.json'), '{}')
  }
  const preview = add(root, features, true, registry, run)
  assert.deepEqual(preview.installPackages, [name + '@' + version, '@kiemlabs/markdown@' + version])
  assert.deepEqual(preview.files, ['package.json', 'package-lock.json', 'kiem.config.json'])
  assert.equal(calls, 0)
  assert.equal(readFileSync(manifest, 'utf8'), JSON.stringify(initial))
  assert.deepEqual(add(root, features, false, registry, run).files, preview.files)
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), {
    ...JSON.parse(original), experimental: { motion: true }, markdown: true,
  })
  assert.deepEqual(add(root, features, false, registry, run).files, [])
  assert.equal(calls, 1)
})

test('repair an enabled feature with a missing package without reformatting existing files', t => {
  const root = project(t)
  const config = join(root, 'kiem.config.json')
  const manifest = join(root, 'package.json')
  const original = '{ "tailwind" : true }'
  const source = JSON.stringify({ ...initial, devDependencies: { [name]: version } })
  writeFileSync(config, original)
  writeFileSync(manifest, source)
  const result = add(root, ['tailwind'], false, registry, cwd => provide(cwd, 'tailwind'))
  assert.deepEqual(result.added, [])
  assert.deepEqual(result.installPackages, [name + '@' + version])
  assert.equal(readFileSync(config, 'utf8'), original)
  assert.equal(readFileSync(manifest, 'utf8'), source)
})

test('an offline install restores original bytes and removes newly created lockfiles without exposing output', t => {
  const root = project(t)
  const manifest = join(root, 'package.json')
  const lock = join(root, 'bun.lockb')
  const binary = Buffer.from([255, 0, 1, 2])
  const source = '{ "packageManager": "bun@1.2.0", "comment": "private-value" }\r\n'
  writeFileSync(manifest, source)
  writeFileSync(lock, binary)
  let calls = 0
  assert.throws(() => add(root, ['tailwind'], false, registry, (cwd, manager) => {
    assert.equal(manager, 'bun')
    calls++
    writeFileSync(join(cwd, 'bun.lock'), 'incomplete')
    writeFileSync(lock, 'incomplete')
    throw Error('private-error')
  }), ({ diagnostic: d }) => d.code === 'INTEGRATION_INSTALL_FAILED' && /node_modules/.test(d.hint) &&
    !JSON.stringify(d).includes('private'))
  assert.equal(calls, 1)
  assert.equal(readFileSync(manifest, 'utf8'), source)
  assert.deepEqual(readFileSync(lock), binary)
  assert.deepEqual(readdirSync(root).sort(), ['bun.lockb', 'package.json'])
})

test('an incomplete install restores package files and leaves config untouched', t => {
  const root = project(t)
  const config = join(root, 'kiem.config.json')
  writeFileSync(config, '{"keep":true}')
  assert.throws(() => add(root, registry, false, registry, cwd => provide(cwd, 'tailwind')),
    error => error.diagnostic.code === 'INTEGRATION_INSTALL_FAILED')
  assert.deepEqual(readdirSync(root).sort(), ['kiem.config.json', 'node_modules'])
  assert.equal(readFileSync(config, 'utf8'), '{"keep":true}')
})

test('preserve competing edits to config and roll back the dependency declaration', t => {
  const root = project(t)
  const config = join(root, 'kiem.config.json')
  const manifest = join(root, 'package.json')
  writeFileSync(manifest, JSON.stringify(initial))
  assert.throws(() => add(root, ['tailwind'], false, registry, cwd => {
    provide(cwd, 'tailwind')
    writeFileSync(config, '{"other":true}')
  }), error => error.diagnostic.code === 'INTEGRATION_INSTALL_FAILED')
  assert.equal(readFileSync(config, 'utf8'), '{"other":true}')
  assert.equal(readFileSync(manifest, 'utf8'), JSON.stringify(initial))
})

test('refuse incompatible pins, lockfile symlinks and installs that can mutate a parent workspace', t => {
  const root = project(t)
  const dir = join(root, 'child')
  mkdirSync(dir)
  const manifest = join(dir, 'package.json')
  const lock = join(dir, 'package-lock.json')
  const attempt = () => add(dir, ['tailwind'], false, registry, () => assert.fail('unexpected install'))
  const source = JSON.stringify({ dependencies: { [name]: 'file:../private-package' } })
  writeFileSync(manifest, source)
  assert.throws(attempt, error => error.diagnostic.code === 'INTEGRATION_VERSION_CONFLICT')
  assert.equal(readFileSync(manifest, 'utf8'), source)
  writeFileSync(manifest, JSON.stringify(initial))
  symlinkSync(join(root, 'missing'), lock)
  assert.throws(attempt, error => error.diagnostic.code === 'UNSAFE_INSTALL_TARGET')
  rmSync(lock)
  writeFileSync(join(root, 'package.json'), '{"workspaces":["child"]}')
  assert.throws(attempt, error => error.diagnostic.code === 'WORKSPACE_INSTALL')
})
