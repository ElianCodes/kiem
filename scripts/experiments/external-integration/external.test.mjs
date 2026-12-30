import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { plan } from './host.mjs'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const { version } = JSON.parse(readFileSync(join(repo, 'package.json')))
const ink = 'example-ink'
const paper = 'example-paper'
const both = { [paper]: '/paper.css', [ink]: '/ink.css' }

function project(t) {
  const temp = join(repo, '.kiem')
  mkdirSync(temp, { recursive: true })
  const root = mkdtempSync(join(temp, 'integration-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const put = (path, source) => {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }
  const install = (name, source, peer = version) => {
    const dir = 'node_modules/' + name
    put(dir + '/package.json', JSON.stringify({
      name, type: 'module', exports: './index.js', peerDependencies: { '@kiemlabs/kiem': peer },
    }))
    if (source) put(dir + '/index.js', source)
  }
  return { root, put, install }
}

test('a separate CSS provider typechecks against package exports and feeds a normal build', async t => {
  const { root, put, install } = project(t)
  const modules = join(root, 'node_modules')
  // Copy the declarations behind the packages' real export maps. No paths mapping.
  for (const file of ['package.json', 'lib'])
    cpSync(join(repo, file), join(modules, '@kiemlabs/kiem', file), { recursive: true })
  for (const file of ['package.json', 'index.d.mts'])
    cpSync(join(repo, 'packages/tailwind', file), join(modules, '@kiemlabs/tailwind', file))
  install(ink)
  install(paper, "export const assets = async () => ({ stylesheet: 'body{background:white}' })")
  put('node_modules/' + ink + '/index.ts', readFileSync(new URL('ink.ts', import.meta.url)))
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'), '--module', 'NodeNext', '--target', 'ES2023',
    '--strict', '--skipLibCheck', '--noEmitOnError', '--types', 'node', 'index.ts',
  ], { cwd: join(modules, ink), stdio: 'inherit' })

  put('ink.txt', '#164832\n')
  const result = await plan(root, both)
  assert.deepEqual(result, { assets: [
    { name: ink, url: '/ink.css', stylesheet: 'body{color:#164832}' },
    { name: paper, url: '/paper.css', stylesheet: 'body{background:white}' },
  ] })
  assert.deepEqual(await plan(root, { [ink]: '/ink.css', [paper]: '/paper.css' }), result)
  // Preparation is explicit. Kiem simply sees public files and ordinary HTML.
  for (const item of result.assets) put('public' + item.url, item.stylesheet)
  const links = result.assets.map(item => '<link rel="stylesheet" href="' + item.url + '">')
  put('src/pages/index.kiem', links.join('') + '<p>Ink</p>')
  const build = JSON.parse(execFileSync(process.execPath, [join(repo, 'bin/kiem.mjs'), 'build', '--json', '--root', root]))
  assert.equal(build.routes[0].jsBytes, 0)
  assert.deepEqual(build.routes[0].stylesheets,
    result.assets.map(item => ({ source: item.url, bytes: Buffer.byteLength(item.stylesheet) })))

  put('ink.txt', 'bad🎨')
  const { diagnostic } = await plan(root, both)
  assert.deepEqual([diagnostic.code, diagnostic.phase, diagnostic.file], ['TRIAL_INK', 'build', 'ink.txt'])
  assert.deepEqual([diagnostic.line, diagnostic.column, diagnostic.endColumn], [1, 1, 6])
  assert.match(diagnostic.message, /example-ink/)
  assert.match(diagnostic.hint, /#164832/)
  assert.equal(readFileSync(join(root, 'dist/client/ink.css'), 'utf8'), result.assets[0].stylesheet)
  put('ink.txt', '#224466')
  assert.equal((await plan(root, both)).assets[0].stylesheet, 'body{color:#224466}')
})

test('duplicate ownership is deterministic and includes existing site assets', async t => {
  const { root, install } = project(t)
  install(ink)
  install(paper)
  const url = '/theme.css'
  const first = await plan(root, { [paper]: url, [ink]: url })
  assert.deepEqual(await plan(root, { [ink]: url, [paper]: url }), first)
  assert.equal(first.diagnostic.code, 'TRIAL_CONFLICT')
  assert.match(first.diagnostic.message, /example-paper and example-ink both own \/theme.css/)
  assert.match((await plan(root, both, new Map([['/ink.css', 'site']]))).diagnostic.message, /example-ink and site/)
})

test('a later incompatible package prevents all imports and a hook failure drops partial results', async t => {
  const { root, install } = project(t)
  install(ink, "throw new Error('must not import')")
  assert.equal((await plan(root, both)).diagnostic.code, 'TRIAL_INCOMPATIBLE')
  install(paper, "throw new Error('must not import')", '0.0.0')
  const { diagnostic } = await plan(root, both)
  assert.equal(diagnostic.code, 'TRIAL_INCOMPATIBLE')
  assert.equal(diagnostic.phase, 'config')
  assert.equal(diagnostic.file, 'node_modules/example-paper/package.json')
  assert.ok(diagnostic.hint.includes(version))
  install(ink, "export const assets = async () => ({ stylesheet: 'p{}' })")
  install(paper, "export const assets = async () => { throw new Error('private detail') }")
  const failed = await plan(root, both)
  assert.equal(failed.assets, undefined)
  assert.equal(failed.diagnostic.code, 'TRIAL_FAILURE')
  assert.match(failed.diagnostic.message, /example-paper/)
  assert.doesNotMatch(JSON.stringify(failed), /private detail/)
})

test('only selected packages run and malformed CSS results are rejected', async t => {
  const { root, install } = project(t)
  install(ink, "export const assets = async () => ({ stylesheet: 42 })")
  assert.deepEqual(await plan(root, {}), { assets: [] })
  const failed = await plan(root, { [ink]: '/ink.css' })
  assert.equal(failed.diagnostic.code, 'TRIAL_FAILURE')
  assert.match(failed.diagnostic.message, /example-ink/)
})
