import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { manageFeatures } from '../lib/scaffold.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const markdown = '@kiemlabs/markdown'
const registry = ['node', 'cloudflare', 'vercel', 'netlify', 'markdown', 'tailwind']
const unused = () => assert.fail('Unexpected install')
const code = id => error => error.diagnostic?.code === id

function project(t, settings, dependencies = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-features-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const write = (file, value) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), typeof value === 'string' ? value : JSON.stringify(value))
  }
  write('kiem.config.json', settings)
  write('package.json', { private: true, packageManager: 'npm@11.0.0', ...dependencies })
  const read = file => readFileSync(join(root, file), 'utf8')
  const json = file => JSON.parse(read(file))
  const config = () => json('kiem.config.json')
  const manifest = () => json('package.json')
  const command = (cmd, features, dry = false, install = unused) => manageFeatures(root, cmd, features, dry, registry, install)
  return { write, read, config, manifest, command, root }
}

test('updates exact pins together, repairs missing entries and never silently enables a disabled feature', async t => {
  const settings = { markdown: false, tailwind: true, custom: 1 }
  const p = project(t, settings, { dependencies: { [markdown]: '0.0.0' } })
  const features = ['tailwind', 'markdown', 'tailwind', 'motion', 'node']
  const preview = await p.command('update', features, true)
  assert.deepEqual(preview.updated, ['tailwind', 'markdown'])
  assert.deepEqual(preview.files, ['package.json', 'package-lock.json'])
  assert.equal(p.manifest().dependencies[markdown], '0.0.0')
  let calls = 0
  await p.command('update', features, false, (root, manager) => {
    calls++
    assert.equal(manager, 'npm')
    assert.equal(p.manifest().dependencies[markdown], version)
    assert.deepEqual(p.manifest().devDependencies, { '@kiemlabs/tailwind': version })
    for (const name of [markdown, '@kiemlabs/tailwind']) {
      const dir = 'node_modules/' + name
      p.write(dir + '/package.json', { name, version, main: 'index.js' })
      p.write(dir + '/index.js', 'throw Error("do not import")')
    }
  })
  assert.equal(calls, 1)
  assert.deepEqual(p.config(), settings)
  assert.deepEqual((await p.command('update', features)).files, [])
})

test('custom specs, workspaces and shared dependencies are protected', async t => {
  for (const fields of [
    { dependencies: { [markdown]: '0.0.0' } },
    { devDependencies: { [markdown]: '^1.0.0' } },
    { devDependencies: { [markdown]: 'workspace:*' } },
    { devDependencies: { [markdown]: 'file:../other' } },
    { devDependencies: { [markdown]: version }, peerDependencies: { [markdown]: '*' } },
    { devDependencies: { [markdown]: version }, scripts: { extra: 'tool ' + markdown } },
  ]) {
    const p = project(t, { markdown: true, unrelated: true }, fields)
    const source = p.read('package.json')
    if (fields.devDependencies && !fields.scripts)
      await assert.rejects(p.command('update', ['markdown']), code('INTEGRATION_VERSION_CONFLICT'))
    assert.deepEqual((await p.command('remove', ['markdown'])).retained, [markdown])
    assert.equal(p.read('package.json'), source)
    assert.deepEqual(p.config(), { unrelated: true })
  }
  const p = project(t, { markdown: true }, { devDependencies: { [markdown]: version } })
  p.write('src/other.ts', 'import { example } from "@kiemlabs/markdown"')
  assert.deepEqual((await p.command('remove', ['markdown'])).retained, [markdown])
  assert.equal(p.manifest().devDependencies[markdown], version)
  const workspace = project(t, { markdown: true }, { devDependencies: { [markdown]: version }, workspaces: ['apps/*'] })
  await assert.rejects(workspace.command('remove', ['markdown']), code('WORKSPACE_INSTALL'))
  assert.ok(workspace.config().markdown)
})

