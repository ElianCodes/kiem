import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
// A child of a regular file can never be a project directory.
const missing = join(bin, 'missing')

function run(...args) {
  const result = spawnSync(process.execPath, [bin, ...args, '--root', missing], {
    encoding: 'utf8', timeout: 20000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  return result.stdout.trim()
}

test('every command offers the same scoped help before resolving the project root', () => {
  const { commands } = JSON.parse(run('--help', '--json'))
  assert.ok(commands.includes('check'))
  for (const command of commands) {
    const help = run(command, '--help')
    assert.ok(help.startsWith('kiem ' + command + ' '), command)
    assert.equal(run('help', command), help)
    const result = JSON.parse(run(command, '--help', '--json'))
    assert.equal(result.ok, true)
    assert.equal(result.help, help)
    assert.deepEqual(result.diagnostics, [])
  }
})

test('help identifies write-free previews, loader execution and budget rules', () => {
  for (const command of ['add', 'make']) {
    const help = run(command, '-h')
    assert.match(help, /--dry-run +.*without writing/)
    assert.match(help, /loaders/)
  }
  assert.match(run('help', 'make'), /kiem make page 'notes\/\[slug\]'/)
  assert.match(run('doctor', '-h'), /without\s+running page loaders/)
  const check = run('check', '-h')
  assert.match(check, /static loaders across/)
  assert.match(check, /kiem check \/ --static --max-js 0/)
  assert.match(check, /--links/)
  assert.match(check, /--seo --deny-warnings/)
  assert.match(check, /Unknown script sizes fail/)
})
