import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { main } from '../lib/cli.js'
import { analyzeProject } from '../lib/build.js'
import { contentTemplates } from '../lib/content-templates.js'
import { translatedRoute } from '../lib/content-inspection.js'
import { analyzeDocument, templateBindings } from '../lib/editor.js'
import { completions } from '../lib/editor-features.js'
import { editorDiagnostic } from '../lib/lsp.js'

const index = 'src/pages/blog/index.kiem'
const template = contentTemplates['blog/index.kiem']
const config = { site: 'https://example.org', blog: { base: '/articles', source: 'articles', rss: true, markdown: true } }
function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-inspection-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(file, value) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), typeof value === 'string' ? value : JSON.stringify(value))
  }
  write('kiem.config.json', config)
  write(index, template)
  write('src/pages/blog/[slug].kiem', contentTemplates['blog/[slug].kiem'])
  write('articles/.gitkeep', '')
  async function run(status, ...args) {
    const { log, error } = console
    const code = process.exitCode
    const lines = []
    try {
      process.exitCode = 0
      console.log = console.error = message => lines.push(message)
      await main([...args, '--root', root])
      const text = lines.join('\n')
      assert.equal(process.exitCode, status, text)
      assert.doesNotMatch(text, /private-marker|draft-body|private-validator-value/)
      return args.includes('--json') ? JSON.parse(text) : text
    } finally {
      process.exitCode = code
      Object.assign(console, { log, error })
    }
  }
  async function diagnostic(code, ...args) {
    const human = await run(1, ...args)
    const { diagnostics: [d] } = await run(1, ...args, '--json')
    assert.equal(d.code, code)
    for (const token of [d.code, d.phase, d.file, d.route, d.hint, ...d.related.map(r => r.file)].filter(Boolean))
      assert.ok(human.includes(token), human)
    const item = editorDiagnostic(root, d)
    assert.deepEqual(item.data, { ...d, origin: 'source' })
    assert.equal(item.range.start.line, (d.line ?? 1) - 1)
    assert.equal(item.relatedInformation.length, d.related.length)
    return d
  }
  return { root, write, run, diagnostic }
}

test('empty templates retain their field types and project code only runs during trusted inspection', async t => {
  const { root, write, run, diagnostic } = project(t)
  const loader = join(root, 'loader-ran')
  const validator = join(root, 'validator-ran')
  write('src/pages/index.kiem', '<p>Home</p>')
  write('src/pages/index.page.ts', `import { writeFileSync } from 'node:fs'
import { validate } from '../validator'
writeFileSync(${JSON.stringify(loader)}, 'ran')
export function load() { return validate() }`)
  write('src/validator.ts', `import { writeFileSync } from 'node:fs'
export function validate() {
  writeFileSync(${JSON.stringify(validator)}, 'ran')
  return { private: 'private-validator-value' }
}`)
  const result = await run(0, 'inspect', '--bindings', '--json')
  assert.equal(result.inspection.execution, 'structural')
  const model = templateBindings(root, index)
  assert.deepEqual(result.inspection.templates.find(m => m.template === index), model)
  assert.deepEqual(model.bindings.find(b => b.name === 'posts'), {
    name: 'posts', type: 'PostSummary[]', optional: false, mode: 'static', source: 'articles', owner: 'blog',
  })
  assert.equal(result.inspection.types.PostSummary.title, 'string')
  assert.equal(model.bindings.find(b => b.name === 'pagination').optional, true)
  assert.match(await run(0, 'inspect', '--bindings', index), /posts · PostSummary\[\]/)
  const complete = text => completions(text, text.length, new Map(), false, model)
  assert.match(complete('<p>{{ pos').find(item => item.label === 'posts').detail, /blog · static · articles/)
  assert.equal(complete('<p data-each="article of posts">{{ article.ti')[0].label, 'title')
  assert.equal(complete('<div data-each="y of years"><p data-each="article of y.posts">{{ article.da')[0].label, 'date')
  await run(0, 'doctor', '--json')
  await run(0, 'lint', '--json')
  const typo = template.replace('post.title', 'post.titel')
  write(index, typo)
  const [problem] = analyzeDocument(root, index, typo)
  assert.deepEqual(problem, await diagnostic('UNKNOWN_PROPERTY', 'inspect', '/articles'))
  assert.deepEqual(problem.edit, { before: 'post.titel', after: 'post.title' })
  assert.equal(problem.route, '/articles')
  assert.deepEqual((await run(1, 'lint', '--json')).diagnostics[0], problem)
  assert.equal(existsSync(loader), false)
  assert.equal(existsSync(validator), false)
  write(index, template)
  const deep = await run(0, 'inspect', '/articles', '--json')
  assert.equal(deep.inspection.execution, 'trusted')
  assert.equal(deep.routes[0].publication.counts.posts, 0)
  assert.match(await run(0, 'inspect', '/articles'), /posts · PostSummary\[\] · 0 items/)
  assert.equal(existsSync(loader), true)
  assert.equal(existsSync(validator), true)
})