test('a failed removal restores manifest and lock, then a retry disables only selected flags', async t => {
  const flags = { markdown: true, experimental: { motion: true, keep: 42 }, node: true }
  const p = project(t, flags, { devDependencies: { [markdown]: version, keep: 'file:../other' } })
  p.write('package-lock.json', 'original lock\n')
  const previous = p.read('package.json')
  const selected = ['markdown', 'motion']
  await assert.rejects(p.command('remove', selected, false, () => {
    assert.deepEqual(p.config(), flags)
    p.write('package-lock.json', '{}')
    throw new Error('private-error')
  }), error => code('INTEGRATION_INSTALL_FAILED')(error) && !JSON.stringify(error).includes('private-error'))
  assert.equal(p.read('package.json'), previous)
  assert.equal(p.read('package-lock.json'), 'original lock\n')
  assert.deepEqual(p.config(), flags)
  await p.command('remove', selected, false, () => {
    assert.deepEqual(p.manifest().devDependencies, { keep: 'file:../other' })
    p.write('package-lock.json', '{}')
  })
  assert.deepEqual(p.config(), { experimental: { keep: 42 }, node: true })
  assert.deepEqual((await p.command('remove', selected)).files, [])
})

test('require an adapter for endpoints, declared server exports, unknown loaders and routing policy', async t => {
  for (const [file, text] of [
    ['api/example.ts', 'export function GET() {}'],
    ['index.page.ts', 'export const render="request"'],
    ['index.page.ts', 'export function POST() {}'],
    ['index.page.ts', 'export * from "./unknown"'],
  ]) {
    const p = project(t, { node: true, cloudflare: true })
    p.write('src/pages/index.kiem', '<p>Home</p>')
    p.write('src/pages/' + file, 'throw new Error("never execute")\n' + text)
    const preview = await p.command('remove', ['node', 'cloudflare'], true)
    assert.equal(preview.blockers[0].file, 'src/pages/' + file)
    await assert.rejects(p.command('remove', ['node', 'cloudflare']), code('INTEGRATION_IN_USE'))
    await p.command('remove', ['node'])
    assert.deepEqual(p.config(), { cloudflare: true })
  }
  for (const settings of [
    { node: true, trailingSlash: 'always' },
    { netlify: true, redirects: [{ from: '/old', to: '/', status: 301 }] },
    { cloudflare: true, cloudflareBindings: {} },
    { cloudflare: true, cloudflareDomain: 'example.com' },
  ]) {
    const p = project(t, settings)
    await assert.rejects(p.command('remove', [Object.keys(settings)[0]]), code('INTEGRATION_IN_USE'))
    assert.deepEqual(p.config(), settings)
  }
})

test('markup checks ignore comments and scripts but protect layouts, components, pages and styles', async t => {
  const p = project(t, { experimental: { motion: true }, tailwind: true, markdown: true })
  p.write('src/pages/index.kiem', '<!-- data-markdown --><script>let s = "data-scroll"</script>')
  p.write('src/components/Card.kiem', '<p>Read</p>\n<section DATA-MARKDOWN="body"></section>')
  p.write('src/layouts/Page.kiem', '<main data-scroll="fade-up"><slot /></main>')
  p.write('src/pages/style.kiem', '<link rel="stylesheet" href="/_kiem/tailwind-abc123def456.css">')
  p.write('src/styles/tailwind.css', '@theme {}')
  const names = ['markdown', 'motion', 'tailwind']
  const plan = await p.command('remove', names, true)
  assert.deepEqual(plan.blockers.map(b => b.file), [
    'src/components/Card.kiem', 'src/layouts/Page.kiem', 'src/styles/tailwind.css', 'src/pages/style.kiem',
  ])
  assert.equal(plan.blockers[0].line, 2)
  await assert.rejects(p.command('remove', names), code('INTEGRATION_IN_USE'))
  assert.equal(p.read('src/styles/tailwind.css'), '@theme {}')
  assert.deepEqual(readdirSync(p.root).sort(), ['kiem.config.json', 'package.json', 'src'])
})
