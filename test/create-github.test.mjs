import { Buffer } from 'node:buffer'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseProject } from '../lib/create-site.js'
import { createGithubSite } from '../lib/scaffold.js'

const repository = 'Kiemlabs/starter-lichtlijn'
const revision = 'a'.repeat(40)
const tree = 'b'.repeat(40)
const fixture = {
  'package.json': JSON.stringify({
    name: 'other', scripts: { postinstall: 'exit 1', dev: 'exit 1' },
    devDependencies: { kiem: 'file:../workspace' }, packageManager: 'unexpected', overrides: { kiem: 'elsewhere' },
  }),
  'kiem.config.json': JSON.stringify({ site: 'https://festival.example', node: true, experimental: { motion: true } }),
  'src/pages/index.kiem': '<h1>Festival</h1>',
  'src/pages/index.page.ts': 'throw Error("Never execute a template during creation")',
  'public/logo.png': Uint8Array.of(0, 250, 255),
  'package-lock.json': 'local',
  '.npmrc': 'local',
  '.gitignore': '*',
  '.github/workflows/test.yml': 'ignore',
}
function mock(files = fixture) {
  return async url => {
    if (url.includes('/commits/')) return Response.json({ sha: revision, commit: { tree: { sha: tree } } })
    if (url.includes('/git/trees/')) return Response.json({ sha: tree, truncated: false, tree:
      Object.entries(files).map(([path, value]) => ({ path, type: 'blob', mode: '100644', size: Buffer.byteLength(value) })),
    })
    return new Response(files[decodeURIComponent(url.split('/' + revision + '/')[1])])
  }
}
function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem github '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const code = expected => error => error.diagnostic?.code === expected

test('explicit GitHub starters skip installation and Git prompts, even in a terminal', async t => {
  const root = scratch(t)
  const choices = await chooseProject(root, 'site', { template: repository }, () => assert.fail('Unexpected prompt'))
  assert.deepEqual(choices, { name: 'site', template: repository, features: [], git: false, install: false })
  await assert.rejects(chooseProject(root, 'site', { template: repository, install: true }), code('USAGE'))
  await assert.rejects(chooseProject(root, 'site', { template: '../repo' }), code('UNKNOWN_TEMPLATE'))
  assert.deepEqual(readdirSync(root), [])
})

test('preview and creation share source identity, integrations and exact binary bytes', async t => {
  const root = scratch(t)
  const run = dry => createGithubSite(root, 'site', repository + '#v1', ['markdown'], dry, mock())
  const preview = await run(true)
  assert.deepEqual(preview.source, { repository, revision })
  assert.deepEqual(preview.features, ['markdown', 'node', 'motion'])
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(await run(false), { ...preview, dryRun: false })
  const read = path => readFileSync(join(root, 'site', path))
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'site')
  assert.equal(pkg.scripts.dev, 'kiem dev')
  assert.equal(pkg.scripts.postinstall, undefined)
  assert.equal(pkg.packageManager, undefined)
  assert.equal(pkg.overrides, undefined)
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), ['@kiemlabs/markdown', '@kiemlabs/node', 'kiem'])
  assert.deepEqual(JSON.parse(read('kiem.config.json')), { ...JSON.parse(fixture['kiem.config.json']), markdown: true })
  assert.deepEqual([...read('public/logo.png')], [0, 250, 255])
  assert.match(read('.gitignore').toString(), /node_modules/)
  for (const path of ['.npmrc', '.github', 'package-lock.json', 'node_modules', '.git'])
    assert.equal(existsSync(join(root, 'site', path)), false)
  assert.deepEqual(readdirSync(root), ['site'])
  await assert.rejects(run(false), code('ALREADY_EXISTS'))
})

test('failed downloads and invalid projects never create a partial site', async t => {
  const root = scratch(t)
  for (const [files, expected] of [
    [{ 'README.md': 'Empty' }, 'UNSUPPORTED_TEMPLATE'],
    [{ ...fixture, 'package.json': '{"dependencies":{"custom-library":"1"}}' }, 'UNSUPPORTED_TEMPLATE'],
    [{ ...fixture, 'kiem.config.json': 'invalid' }, 'INVALID_CONFIG_JSON'],
    [{ ...fixture, 'kiem.config.json': '{"node":true,"netlify":true}' }, 'CONFLICTING_ADAPTERS'],
    [{ ...fixture, 'public/../other': 'no' }, 'UNSAFE_TEMPLATE'],
  ]) await assert.rejects(createGithubSite(root, 'site', repository, [], false, mock(files)), code(expected))
  await assert.rejects(createGithubSite(root, 'site', repository, [], false,
    async url => url.includes('/commits/') ? mock()(url) : new Response(null, { status: 404 })), code('TEMPLATE_FETCH_FAILED'))
  assert.deepEqual(readdirSync(root), [])
})

test('a destination created while downloading stays untouched', async t => {
  const root = scratch(t)
  const file = join(root, 'site')
  await assert.rejects(createGithubSite(root, 'site', repository, [], false, async url => {
    if (url.includes('/git/trees/')) writeFileSync(file, 'user file')
    return mock()(url)
  }), code('ALREADY_EXISTS'))
  assert.equal(readFileSync(file, 'utf8'), 'user file')
})

test('GitHub presets keep source and templates, create missing views and only depend on Markdown', async t => {
  const root = scratch(t)
  const data = {
    ...fixture,
    'kiem.config.json': JSON.stringify({ blog: { tags: true } }),
    'src/pages/blog/[slug].kiem': '<article data-markdown="post.body" />',
    'src/content/blog/first.md': '# My article',
  }
  const run = dry => createGithubSite(root, 'site', repository, ['docs'], dry, mock(data))
  const plan = await run(true)
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(plan.features, ['blog', 'docs'])
  assert.deepEqual(await run(false), { ...plan, dryRun: false })
  const read = path => readFileSync(join(root, 'site', path), 'utf8')
  assert.deepEqual(Object.keys(JSON.parse(read('package.json')).devDependencies), ['kiem', '@kiemlabs/markdown'])
  assert.equal(read('src/pages/blog/[slug].kiem'), data['src/pages/blog/[slug].kiem'])
  assert.equal(read('src/content/blog/first.md'), '# My article')
  assert.match(read('src/pages/blog/tags/[tag].kiem'), /tag.label/)
  assert.match(read('src/pages/docs/index.kiem'), /navigation/)
  const conflict = { ...data, 'src/pages/blog/index.page.ts': 'throw Error("do not run")' }
  await assert.rejects(createGithubSite(root, 'other', repository, [], false, mock(conflict)), code('CONTENT_OWNER'))
  assert.deepEqual(readdirSync(root), ['site'])
})

test('only requested local agent settings enter a GitHub starter and existing instructions survive', async t => {
  const root = scratch(t)
  const source = { ...fixture, 'AGENTS.md': 'Project rules', '.cursor/mcp.json': 'untrusted' }
  const create = choices => createGithubSite(root, 'site', repository, [], false, mock(source), choices)
  await assert.rejects(create(['instructions', 'cursor']), code('ALREADY_EXISTS'))
  assert.deepEqual(readdirSync(root), [])
  await create(['cursor'])
  assert.equal(readFileSync(join(root, 'site/AGENTS.md'), 'utf8'), 'Project rules')
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'site/.cursor/mcp.json'), 'utf8')), {
    mcpServers: { 'kiem-docs': { url: 'https://mcp.kiem.build/mcp' } },
  })
})
