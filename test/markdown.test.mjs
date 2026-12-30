import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { JSDOM } from 'jsdom'
import { analyze, buildSite } from '../lib/build.js'
import { add } from '../lib/scaffold.js'
import { formatDocument } from '../lib/format.js'
import { compile } from '../lib/template.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-markdown-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file, source) => {
    const path = join(root, 'src', file)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, source)
  }
  const doc = file => JSDOM.fragment(readFileSync(join(root, 'dist/client', file), 'utf8'))
  return { root, write, doc }
}

test('standalone pages and loader fragments preserve literal Markdown, escaped captions and highlighted fences', async t => {
  const { root, write, doc } = project(t)
  const example = '<Counter data-state=\'{"demo":true}\'>{{ title }} <script>hi()</script> &amp;</Counter>'
  const caption = 'a "quoted" <file>.kiem'
  const source = [
    '# Notes', '', 'Literal {{ title }} and **strong** text.', '',
    '~~~kiem ' + caption, example, '~~~',
  ].join('\n')
  write('pages/notes.md', source)
  write('pages/index.kiem', '<article data-markdown="post"></article>')
  write('pages/index.page.ts', "import source from './notes.md?raw'\nexport const load = ({ markdown }) => ({ post: markdown(source) })")
  add(root, ['markdown'])
  const routes = await buildSite(root)
  assert.ok(routes.every(route => route.jsBytes === 0 && !route.clientSources.length))
  for (const file of ['notes/index.html', 'index.html']) {
    const page = doc(file)
    assert.equal(page.querySelector('p').textContent, 'Literal {{ title }} and strong text.')
    assert.equal(page.querySelector('strong').textContent, 'strong')
    assert.equal(page.querySelector('figcaption').textContent, caption)
    assert.equal(page.querySelector('pre').getAttribute('aria-label'), caption)
    assert.equal(page.querySelector('code').textContent, example)
    assert.equal(page.querySelector('.tok-binding').textContent, '{{ title }}')
    assert.equal(page.querySelector('script, [data-state], [data-markdown]'), null)
  }
})

test('self-closing Markdown containers render a closing tag before their next sibling', async t => {
  const { root, write, doc } = project(t)
  add(root, ['markdown'])
  write('pages/index.page.ts', "export const load = ({ markdown }) => ({ post: markdown('**Hello**') })")
  const short = `<main>
  <h1>My blog</h1>
  <article data-markdown="post" />
  <footer>After</footer>
</main>`
  assert.equal(formatDocument(short), short)
  const build = async source => {
    write('pages/index.kiem', source)
    const [route] = await buildSite(root)
    assert.equal(route.jsBytes, 0)
    return readFileSync(join(root, 'dist/client/index.html'), 'utf8')
  }
  const paired = await build(short.replace(' />', '></article>'))
  assert.equal(await build(short), paired)
  const page = doc('index.html')
  assert.equal(page.querySelector('main > article > p > strong').textContent, 'Hello')
  assert.equal(page.querySelector('main > article + footer').textContent, 'After')
})

test('the adapter requires opt-in and static rendering, including in nested components', async t => {
  const { root, write } = project(t)
  write('components/Post.kiem', '<article data-markdown="props.body"></article>')
  write('pages/index.kiem', '<Post data-bind-body="body" />')
  const check = code => assert.rejects(buildSite(root), error => {
    assert.equal(error.diagnostic.code, code)
    assert.equal(error.diagnostic.file, 'src/components/Post.kiem')
    assert.equal(error.diagnostic.line, 1)
    return true
  })
  await check('MARKDOWN_DISABLED')
  add(root, ['markdown', 'node'])
  for (const value of ['<script>run()</script>', { html: '<script>run()</script>' }]) {
    write('pages/index.page.ts', 'export const load = () => ({ body: ' + JSON.stringify(value) + ' })')
    await check('INVALID_MARKDOWN_CONTENT')
  }
  write('pages/index.page.ts', "export const render = 'request'")
  await check('STATIC_MARKDOWN')
  for (const source of ['<script data-markdown="body"></script>', '<img data-markdown="body">',
    '<Post data-markdown="body" />', '<div data-text="title" data-markdown="body"></div>'])
    assert.throws(() => compile(source, 'test.kiem'), error => error.diagnostic.code === 'INVALID_MARKDOWN_TARGET')
})