test('inspection maps recorded sources and conservative consumers without copying bodies or data', async t => {
  const { write, run, diagnostic } = project(t)
  write('articles/a.md', '# First\n\nprivate-marker')
  write('articles/a.json', { id: 'one', slug: 'first page', locale: 'nl', date: '2026-01-01', extra: 'private-marker' })
  write('articles/b.md', '---\ndate: 2026-01-02\n---\n# Second')
  write('articles/c.md', '---\ndate: 2026-01-03\ndraft: true\n---\n# Draft\n\ndraft-body')
  write('private.json', { value: 'private-marker' })
  write('kiem.config.json', { ...config, data: { projects: './private.json' } })
  const overview = await run(0, 'inspect', '--json')
  assert.ok(overview.routes.some(r => r.path === '/articles'))
  assert.ok(overview.routes.every(r => !('publication' in r)))
  assert.equal(overview.inspection, undefined)
  const { routes: [route] } = await run(0, 'inspect', '/articles/first%20page/', '--locale', 'nl', '--json')
  assert.equal(route.jsBytes, 0)
  const p = route.publication
  assert.deepEqual(p.edition, { sourceSet: 'blog', id: 'one', locale: 'nl', version: null })
  assert.deepEqual(p.params, { slug: 'first page' })
  assert.equal(p.href, '/articles/first%20page/')
  assert.equal(p.routeId, 'blog/[slug]')
  assert.deepEqual(p.sources, ['articles/a.md', 'articles/a.json'])
  assert.ok(p.dependencies.includes('private.json'))
  const from = await run(0, 'why', 'articles/a.json', '--json')
  assert.equal(from.source, 'articles/a.json')
  assert.ok(from.outputs.some(o => o.output === '/articles.xml'))
  assert.ok(from.outputs.some(o => o.output === '/articles/first page.md'))
  assert.ok(from.outputs.some(o => o.output === '/articles/b/index.html' && o.conservative))
  assert.doesNotMatch(JSON.stringify(from), /articles\/c\.md/)
  assert.match(await run(0, 'why', 'articles/a.md'), /articles\.xml · conservative rebuild/)
  const missing = await diagnostic('CONTENT_TRANSLATION_UNAVAILABLE', 'inspect', p.href, '--locale', 'fr')
  assert.deepEqual(missing.edition, { ...p.edition, locale: 'fr' })
})

