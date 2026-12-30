import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { archiveName } from '../release.mjs'
import { projectDependencies, projectFolders } from './plan.mjs'
import { targets } from './targets.mjs'

const read = file => {
  assert.ok(lstatSync(file).isFile(), 'Expected a regular file: ' + file)
  return JSON.parse(readFileSync(file, 'utf8'))
}
const write = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
const npm = (cwd, ...args) => execFileSync('npm', args, { cwd, stdio: 'inherit' })
const install = ['--ignore-scripts', '--no-audit', '--no-fund']

// Only write inside a disposable clone. The examples runner copies each project
// to a different directory before npm ci, so its tarballs must travel with it.
export function prepareProject(dir, artifacts, version) {
  const manifest = read(join(dir, 'package.json'))
  const config = read(join(dir, 'kiem.config.json'))
  const deps = projectDependencies(manifest, config, version)
  const work = mkdtempSync(join(tmpdir(), 'kiem-example-lock-'))
  try {
    mkdirSync(join(work, '.candidate'))
    const expected = new Map()
    for (const key of Object.keys(deps)) {
      const file = archiveName(key === 'kiem' ? '@kiemlabs/kiem' : key, version)
      const archive = join(artifacts, file)
      copyFileSync(archive, join(work, '.candidate', file))
      deps[key] = 'file:.candidate/' + file
      expected.set(key, 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64'))
    }
    const { name, version: projectVersion } = manifest
    write(join(work, 'package.json'), { name, version: projectVersion, devDependencies: deps })
    npm(work, 'install', '--package-lock-only', ...install)
    const lock = read(join(work, 'package-lock.json'))
    assert.equal(lock.lockfileVersion, 3)
    assert.equal(lock.packages['node_modules/kiem'].name, '@kiemlabs/kiem')
    for (const [key, integrity] of expected) {
      const entry = lock.packages['node_modules/' + key]
      assert.equal(entry.version, version, key)
      assert.equal(entry.resolved, deps[key], key)
      assert.equal(entry.integrity, integrity, key)
    }
    mkdirSync(join(dir, '.candidate'))
    for (const spec of Object.values(deps)) {
      const file = spec.slice('file:'.length)
      copyFileSync(join(work, file), join(dir, file))
    }
    assert.ok(lstatSync(join(dir, 'package-lock.json')).isFile())
    write(join(dir, 'package.json'), { ...manifest, devDependencies: deps })
    write(join(dir, 'package-lock.json'), lock)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const group = process.argv[2]
  assert.ok(['examples', 'starters'].includes(group), 'Choose examples or starters')
  const { version } = read('package.json')
  const artifacts = resolve('.kiem/artifacts')
  const selected = targets.filter(name => group === 'examples' ? name === 'examples' : name !== 'examples')
  assert.ok(selected.length)
  for (const name of selected) {
    const dir = mkdtempSync(join(tmpdir(), 'kiem-consumer-'))
    try {
      execFileSync('git', ['clone', '--quiet', '--depth=1', '--single-branch', '--branch=main', '--no-tags',
        'https://github.com/Kiemlabs/' + name + '.git', dir])
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim()
      const folders = projectFolders(dir)
      assert.ok(folders.length)
      console.log('Rehearsing', name, sha, 'with', version, 'in', folders.length, 'projects')
      for (const folder of folders) prepareProject(join(dir, folder), artifacts, version)
      if (name === 'examples') npm(dir, 'test')
      else {
        npm(dir, 'ci', ...install)
        npm(dir, 'run', 'check')
        npm(dir, 'run', name === 'starter-lichtlijn' ? 'build' : 'test')
      }
      console.log('Verified', name, sha, 'with', version)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
