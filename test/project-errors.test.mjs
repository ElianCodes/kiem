import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { DiagnosticError, DiagnosticGroup } from '../lib/diagnostic.js'
import { discover } from '../lib/project.js'
import { add, make, readConfig } from '../lib/scaffold.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-errors-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, value) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, value)
  }
  return { root, write }
}

test('discovery aggregates syntax errors in independent files before importing loaders', async (t) => {
  const { root, write } = project(t)
  write('src/components/Card.kiem', '<article>')
  write('src/pages/bad.kiem', '<main></div>')
  write('src/pages/index.kiem', '<Card />')
  write('src/pages/index.page.ts', '')
  let loaded = false
  await assert.rejects(discover(root, async () => { loaded = true }), (error) => {
    assert.ok(error instanceof DiagnosticGroup)
    assert.deepEqual(error.errors.map((e) => e.diagnostic.file), ['src/components/Card.kiem', 'src/pages/bad.kiem'])
    assert.equal(error.errors[1].diagnostic.route, '/bad')
    return true
  })
  assert.equal(loaded, false)
})

test('shared component typos point at the usage with one suggested definition', async (t) => {
  const { root, write } = project(t)
  write('src/components/Newsletter.kiem', '<form></form>')
  write('src/components/Wrapper.kiem', '<section>\r\n  <Newsleter />\r\n</section>')
  write('src/pages/index.kiem', '<Wrapper />')
  write('src/pages/news.kiem', '<Wrapper />')
  await assert.rejects(discover(root, async () => ({})), (error) => {
    assert.ok(error instanceof DiagnosticError)
    const d = error.diagnostic
    assert.equal(d.code, 'UNKNOWN_COMPONENT')
    assert.equal(d.file, 'src/components/Wrapper.kiem')
    assert.deepEqual([d.line, d.column, d.endColumn], [2, 4, 13])
    assert.equal(d.suggestion, 'Newsletter')
    assert.equal(d.related[0].file, 'src/components/Newsletter.kiem')
    return true
  })
})

test('component cycles locate both ends of a recursive dependency', async (t) => {
  const { root, write } = project(t)
  write('src/components/Alpha.kiem', '<Beta />')
  write('src/components/Beta.kiem', '<div>\n<Alpha />\n</div>')
  write('src/pages/index.kiem', '<Alpha />')
  await assert.rejects(discover(root, async () => ({})), (error) => {
    const d = error.diagnostic
    assert.equal(d.code, 'COMPONENT_CYCLE')
    assert.equal(d.file, 'src/components/Beta.kiem')
    assert.equal(d.line, 2)
    assert.equal(d.related[0].file, 'src/components/Alpha.kiem')
    assert.equal(d.related[0].line, 1)
    assert.match(d.message, /Alpha → Beta → Alpha/)
    return true
  })
})

test('ambiguous routes identify both files regardless of parameter spelling', async (t) => {
  const { root, write } = project(t)
  write('src/pages/[slug].kiem', '<main></main>')
  write('src/pages/[item].html', '<main></main>')
  await assert.rejects(discover(root, async () => ({})), (error) => {
    const d = error.diagnostic
    assert.equal(d.code, 'DUPLICATE_ROUTE')
    assert.deepEqual([d.file, d.related[0].file].sort(), ['src/pages/[item].html', 'src/pages/[slug].kiem'])
    return true
  })
})

test('loader errors carry the route, the actual file and a repair hint', async (t) => {
  const { root, write } = project(t)
  write('src/pages/blog/[slug].kiem', '<p>Hello</p>')
  const loader = 'src/pages/blog/[slug].page.mjs'
  write(loader, '')
  const failed = () => { throw new Error('No entries available') }
  for (const [factory, code, hint] of [
    [failed, 'LOADER_IMPORT', /imports/],
    [() => ({ paths: failed }), 'PATHS_FAILED', /paths\(\)/],
    [() => ({}), 'MISSING_PATHS', /slug: "hello"/],
    [() => ({ paths: () => [{ slug: 'news' }, {}] }), 'INVALID_PATH_PARAMS', /paths\(\)\[1\]/],
  ]) {
    await assert.rejects(discover(root, factory), (error) => {
      const d = error.diagnostic
      assert.equal(d.code, code)
      assert.equal(d.route, '/blog/[slug]')
      assert.equal(d.file, loader)
      assert.match(d.hint, hint)
      return true
    })
  }
})

test('configuration and generator diagnostics avoid quoting configuration values', (t) => {
  const { root, write } = project(t)
  assert.throws(() => add(root, ['markdwon']), ({ diagnostic }) =>
    diagnostic.code === 'UNKNOWN_FEATURE' && diagnostic.suggestion === 'markdown')
  assert.throws(() => make(root, 'layuot', 'Shell'), ({ diagnostic }) =>
    diagnostic.code === 'UNKNOWN_GENERATOR' && diagnostic.suggestion === 'layout')
  write('kiem.config.json', '{\r\n  "node" : "private-value"\r\n}')
  assert.throws(() => readConfig(root), (error) => {
    const d = error.diagnostic
    assert.equal(d.code, 'INVALID_FEATURE_FLAG')
    assert.deepEqual([d.line, d.column, d.endColumn], [2, 3, 9])
    assert.doesNotMatch(JSON.stringify(d), /private-value/)
    return true
  })
  write('kiem.config.json', '{"node": private-value}')
  assert.throws(() => readConfig(root), (error) => {
    assert.equal(error.diagnostic.code, 'INVALID_CONFIG_JSON')
    assert.doesNotMatch(JSON.stringify(error.diagnostic), /private-value/)
    return true
  })
})
