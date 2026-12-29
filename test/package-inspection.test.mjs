import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { inspectFeatures } from '../lib/feature-packages.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-list-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  return root
}

test('inspection distinguishes declared, installed, enabled and compatible without executing packages', t => {
  const root = project(t)
  const name = '@kiemlabs/vercel'
  const dir = join(root, 'node_modules', name)
  const status = (enabled = true) => {
    const inventory = inspectFeatures(root, { vercel: enabled }, ['vercel'])
    assert.deepEqual(inventory.activeAdapters, enabled ? ['vercel'] : [])
    assert.doesNotMatch(JSON.stringify(inventory), /private-value/)
    return inventory.providers.find(p => p.name === name)
  }
  assert.equal(status().installed, false)
  assert.match(status().hint, /kiem add vercel/)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.js'), 'throw new Error("never import")')
  const metadata = v => writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: v, main: 'index.js' }))
  metadata(version)
  assert.equal(status().installed, true)
  assert.equal(status().declared, false)
  assert.equal(status().compatible, true)
  assert.match(status().hint, /kiem add vercel/)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ devDependencies: { [name]: 'file:private-value' } }))
  assert.equal(status().declared, true)
  assert.equal(status(false).enabled, false)
  assert.equal(status().hint, undefined)
  metadata('0.0.0')
  assert.equal(status().compatible, false)
  assert.equal(status().version, '0.0.0')
  assert.match(status().hint, /reinstall/)
  metadata('private-value')
  assert.equal(status().version, null)
})

test('list and dry-run plans never execute a loader, change config or remove user content', t => {
  const root = project(t)
  const file = join(root, 'kiem.config.json')
  const original = '{"markdown":true,"node":true,"experimental":{"motion":true}}'
  writeFileSync(file, original)
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, 'src/pages/index.md'), '# Keep me')
  writeFileSync(join(root, 'src/pages/index.page.ts'), 'throw new Error("do not run")')
  const invoke = (status, ...args) => {
    const res = spawnSync(process.execPath, [bin, ...args, '--json', '--root', root], { encoding: 'utf8' })
    assert.equal(res.status, status, res.stdout + res.stderr)
    return JSON.parse(res.stdout)
  }
  const list = invoke(0, 'list')
  assert.deepEqual(list.activeAdapters, ['node'])
  assert.equal(list.providers.find(p => p.feature === 'motion').source, 'bundled')
  const plan = invoke(0, 'remove', 'markdown', 'node', 'markdown', '--dry-run')
  assert.deepEqual(plan.changes.map(p => p.feature), ['markdown', 'node'])
  assert.match(plan.changes[1].steps.join(' '), /actions/)
  assert.equal(plan.blockers[0].file, 'src/pages/index.md')
  assert.equal(invoke(1, 'remove', 'markdown', 'node').error.code, 'INTEGRATION_IN_USE')
  assert.deepEqual(invoke(0, 'update', 'node', '--dry-run').files, [])
  assert.equal(list.providers.find(p => p.feature === 'markdown').used, true)
  assert.equal(invoke(1, 'remove', '../feature', '--dry-run').error.code, 'UNKNOWN_FEATURE')
  assert.deepEqual(readdirSync(root).sort(), ['kiem.config.json', 'src'])
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.equal(readFileSync(join(root, 'src/pages/index.md'), 'utf8'), '# Keep me')
})
