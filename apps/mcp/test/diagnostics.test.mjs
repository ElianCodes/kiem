import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { assertKey } from '../../../lib/client.js'
import { reference, scan } from '../../../scripts/docs/diagnostics.mjs'
import { git, root } from '../../../scripts/docs/index.mjs'
import schema from '../../../diagnostics.schema.json' with { type: 'json' }
import catalog from '../src/diagnostics.json' with { type: 'json' }
import indexes from '../src/indexes.json' with { type: 'json' }

test('versioned diagnostic locations match the public reference and include the alpha.4 baseline', () => {
  assert.deepEqual(Object.keys(catalog), indexes.map(i => i.version))
  const first = indexes.find(i => i.version === '0.0.1-alpha.4')
  const literal = new Set(git('grep', '-hoE', "issue\\('[A-Z_0-9]+'", first.revision, '--', 'src/*.ts')
    .trim().split('\n').map(s => s.split("'")[1]))
  assert.equal(literal.size, 83)
  for (const code of literal) assert.ok(catalog[first.version][code], code)
  for (const codes of Object.values(catalog)) {
    assert.equal(codes.SERVER_ERROR, undefined) // Internal server log fallback.
    for (const [code, entries] of Object.entries(codes)) {
      assert.match(code, /^[A-Z][A-Z_0-9]*$/)
      for (const [phase, location] of Object.entries(entries)) {
        assert.ok(schema.$defs.diagnostic.properties.phase.enum.includes(phase), phase)
        assert.deepEqual(Object.keys(location), ['file', 'line'])
        assert.match(location.file, /^(src\/[\w/-]+\.ts|packages\/[\w-]+\/index\.mjs)$/)
        assert.ok(Number.isInteger(location.line) && location.line > 0)
      }
    }
  }
  assert.equal(catalog.main.SERVER_BUILD.build.file, 'packages/node/index.mjs')
  assert.equal(catalog.main.WORKER_BUILD.build.file, 'packages/cloudflare/index.mjs')
  assert.equal(catalog.main.VERCEL_ROUTE_LIMIT.build.file, 'packages/vercel/index.mjs')
  assert.equal(catalog[first.version].VERCEL_ROUTE_LIMIT, undefined)
  assert.deepEqual(Object.keys(catalog.main.IMPLICIT_FORM_SUBMIT).sort(), ['check', 'lint'])
  assert.deepEqual(Object.keys(catalog.main.REDIRECT_LOOP), ['config'])
  const expected = readFileSync(root + 'docs/diagnostic-codes.md', 'utf8')
  const remedies = [...expected.matchAll(/^## (\w+)\n\n\[Remedy\]\(([^)]+)\)/gm)]
  assert.deepEqual(remedies.map(match => match[1]), ['INVALID_SHOW', 'MISSING_STATE', 'UNKNOWN_PROPERTY', 'UNKNOWN_STATE_KEY'])
  for (const [, code, href] of remedies) {
    const url = new URL(href)
    assert.equal(url.origin, 'https://kiem.build')
    const html = readFileSync(join(root, 'site/dist/client', url.pathname, 'index.html'), 'utf8')
    assert.ok(JSDOM.fragment(html).getElementById(url.hash.slice(1)), code)
  }
  assert.ok(reference(catalog) === expected, 'Run node scripts/docs/diagnostics.mjs --write and review the code and phase changes.')
})

test('new, renamed, removed and unrecognized emitters cannot silently keep a stale reference', () => {
  const file = 'src/topic.ts'
  const generate = text => {
    const main = {}
    for (const { code, phase, line } of scan(file, text)) (main[code] ??= {})[phase] = { file, line }
    return reference({ main })
  }
  const fixture = "issue('ORIGINAL', 'compile', 'private fixture')"
  const before = generate(fixture)
  assert.match(before, /## ORIGINAL\n/)
  assert.doesNotMatch(before, /private fixture/)
  for (const edited of ['', fixture.replace('ORIGINAL', 'NEW_CODE'), fixture.replace('compile', 'render'),
    fixture + "\nissue('ADDED', 'compile', 'message')"])
    assert.notEqual(generate(edited), before)
  assert.doesNotMatch(generate('// ' + fixture), /## ORIGINAL/)
  assert.throws(() => generate("issue(variable, 'check', message)"), /Review diagnostic emitter/)
})

test('real CLI, state, scaffold, project and budget failures match registered phases', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'kiem-diagnostic-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  mkdirSync(join(cwd, 'src/pages'), { recursive: true })
  const check = (code, phase, ...args) => {
    const result = spawnSync(process.execPath, [root + 'bin/kiem.mjs', ...args, '--json'], { cwd, encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr)
    const { diagnostics, error } = JSON.parse(result.stdout)
    assert.ok(diagnostics.some(d => d.code === code && d.phase === phase), result.stdout)
    assert.ok(catalog.main[code][phase])
    if (error.code !== code) assert.ok(catalog.main[error.code].cli)
  }
  const page = body => writeFileSync(join(cwd, 'src/pages/index.kiem'), body)
  assert.throws(() => assertKey({}, 'foo'), ({ diagnostic: d }) =>
    d.code === 'UNKNOWN_STATE_KEY' && d.phase === 'client' && !!catalog.main[d.code][d.phase])
  check('USAGE', 'cli', 'unsupported-command')
  check('INVALID_COMPONENT_NAME', 'scaffold', 'make', 'component', 'lowercase')
  page('<p data-show="ready">Ready</p>')
  check('MISSING_STATE', 'validate', 'check')
  page('<script>console.log(1)</script>')
  check('JS_BUDGET', 'check', 'check', '--max-js', '0')
  page('<script src="https://example.invalid/client.js"></script>')
  check('UNMEASURED_JS', 'check', 'check', '--max-js', '0')
  mkdirSync(join(cwd, 'src/components'))
  writeFileSync(join(cwd, 'src/components/lowercase.kiem'), '<div></div>')
  check('INVALID_COMPONENT_NAME', 'project', 'check')
})
