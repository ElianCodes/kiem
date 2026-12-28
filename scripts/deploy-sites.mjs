// Both builds must be ready before a public site links to the playground.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const targets = [
  ['apps/playground', 'kiem-playground', 'play.kiem.build'],
  ['site', 'kiem-build', 'kiem.build'],
]
const publish = process.argv[2] === '--publish'
const workspaces = targets.map(([folder, name, domain]) => {
  const cwd = fileURLToPath(new URL('../' + folder + '/', import.meta.url))
  const config = JSON.parse(readFileSync(cwd + 'dist/wrangler.jsonc', 'utf8'))
  assert.equal(config.name, name)
  assert.deepEqual(config.routes, [{ pattern: domain, custom_domain: true }])
  assert.deepEqual(config.assets, {
    directory: './client',
    ...(folder === 'site' && { not_found_handling: '404-page' }),
  })
  assert.equal(config.main, undefined, 'Expected a static Kiem site')
  return { cwd, domain }
})

for (const { cwd, domain } of workspaces) {
  console.log((publish ? 'Publishing ' : 'Checking ') + domain)
  execFileSync('wrangler', ['deploy', '--config', 'dist/wrangler.jsonc', ...(publish ? [] : ['--dry-run'])],
    { cwd, stdio: 'inherit' })
}
