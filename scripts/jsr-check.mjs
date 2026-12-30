// Local feasibility check only. No package is registered, uploaded or added
// to the release list. Reuse the npm manifest's version and the same lexer.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import npm from '../package.json' with { type: 'json' }
import { tokenize } from '../lib/highlight.js'
import { examples } from '../test/fixtures/highlight.mjs'

const scratch = mkdtempSync(join(tmpdir(), 'kiem-jsr-'))
const candidate = join(scratch, 'candidate')
const noDeps = ['--no-remote', '--no-npm']
const run = (cwd, executable, args) => execFileSync(executable, args, { cwd, encoding: 'utf8' })

try {
  mkdirSync(candidate)
  copyFileSync(new URL('../src/highlight.ts', import.meta.url), join(candidate, 'highlight.ts'))
  copyFileSync(new URL('../LICENSE', import.meta.url), join(candidate, 'LICENSE'))
  writeFileSync(join(candidate, 'deno.json'), JSON.stringify({
    name: '@kiemlabs/highlight', version: npm.version, license: npm.license, exports: './highlight.ts',
  }))
  writeFileSync(join(candidate, 'README.md'), '# Kiem highlighting\n\nLocal feasibility fixture for kiem/highlight.\n')
  run(candidate, 'deno', ['check', ...noDeps, 'highlight.ts'])
  const docs = JSON.parse(run(candidate, 'deno', ['doc', '--json', ...noDeps, 'highlight.ts']))
  const api = Object.values(docs.nodes)[0].symbols.find(s => s.name === 'tokenize')
  assert.ok(api.declarations[0].jsDoc.doc)

  const inputs = examples.map(e => e.source)
  const expected = inputs.map(source => tokenize(source, 'kiem'))
  const consumer = `import { tokenize } from '../candidate/highlight.ts'
const sources = ${JSON.stringify(inputs)}
console.log(JSON.stringify(sources.map(source => tokenize(source, 'kiem'))))
`
  for (const runtime of ['node', 'deno']) {
    const dir = join(scratch, runtime)
    mkdirSync(dir)
    writeFileSync(join(dir, 'consumer.ts'), consumer)
    const args = runtime === 'node' ? [] : ['run', '--check', '--no-prompt', ...noDeps]
    const actual = JSON.parse(run(dir, runtime, [...args, 'consumer.ts']))
    assert.deepEqual(actual, expected)
    console.log('PASS', runtime, npm.version, '·', inputs.length, 'examples match npm output')
  }
  run(candidate, 'jsr', ['publish', '--dry-run'])
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
