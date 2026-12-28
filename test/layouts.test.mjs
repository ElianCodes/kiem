import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { discover } from '../lib/project.js'
import { compile, render } from '../lib/template.js'

const shell = `<!doctype html>
<html lang="en">
  <head>
    <title>{{ props.title }}</title>
    <slot name="head"><meta name="description" content="Default"></slot>
  </head>
  <body><main><slot /></main><slot name="footer" /></body>
</html>`

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-layout-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const dir of ['layouts', 'components', 'pages']) mkdirSync(join(root, 'src', dir), { recursive: true })
  const write = (file, source) => writeFileSync(join(root, 'src', file), source)
  write('layouts/Shell.kiem', shell)
  return { root, write }
}

test('one layout renders complete static documents with escaped props, named slots and fallbacks', async (t) => {
  const { root, write } = fixture(t)
  write('pages/index.kiem', `<!-- keep -->
    <Shell data-bind-title="title">
      <template slot="head"><meta name="description" data-bind-content="title"></template>
      <h1>{{ title }}</h1>
      <template slot="footer"><footer>{{ city }}</footer></template>
    </Shell>`)
  write('pages/index.page.ts', `export const load = () => ({title: '<A & B>', city: 'Ghent'})`)
  write('pages/contact.kiem', '<Shell title="Contact"><p>Hello</p></Shell>')
  const reports = await buildSite(root)
  assert.ok(reports.every((r) => r.jsBytes === 0 && r.components.includes('Shell')))
  const read = (file) => readFileSync(join(root, 'dist/client', file), 'utf8')
  const html = read('index.html')
  assert.equal(html.match(/<!doctype html>/gi).length, 1)
  assert.equal(html.match(/<html\b/g).length, 1)
  assert.match(html, /<title>&lt;A &amp; B&gt;<\/title>/)
  assert.match(html, /<meta name="description" content="&lt;A &amp; B&gt;">/)
  assert.match(html, /<main>\s*<h1>&lt;A &amp; B&gt;<\/h1>\s*<\/main><footer>Ghent<\/footer>/)
  assert.doesNotMatch(html, /<template|<slot|<script|Default/)
  assert.match(read('contact/index.html'), /<meta name="description" content="Default">/)
})

test('layout dependencies are traced in static output and included in both server adapters', async (t) => {
  const { root, write } = fixture(t)
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true,"cloudflare":true}')
  write('layouts/Shell.kiem', shell.replace('<main>', '<Toggle /><main>'))
  write('components/Toggle.kiem', `<button data-state='{"n":0}' data-on-click="n++">Add one</button>`)
  write('pages/index.kiem', '<Shell title="Home"><h1>Home</h1></Shell>')
  write('pages/hello.kiem', `<Shell data-bind-title="name">
    <template slot="head"><meta name="visitor" data-bind-content="name"></template>
    <h1>Hello, {{ name }}</h1></Shell>`)
  write('pages/hello.page.ts', `export const render = 'request'
    export const load = ({request}) => ({ name: new URL(request.url).searchParams.get('q') })`)
  const reports = await buildSite(root)
  assert.deepEqual(reports.find((r) => r.path === '/').clientPaths, [
    ['src/pages/index.kiem', 'src/layouts/Shell.kiem', 'src/components/Toggle.kiem'],
  ])
  assert.deepEqual(reports.find((r) => r.path === '/hello').clientSources, ['src/components/Toggle.kiem'])
  const load = (file) => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  for (const get of [handler, (request) => worker.fetch(request, {})]) {
    const response = await get(new Request('https://example.test/hello?q=Eli%26an'))
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /<title>Eli&amp;an<\/title>/)
    assert.match(html, /<meta name="visitor" content="Eli&amp;an">/)
    assert.match(html, /<h1>Hello, Eli&amp;an<\/h1>/)
    assert.equal(html.match(/<script type="module"/g).length, 1)
  }
})

test('named component slots preserve loop locals and lazy fallback content', () => {
  const Tile = compile(
    '<section><slot name="label">{{ props.label }}</slot><slot>Empty</slot></section>',
    'Tile.kiem',
  )
  const page = compile(
    '<Tile data-each="item of items"><template slot="label">{{ item }}</template> </Tile>' +
      '<Tile label="Default"><p>Body</p></Tile>',
    'index.kiem',
  )
  assert.equal(
    render(page, { items: ['One', 'Two'] }, { Tile }),
    '<section>OneEmpty</section><section>TwoEmpty</section><section>Default<p>Body</p></section>',
  )
  const typo = '<Tile><template slot="typo">?</template></Tile>'
  assert.throws(() => render(compile(typo, 'index.kiem'), {}, { Tile }), /index.kiem:1.*unknown slot "typo"/)
  assert.throws(() => compile(typo.replace('?', '</template><template slot="typo">'), 'index.kiem'), /duplicate slot/)
})

test('discovery rejects nested layouts, broken document shells and ambiguous names', async (t) => {
  const { root, write } = fixture(t)
  const check = () => discover(root, async () => ({}))
  for (const page of ['<Shell/><Shell/>', '<Shell/><p>Extra</p>', '<div><Shell/></div>', '<Shell data-if="test"/>']) {
    write('pages/index.kiem', page)
    await assert.rejects(check(), /index.kiem:1.*only page root/)
  }
  write('pages/index.kiem', '<Shell title="Home"><body>Duplicate</body></Shell>')
  await assert.rejects(check(), /index.kiem:1.*already supplies the document shell/)
  write('pages/index.kiem', '<Shell title="Home"/>')
  write('layouts/Shell.kiem', '<div><slot /></div>')
  await assert.rejects(check(), /Shell.kiem:1.*!doctype/)
  write('layouts/Shell.kiem', shell.replace('<slot />', ''))
  await assert.rejects(check(), /Shell.kiem.*default <slot/)
  write('layouts/Shell.kiem', shell.replace('<slot />', '<slot /><slot />'))
  await assert.rejects(check(), /Shell.kiem.*default <slot/)
  write('layouts/Shell.kiem', shell + shell)
  await assert.rejects(check(), /Shell.kiem.*one document/)
  write('layouts/Shell.kiem', shell)
  write('components/Shell.kiem', '<p>Ambiguous</p>')
  await assert.rejects(check(), /layouts\/Shell.kiem.*already defined.*components\/Shell.kiem/)
})
