import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createApp } from '../lib/http.js'
import { planPublication } from '../lib/publication.js'
import { renderPage } from '../lib/route.js'
import { discover } from '../lib/project.js'

const template = 'blog/[slug].kiem'
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-editions-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const write = (file, body) => writeFileSync(join(root, file), body)
  mkdirSync(join(root, 'src/pages/blog'), { recursive: true })
  write('src/pages/' + template, '<main><h1>{{ title }}</h1></main>')
  write('kiem.config.json', '{"site":"https://example.org"}')
  const entries = [
    ['en', '/blog/building-kiem', 'Building Kiem'],
    ['nl', '/nl/artikels/kiem-bouwen', 'Kiem bouwen'],
    ['fr', '/fr/articles/creer', 'Private text'],
  ].map(([locale, path, title]) => ({
    template, path, params: { slug: 'original' }, data: { title }, draft: locale === 'fr',
    edition: { id: 'building-kiem', sourceSet: 'blog', locale, version: null },
    sources: ['src/content/blog/' + locale + '.md'],
  }))
  return { root, entries, providers: [{ templates: [template], entries }], write }
}

test('published paths retain original parameters, editions, source locations and version boundaries', async t => {
  const { root, providers, entries } = fixture(t)
  const [route] = await discover(root, async () => ({}), undefined, providers)
  const nl = route.bindings.get(entries[1].path)
  assert.equal(nl.routeId, 'blog/[slug]')
  assert.equal(nl.edition.id, 'building-kiem')
  assert.equal(nl.href, '/nl/artikels/kiem-bouwen/')
  assert.equal(nl.output, '/nl/artikels/kiem-bouwen/index.html')
  assert.ok([nl, nl.params, nl.edition, nl.sources].every(Object.isFrozen))
  assert.equal(nl.params.slug, 'original')
  const html = await renderPage({ ...route, binding: { ...nl, data: undefined } }, { load: ({ params, path }) => ({ title: params.slug + path }) },
    nl.params, '')
  assert.match(html, /original\/nl\/artikels\/kiem-bouwen\//)
  entries.push(...['main', 'alpha.9'].flatMap(version => entries.slice(0, 2).map(row => ({
    ...row, edition: { ...row.edition, sourceSet: 'docs', version }, path: '/docs/' + version.replace('.', '-') + row.path,
  }))))
  const plan = planPublication(providers)
  for (const binding of plan.templates.get('src/pages/' + template)) {
    const siblings = plan.translations(binding)
    assert.deepEqual(siblings.map(b => b.edition.locale), ['en', 'nl'])
    assert.ok(siblings.every(b => b.edition.version === binding.edition.version))
  }
  assert.throws(() => planPublication([{ templates: [template], entries: [
    entries[0], { ...entries[0], draft: true, sources: ['second.md'] },
  ] }]), e => e.diagnostic.code === 'CONTENT_DUPLICATE_EDITION' && e.diagnostic.file === 'second.md'
    && e.diagnostic.related[0].file === entries[0].sources[0])
})

test('check, build and preview agree after a rename, failed collision and withdrawal', async t => {
  const { root, providers, entries } = fixture(t)
  const preview = createApp(join(root, 'dist/client'), async () => undefined)
  const get = path => preview(new Request('https://example.org' + path))
  const checked = await analyze(root, { providers, links: true })
  assert.deepEqual(checked.map(r => r.path), entries.slice(0, 2).map(e => e.path))
  const built = await buildSite(root, providers)
  assert.deepEqual(built.map(r => r.path), checked.map(r => r.path))
  const old = entries[1].path
  assert.match(await (await get(old)).text(), /Kiem bouwen/)
  assert.equal((await get(entries[2].path)).status, 404)
  assert.doesNotMatch(readFileSync(join(root, 'dist/kiem-manifest.json'), 'utf8'), /Private text|\.md|articles/)
  entries[1].sources = ['src/content/moved.md']
  entries[1].path = entries[0].path
  await assert.rejects(buildSite(root, providers), e => e.diagnostic.code === 'DUPLICATE_OUTPUT'
    && e.diagnostic.file === 'src/content/moved.md' && e.diagnostic.related[0].file === entries[0].sources[0])
  assert.equal((await get(old)).status, 200)
  entries[1].path = '/nl/artikels/nieuw'
  await buildSite(root, providers)
  assert.equal((await get(old)).status, 404)
  assert.equal((await get(entries[1].path)).status, 200)
  entries[1].draft = true
  await buildSite(root, providers)
  assert.equal((await get(entries[1].path)).status, 404)
  assert.equal((await get(entries[0].path)).status, 200)
})

test('single-language paths keep named parameters and never infer an origin', async t => {
  const { root, write } = fixture(t)
  write('src/pages/blog/[slug].page.ts', `export const paths = () => [{ slug: 'one', extra: 'unrelated' }]
    export function load({ params, path, site }) {
      return { title: [Object.keys(params).join(','), params.slug, path, site ?? 'absent'].join(' ') }
    }`)
  for (const site of ['https://example.org', undefined]) {
    write('kiem.config.json', JSON.stringify({ site }))
    await buildSite(root)
    const html = readFileSync(join(root, 'dist/client/blog/one/index.html'), 'utf8')
    assert.ok(html.includes('slug one /blog/one/ ' + (site || 'absent')))
  }
})

test('dev resolves a translated base without rematching the template', { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
  const { root, entries, providers } = fixture(t)
  const detail = entries[1]
  providers[0].artifacts = [{ owner: 'blog', path: detail.path + '.md', mediaType: 'text/markdown',
    sources: detail.sources, edition: detail.edition, content: '# Kiem bouwen' }]
  const dev = await createDevServer(root, 0, false, providers)
  try {
    await dev.listen()
    const get = path => fetch('http://127.0.0.1:' + dev.httpServer.address().port + path)
    assert.match(await (await get(entries[1].path)).text(), /Kiem bouwen/)
    const article = detail.path + '.md'
    assert.equal(await (await get(article)).text(), '# Kiem bouwen')
    providers[0].artifacts = []
    entries[1].draft = true
    assert.equal((await get(entries[1].path)).status, 404)
    assert.equal((await get(article)).status, 404)
  } finally { await dev.close() }
})

test('public files require the precise published locale and version, even with a live sibling', async t => {
  const { root, entries, providers } = fixture(t)
  const [english, dutch, french] = entries
  const pinned = { ...dutch, edition: { ...dutch.edition, version: 'alpha.9' },
    path: '/v9/nl/handleiding', data: { title: 'Pinned' } }
  entries.push(pinned)
  const artifact = entry => ({
    owner: 'blog', path: entry.path + '.md', mediaType: 'text/markdown', sources: entry.sources,
    content: '# ' + entry.data.title, edition: { ...entry.edition },
  })
  const exports = providers[0].artifacts = [english, dutch, pinned].map(artifact)
  const preview = createApp(join(root, 'dist/client'), async () => undefined)
  const get = item => preview(new Request('https://example.org' + item.path + '.md'))
  await buildSite(root, providers)
  for (const item of [english, dutch, pinned]) {
    const response = await get(item)
    assert.match(response.headers.get('content-type'), /text\/markdown/)
    assert.equal(await response.text(), '# ' + item.data.title)
  }
  exports.push(artifact(french))
  await assert.rejects(analyze(root, { providers }), e => e.diagnostic.code === 'CONTENT_ARTIFACT_EDITION')
  exports.pop()
  dutch.draft = true
  await assert.rejects(buildSite(root, providers), e => e.diagnostic.code === 'CONTENT_ARTIFACT_EDITION')
  assert.equal((await get(dutch)).status, 200)
  exports.splice(1, 1)
  await buildSite(root, providers)
  assert.equal((await get(dutch)).status, 404)
  assert.equal((await get(french)).status, 404)
  assert.equal(await (await get(pinned)).text(), '# Pinned')
  assert.equal(await (await get(english)).text(), '# Building Kiem')
})
