import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { add } from '../lib/scaffold.js'
import { featurePlan, resolveFeature } from '../lib/feature-packages.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const registry = ['tailwind']
const name = '@kiemlabs/tailwind'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem providers-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('add preview explains workspace and bundled features once without importing code or installing anything', t => {
  const root = project(t)
  writeFileSync(join(root, 'kiem.config.json'), '{"tailwind":true}')
  const preview = (...args) => execFileSync(process.execPath, [
    bin, 'add', 'tailwind', 'motion', 'tailwind', '--dry-run', '--root', root, ...args,
  ], { encoding: 'utf8' })
  const plan = JSON.parse(preview('--json'))
  assert.deepEqual(plan.added, ['motion'])
  assert.deepEqual(plan.providers, [
    { feature: 'tailwind', kind: 'integration', source: 'workspace', name },
    { feature: 'motion', kind: 'experiment', source: 'bundled' },
  ])
  assert.match(preview(), /tailwind · integration · @kiemlabs\/tailwind/)
  assert.deepEqual(readdirSync(root), ['kiem.config.json'])
  assert.equal(readFileSync(join(root, 'kiem.config.json'), 'utf8'), '{"tailwind":true}')
})

test('official features are selected explicitly and legacy builds can still target both hosts', t => {
  const root = project(t)
  assert.equal(resolveFeature(root, 'tailwind'), undefined)
  assert.equal(resolveFeature(root, 'motion', registry), undefined)
  for (const feature of ['constructor', '../tailwind', name])
    assert.throws(() => resolveFeature(root, feature, registry), error => error.diagnostic.code === 'UNKNOWN_FEATURE')
  assert.equal(featurePlan(root, ['node', 'cloudflare']).providers.length, 2)
  const both = featurePlan(root, ['node', 'cloudflare'], ['node', 'cloudflare'])
  assert.deepEqual(both.providers.map(p => p.name), ['@kiemlabs/node', '@kiemlabs/cloudflare'])
})

test('package plans honor the project manager and reject conflicting or invalid metadata', t => {
  const root = project(t)
  const plan = () => add(root, ['tailwind', 'tailwind', 'motion'], true, registry)
  const file = join(root, 'package.json')
  writeFileSync(file, '{"packageManager":"pnpm@10.0.0"}')
  assert.equal(plan().packageManager, 'pnpm')
  assert.deepEqual(plan().providers[0], { feature: 'tailwind', kind: 'integration', source: 'package', name, version })
  writeFileSync(join(root, 'pnpm-lock.yaml'), '')
  assert.equal(plan().packageManager, 'pnpm')
  writeFileSync(file, '{}')
  assert.equal(plan().packageManager, 'pnpm')
  writeFileSync(file, '{"packageManager":"npm@11.0.0"}')
  assert.throws(plan, error => error.diagnostic.code === 'CONFLICTING_PACKAGE_MANAGERS')
  writeFileSync(file, '{}')
  writeFileSync(join(root, 'yarn.lock'), '')
  assert.throws(plan, error => error.diagnostic.code === 'CONFLICTING_PACKAGE_MANAGERS')
  writeFileSync(file, '{"packageManager":"unknown"}')
  assert.throws(plan, error => error.diagnostic.code === 'UNKNOWN_PACKAGE_MANAGER')
  writeFileSync(file, '{"secret":')
  assert.throws(plan, ({ diagnostic: d }) => d.code === 'INVALID_PROJECT_MANIFEST' && !JSON.stringify(d).includes('secret'))
})

test('resolve a declared package from the consumer, verify its name and version and never execute it', t => {
  const root = project(t)
  const resolve = () => resolveFeature(root, 'tailwind', registry)
  const dir = join(root, 'node_modules', name)
  const entry = join(dir, 'index.mjs')
  const metadata = (fields = {}) => writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name, version, exports: { '.': { default: './index.mjs' }, './package.json': './package.json' }, ...fields,
  }))
  const declare = dependencies => writeFileSync(join(root, 'package.json'), JSON.stringify({
    devDependencies: { kiem: 'npm:@kiemlabs/kiem@' + version, ...dependencies },
  }))
  declare({ [name]: version })
  assert.throws(resolve, ({ diagnostic: d }) => d.code === 'MISSING_INTEGRATION' && d.file === 'kiem.config.json' &&
    d.hint.includes('kiem add tailwind') && d.hint.includes(name + '@' + version))
  const config = join(root, 'kiem.config.json')
  const original = '{"tailwind":true,"other":"keep"}'
  writeFileSync(config, original)
  assert.throws(() => add(root, ['motion', 'tailwind'], false, registry, () => {}),
    error => error.diagnostic.code === 'INTEGRATION_INSTALL_FAILED')
  assert.equal(readFileSync(config, 'utf8'), original)
  mkdirSync(dir, { recursive: true })
  writeFileSync(entry, 'throw Error("do not import")')
  metadata({ version: '0.0.0' })
  assert.throws(resolve, error => error.diagnostic.code === 'INCOMPATIBLE_INTEGRATION')
  metadata({ name: '@other/tailwind' })
  assert.throws(resolve, error => error.diagnostic.code === 'INCOMPATIBLE_INTEGRATION')
  metadata()
  declare({})
  assert.throws(resolve, error => error.diagnostic.code === 'MISSING_INTEGRATION')
  declare({ [name]: version })
  assert.equal(resolve(), pathToFileURL(entry).href)
  assert.deepEqual(add(root, ['motion', 'tailwind'], false, registry).added, ['motion'])
  assert.deepEqual(add(root, ['motion', 'tailwind'], false, registry).files, [])
  assert.equal(JSON.parse(readFileSync(config, 'utf8')).other, 'keep')
})