test('edition, date, owner and reference failures preserve provenance without source excerpts', async t => {
  const { write, diagnostic, root } = project(t)
  write('articles/a.md', '---\nid: first\ndate: 2026-01-01\n---\n# First')
  write('articles/b.md', '# Second\n\ndraft-body')
  write('articles/b.json', { id: 'first', draft: true, note: 'private-marker' })
  const duplicate = await diagnostic('CONTENT_DUPLICATE_EDITION', 'inspect')
  assert.equal(duplicate.file, 'articles/b.json')
  assert.equal(duplicate.column, 2)
  assert.equal(duplicate.related[0].line, 2)
  assert.equal(duplicate.edition.id, 'first')
  write('articles/b.json', '{\n  "date": "2026-02-31", "draft": true, "note": "private-marker"\n}')
  const date = await diagnostic('BLOG_DATE', 'inspect')
  assert.deepEqual([date.file, date.line, date.column], ['articles/b.json', 2, 3])
  rmSync(join(root, 'articles/b.json'))
  rmSync(join(root, 'articles/b.md'))
  write('src/pages/blog/index.page.ts', 'throw new Error("never reached")')
  const owner = await diagnostic('CONTENT_OWNER', 'inspect')
  assert.equal(owner.related[0].file, 'src/pages/blog/index.page.ts')
  assert.equal(owner.route, '/articles')
  write('kiem.config.json', { ...config, data: {
    talks: 'talks.json', events: { source: 'events.json', references: { talk: 'talks' } },
  } })
  write('talks.json', [])
  write('events.json', [{ talk: 'missing', note: 'private-marker' }])
  const reference = await diagnostic('UNKNOWN_DATA_REFERENCE', 'inspect')
  assert.equal(reference.related[0].file, 'talks.json')
})

test('locale selection is exact and cannot cross a version or select a draft', async t => {
  const { root, write } = project(t)
  write('kiem.config.json', {})
  rmSync(join(root, index))
  const template = 'blog/[slug].kiem'
  write('src/pages/' + template, '<main>{{ title }}</main>')
  const entries = [
    ['en', 'main', '/blog/first'], ['nl', 'main', '/nl/eerste'],
    ['fr', 'main', '/fr/premier', true], ['fr', 'v1', '/fr/old'],
  ].map(([locale, version, path, draft]) => ({
    template, path, params: { slug: 'original' }, data: { title: draft ? 'draft-body' : 'Visible' }, draft,
    edition: { id: 'first', sourceSet: 'blog', locale, version }, sources: [locale + '.md'],
  }))
  const { reports } = await analyzeProject(root, { providers: [{ templates: [template], entries }], inspect: true })
  assert.equal(translatedRoute(reports[0], reports, 'nl').publication.href, '/nl/eerste/')
  assert.equal(reports[1].publication.params.slug, 'original')
  assert.throws(() => translatedRoute(reports[0], reports, 'fr'), e => e.diagnostic.code === 'CONTENT_TRANSLATION_UNAVAILABLE')
})

test('docs declarations resolve nested aliases, shared snippets and generated outputs', async t => {
  const { root, write, run } = project(t)
  write('kiem.config.json', { ...config, docs: { snippets: { start: 'example.js' }, llms: true, search: true } })
  write('example.js', 'console.log("private-marker")')
  write('src/content/docs/guide.md', '# Guide\n\n## Start\n\nText')
  for (const name of ['docs/index.kiem', 'docs/[topic].kiem']) write('src/pages/' + name, contentTemplates[name])
  const file = 'src/pages/docs/[topic].kiem'
  const model = templateBindings(root, file)
  const nested = '<div data-each="group of navigation"><p data-each="entry of group.pages">{{ entry.cur'
  assert.equal(completions(nested, nested.length, new Map(), false, model)[0].label, 'current')
  const { outputs } = await run(0, 'inspect', 'example.js', '--json')
  assert.deepEqual(outputs.map(o => o.output).sort(), [
    '/docs/guide/index.html', '/docs/index.html', '/docs/search.json', '/llms-full.txt', '/llms.txt',
  ])
  assert.ok(outputs.every(o => o.conservative))
  write('kiem.config.json', { blog: { excludeTemplates: ['blog/index.kiem'] } })
  assert.equal(templateBindings(root, index), undefined)
  assert.deepEqual(analyzeDocument(root, index, '<p>{{ post.titel }}</p>'), [])
})
