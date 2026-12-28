import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { publishMarketplace } from '../scripts/marketplace.mjs'

const env = { GITHUB_REPOSITORY: 'Kiemlabs/kiem', GITHUB_REF: 'refs/heads/main' }
const manifest = JSON.parse(readFileSync(new URL('../packages/vscode/package.json', import.meta.url), 'utf8'))
const xml = '<Identity Id="kiem" Version="' + manifest.version + '" Publisher="kiem-build" /><GalleryFlags>Public</GalleryFlags>'
const file = resolve('tested release', 'kiem-' + manifest.version + '.vsix')

test('Marketplace publishes the tested extension with OIDC and allows retries', () => {
  const calls = []
  publishMarketplace('tested release', env, (program, args, options) => {
    calls.push([program, ...args])
    if (program === 'unzip') return args[2] === 'extension/package.json' ? JSON.stringify(manifest) : xml
    assert.deepEqual(options, { stdio: 'inherit' })
  })
  assert.deepEqual(calls, [
    ['unzip', '-p', file, 'extension/package.json'],
    ['unzip', '-p', file, 'extension.vsixmanifest'],
    ['vsce', 'publish', '--oidc', '--skip-duplicate', '--packagePath', file],
  ])
})

test('Marketplace rejects a different repository, branch, version, publisher or offline build before upload', () => {
  for (const invalid of [
    { GITHUB_REPOSITORY: 'fork/kiem' }, { GITHUB_REPOSITORY: 'ElianCodes/kiem' }, { GITHUB_REF: 'refs/heads/feature' },
  ])
    assert.throws(() => publishMarketplace('.', { ...env, ...invalid }, () => assert.fail('Unexpected command')), /main|Kiemlabs/)
  for (const [pkg, metadata, problem] of [
    [{ ...manifest, version: '0.0.0-invalid' }, xml, /differs/],
    [manifest, xml.replace('kiem-build', 'another'), /Publisher/],
    [manifest, xml.replace(manifest.version, '0.0.0-invalid'), /Version/],
    [manifest, '<Identity />', /Marketplace build/],
  ]) {
    assert.throws(() => publishMarketplace('.', env, (program, args) => {
      assert.equal(program, 'unzip')
      return args[2] === 'extension/package.json' ? JSON.stringify(pkg) : metadata
    }), problem)
  }
})