test('article sections ignore headings in fences and reject broken anchors or unknown shared examples', async t => {
  const { root, write, doc } = project(t)
  add(root, ['markdown'])
  // Exercise the same TypeScript loader and file imports as the public site.
  write('shared/article.ts', readFileSync(new URL('../starter/src/shared/article.ts', import.meta.url), 'utf8'))
  write('pages/index.kiem', '<section data-each="part of sections" data-bind-id="part.id" data-markdown="part.body"></section>')
  write('pages/index.page.ts', `
    import { article } from '../shared/article'
    import source from '../content/topic.md?raw'
    export const load = ({ markdown }) => article(markdown, 'topic.md', source)
  `)
  const build = body => {
    write('content/topic.md', '# Title\n\nDescription.\n\n' + body)
    return buildSite(root)
  }
  const heading = '## [An editable title](#fixed)\n\n'
  await build(heading + '~~~md\n## [Example](#other)\n~~~')
  const page = doc('index.html')
  assert.deepEqual([...page.querySelectorAll('section')].map(el => el.id), ['fixed'])
  assert.equal(page.querySelector('code').textContent, '## [Example](#other)')
  await assert.rejects(build(heading + heading), /topic\.md repeats the anchor #fixed/)
  await assert.rejects(build('## Missing ID'), /topic\.md needs a stable link/)
  await assert.rejects(build(heading + '~~~ts @src/absent.ts\n~~~'), /@src\/absent.ts/)
})

test('opt-in heading IDs preserve inbound links in pages and loader fragments after edits', async t => {
  const { root, write, doc } = project(t)
  const route = 'pages/notes.md'
  const source = [
    '# Notes', '', '## Using an *environment* variable', '',
    '## Café!', '', '## Café', '', '## 東京', '', '[Jump](#%E6%9D%B1%E4%BA%AC)', '',
    '## Old', '', '## [Custom](#old)', '', '<span id="legacy"></span>', '', '## Legacy',
    '', '~~~md', '## Not a heading', '~~~',
  ].join('\n')
  write(route, source)
  write('pages/index.kiem', '<a href="/notes/#using-an-environment-variable">Guide</a><article data-markdown="post" />')
  write('pages/index.page.ts', "import source from './notes.md?raw'\nexport const load = ({ markdown }) => ({ post: markdown(source) })")
  add(root, ['markdown'])
  const files = ['index.html', 'notes/index.html']
  await buildSite(root)
  for (const page of files) assert.equal(doc(page).querySelector('h2[id]'), null)
  writeFileSync(join(root, 'kiem.config.json'), '{"markdown":true,"markdownHeadingIds":true}')
  const problems = async () => (await analyze(root, { links: true })).flatMap(r => r.links.filter(l => l.problem).map(l => l.problem))
  for (const input of [source, source.replace('Using an *environment* variable', '[Renamed](#using-an-environment-variable)')]) {
    write(route, input)
    await buildSite(root)
    assert.deepEqual(await problems(), [])
    for (const page of files) {
      const rendered = doc(page)
      assert.deepEqual([...rendered.querySelectorAll('h2')].map(h => h.id),
        ['using-an-environment-variable', 'café', 'café-2', '東京', 'old-2', 'old', 'legacy-2'])
      assert.equal(rendered.querySelectorAll('#legacy').length, 1)
    }
  }
  write(route, source.replace('Using an *environment* variable', 'Missing'))
  assert.deepEqual(await problems(), ['missing anchor'])
})
