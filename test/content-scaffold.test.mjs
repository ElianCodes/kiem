import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { analyze, buildSite } from '../lib/build.js'
import { add, create, manageFeatures, readConfig } from '../lib/scaffold.js'
import { inspectFeatures } from '../lib/feature-packages.js'
import { inspectUses } from '../lib/feature-use.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-content-scaffold-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (name, value) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, value)
  }
  const read = name => readFileSync(join(root, name), 'utf8')
  return { root, write, read }
}

test('adding blog and docs previews missing HTML and one shared Markdown package, then builds without loaders', async t => {
  const { root, write, read } = project(t)
  const names = ['blog', 'docs']
  const plan = add(root, names, true, ['markdown'])
  assert.deepEqual(plan.providers.map(p => p.source), ['bundled', 'bundled', 'package'])
  assert.equal(plan.installPackages.length, 1)
  assert.match(plan.installPackages[0], /^@kiemlabs\/markdown@/)
  assert.ok(plan.files.includes('src/pages/docs/[topic].kiem'))
  assert.ok(!plan.files.includes('src/pages/blog/tags/[tag].kiem'))
  assert.deepEqual(readdirSync(root), [])
  assert.throws(() => add(root, names, false, ['markdown'], () => { throw new Error('offline') }),
    e => e.diagnostic.code === 'INTEGRATION_INSTALL_FAILED')
  assert.deepEqual(readdirSync(root), [])
  add(root, names)
  assert.match(read('src/pages/blog/[slug].kiem'), /data-markdown="post.body"/)
  assert.ok((await buildSite(root)).every(r => r.jsBytes === 0 && !r.loader))
  assert.match(read('dist/client/blog/index.html'), /No articles yet/)
  assert.match(read('dist/client/docs/getting-started/index.html'), /Next steps/)

  const edited = read('src/pages/blog/index.kiem').replace('<main>', '<main id="edited">')
  write('src/pages/blog/index.kiem', edited)
  write('src/content/blog/first.md', '---\ndate: 2026-01-02\ntags: [Design]\n---\n# First')
  write('src/content/blog/second.md', '---\ndate: 2026-01-03\n---\n# Second')
  const config = { blog: { tags: { indexFrom: 2 }, pageSize: 1, rss: true }, docs: true, site: 'https://example.org' }
  write('kiem.config.json', JSON.stringify(config))
  assert.deepEqual(add(root, names).files, ['src/pages/blog/tags/[tag].kiem'])
  assert.deepEqual(add(root, names).files, [])
  assert.equal(read('kiem.config.json'), JSON.stringify(config))
  assert.equal(read('src/pages/blog/index.kiem'), edited)
  await buildSite(root)
  assert.match(read('dist/client/blog/index.html'), /href="\/blog\/page\/2\/"/)
  assert.match(read('dist/client/blog/index.html'), /application\/rss\+xml/)
  assert.match(read('dist/client/blog/first/index.html'), /href="\/blog\/tags\/design\/"/)
  assert.match(read('dist/client/blog/tags/design/index.html'), /content="noindex"/)
  const reports = await analyze(root, { links: true })
  assert.ok(reports.every(r => r.jsBytes === 0 && !r.loader && r.links.every(l => l.kind !== 'broken')))
})

test('scaffolds reject ambiguous ownership and preserve hand-written overrides and project data on removal', async t => {
  const { root, write, read } = project(t)
  write('src/pages/blog/index.kiem', '<p>My custom page</p>')
  write('src/pages/blog/index.page.ts', 'throw new Error("never import")')
  assert.throws(() => add(root, ['blog']), e => e.diagnostic.code === 'CONTENT_OWNER')
  assert.deepEqual(readdirSync(root), ['src'])
  write('kiem.config.json', JSON.stringify({ blog: { excludeTemplates: ['blog/index.kiem'] } }))
  add(root, ['blog', 'docs'])
  assert.equal(read('src/pages/blog/index.kiem'), '<p>My custom page</p>')
  const inventory = inspectFeatures(root, readConfig(root), undefined, await inspectUses(root))
  assert.ok(inventory.providers.find(p => p.feature === 'blog').enabled)
  const blocked = await manageFeatures(root, 'remove', ['markdown'], true)
  assert.ok(blocked.blockers.some(b => b.reason === 'blog requires Markdown'))
  assert.ok(blocked.blockers.some(b => b.reason === 'docs requires Markdown'))
  await assert.rejects(manageFeatures(root, 'remove', ['blog']), e => e.diagnostic.code === 'INTEGRATION_IN_USE')
  write('src/content/blog/keep.md', '# Keep this')
  write('src/pages/blog/[slug].page.ts', 'export function paths() { return [] }')
  await manageFeatures(root, 'remove', ['blog'])
  assert.ok(readConfig(root).docs)
  assert.ok(readConfig(root).markdown)
  assert.equal(read('src/content/blog/keep.md'), '# Keep this')
  assert.equal(read('src/pages/blog/index.kiem'), '<p>My custom page</p>')
  assert.equal(read('src/pages/blog/index.page.ts'), 'throw new Error("never import")')
})

test('create supports both content presets with a single matching Markdown dependency', t => {
  const { root, read } = project(t)
  const options = { features: ['blog', 'docs'] }
  const plan = create(root, 'garden', true, options, ['markdown'])
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(create(root, 'garden', false, options, ['markdown']).files, plan.files)
  assert.deepEqual(Object.keys(JSON.parse(read('garden/package.json')).devDependencies), ['kiem', '@kiemlabs/markdown'])
  assert.match(read('garden/src/pages/docs/index.kiem'), /navigation/)
  assert.match(read('garden/src/pages/blog/index.kiem'), /posts/)
})
