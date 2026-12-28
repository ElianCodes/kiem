import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// The release job verifies SHA512SUMS before invoking this step. Keep the
// publisher, independent extension version and tested VSIX tied to this commit.
export function publishMarketplace(directory, env, run) {
  assert.equal(env.GITHUB_REPOSITORY, 'ElianCodes/kiem')
  assert.equal(env.GITHUB_REF, 'refs/heads/main', 'Publish the extension from main')
  assert.ok(directory, 'Pass the directory containing the tested release files')
  const manifest = JSON.parse(readFileSync(new URL('../packages/vscode/package.json', import.meta.url), 'utf8'))
  const { publisher, name, version } = manifest
  assert.equal(publisher + '.' + name, 'kiem-build.kiem')
  assert.match(version, /^\d+\.\d+\.\d+$/)
  const file = join(resolve(directory), name + '-' + version + '.vsix')
  const read = path => run('unzip', ['-p', file, path], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(read('extension/package.json')), manifest, 'VSIX differs from the release checkout')
  const xml = read('extension.vsixmanifest')
  assert.ok(xml.includes('<GalleryFlags>Public</GalleryFlags>'), 'Use the Marketplace build of the VSIX')
  const identity = xml.match(/<Identity\b[^>]*>/)?.[0]
  for (const [field, value] of Object.entries({ Id: name, Publisher: publisher, Version: version }))
    assert.ok(identity?.includes(' ' + field + '="' + value + '"'), 'Unexpected VSIX ' + field)

  // Authentication is scoped to the Marketplace trusted publishing policy.
  // An exact version can already exist when a job is retried.
  run('vsce', ['publish', '--oidc', '--skip-duplicate', '--packagePath', file], { stdio: 'inherit' })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  publishMarketplace(process.argv[2], process.env, execFileSync)
