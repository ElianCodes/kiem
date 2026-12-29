import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { add, create, make, readConfig } from '../lib/scaffold.js'

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'kiem-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('add validates all features, merges settings and is idempotent', (t) => {
  const root = scratch(t)
  const path = join(root, 'kiem.config.json')
  assert.deepEqual(readConfig(root), { generator: true, node: false, markdown: false, cloudflare: false, tailwind: false })
  assert.deepEqual(add(root, ['markdown'], true).files, ['kiem.config.json'])
  assert.throws(() => add(root, ['node', 'vue']), /Unknown feature/)
  assert.deepEqual(readdirSync(root), [])
  writeFileSync(path, '{"node":false,"mySettings":{"color":"green"}}')
  assert.deepEqual(add(root, ['node', 'markdown', 'node']).added, ['node', 'markdown'])
  assert.deepEqual(readConfig(root), { generator: true, node: true, markdown: true, cloudflare: false, tailwind: false })
  assert.equal(JSON.parse(readFileSync(path)).mySettings.color, 'green')
  assert.deepEqual(add(root, ['node', 'markdown']).files, [])
})

test('motion requires experimental opt-in and add migrates the old boolean without changing other settings', t => {
  const root = scratch(t)
  const path = join(root, 'kiem.config.json')
  const original = '{"motion":true,"node":true,"experimental":{"other":"keep"}}'
  writeFileSync(path, original)
  assert.equal(readConfig(root).experimental, undefined)
  assert.deepEqual(add(root, ['motion'], true).added, ['motion'])
  assert.equal(readFileSync(path, 'utf8'), original)
  assert.deepEqual(add(root, ['motion', 'markdown', 'motion']).added, ['motion', 'markdown'])
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {
    node: true, markdown: true, experimental: { other: 'keep', motion: true },
  })
  assert.deepEqual(readConfig(root).experimental, { motion: true })
  assert.deepEqual(add(root, ['motion']).files, [])
  writeFileSync(path, '{"experimental":{"motion":false}}')
  assert.equal(readConfig(root).experimental, undefined)
  assert.deepEqual(add(root, ['motion']).added, ['motion'])
  assert.deepEqual(readConfig(root).experimental, { motion: true })
})

test('invalid experimental settings fail before writing and keep values private', t => {
  const root = scratch(t)
  const path = join(root, 'kiem.config.json')
  for (const experimental of [false, null, [], 'private-value', { motion: 'private-value' }, { motion: 1 }, { motion: null }]) {
    const text = JSON.stringify({ experimental })
    writeFileSync(path, text)
    assert.throws(() => add(root, ['motion']), ({ diagnostic: d }) =>
      d.file === 'kiem.config.json' && /experimental/.test(d.message) && !JSON.stringify(d).includes('private-value'))
    assert.equal(readFileSync(path, 'utf8'), text)
  }
})

test('add refuses to overwrite a malformed config', (t) => {
  const root = scratch(t)
  const path = join(root, 'kiem.config.json')
  for (const text of ['{"node":"true"}', '[1]', 'null', '{']) {
    writeFileSync(path, text)
    assert.throws(() => add(root, ['markdown']), /kiem.config.json/)
    assert.equal(readFileSync(path, 'utf8'), text)
  }
})

test('make generates pages, components and loader modules without overwriting existing files', (t) => {
  const root = scratch(t)
  assert.deepEqual(make(root, 'page', 'hello', true).files, ['src/pages/hello.kiem'])
  assert.deepEqual(readdirSync(root), [])
  make(root, 'page', 'hello')
  make(root, 'loader', 'hello')
  make(root, 'component', 'GuestList')
  const read = (file) => readFileSync(join(root, 'src', file), 'utf8')
  assert.match(read('pages/hello.kiem'), /<h1>Hello<\/h1>/)
  assert.match(read('pages/hello.page.ts'), /export function load/)
  assert.match(read('components/GuestList.kiem'), /<slot \/>/)
  writeFileSync(join(root, 'src/pages/hello.kiem'), 'my version')
  assert.throws(() => make(root, 'page', 'hello'), /already exists/)
  assert.equal(read('pages/hello.kiem'), 'my version')
  writeFileSync(join(root, 'src/pages/home.html'), '<p>Home</p>')
  writeFileSync(join(root, 'src/pages/home.page.mjs'), 'export function load() {}')
  assert.throws(() => make(root, 'page', 'home'), /already exists/)
  assert.throws(() => make(root, 'loader', 'home'), /already exists/)
  assert.throws(() => make(root, 'component', 'my-component'), /PascalCase/)
  assert.throws(() => make(root, 'widget', 'Card'), /Unknown generator/)
})

test('make rejects route aliases before writing a page, loader or API endpoint', (t) => {
  for (const [existing, kind, name, proposed, route] of [
    ['docs.kiem', 'page', 'docs/index', 'docs/index.kiem', '/docs'],
    ['docs/index.html', 'page', 'docs', 'docs.kiem', '/docs'],
    ['Blog/[slug].md', 'page', 'blog/[id]', 'blog/[id].kiem', '/blog/[id]'],
    ['api/signup.ts', 'page', 'api/signup', 'api/signup.kiem', '/api/signup'],
    ['api/user/[id].mjs', 'page', 'api/user/[slug]', 'api/user/[slug].kiem', '/api/user/[slug]'],
    ['api/signup/index.kiem', 'api', 'signup', 'api/signup.ts', '/api/signup'],
    ['api/events/[id].js', 'api', 'api/events/[key]', 'api/events/[key].ts', '/api/events/[key]'],
  ]) {
    const root = scratch(t)
    const pages = join(root, 'src/pages')
    const original = join(pages, existing)
    mkdirSync(dirname(original), { recursive: true })
    const content = 'throw new Error("must not execute")'
    writeFileSync(original, content)
    for (const dry of [true, false]) {
      assert.throws(() => make(root, kind, name, dry), ({ diagnostic: d }) => {
        assert.equal(d.code, 'DUPLICATE_ROUTE')
        assert.equal(d.phase, 'scaffold')
        assert.equal(d.route, route)
        assert.equal(d.file, 'src/pages/' + proposed)
        assert.equal(d.related[0].file, 'src/pages/' + existing)
        return true
      })
      assert.equal(existsSync(join(pages, proposed)), false)
      assert.equal(existsSync(join(pages, name + '.page.ts')), false)
      assert.equal(readFileSync(original, 'utf8'), content)
    }
  }
})

test('make ignores sidecars and type declarations and keeps existing loaders intact', (t) => {
  const root = scratch(t)
  const pages = join(root, 'src/pages')
  mkdirSync(join(pages, 'api/news'), { recursive: true })
  const loader = join(pages, 'api/news/[slug].page.mjs')
  const content = 'throw new Error("must not execute")'
  writeFileSync(loader, content)
  writeFileSync(join(pages, 'api/news/[slug].d.ts'), 'export {}')
  assert.deepEqual(make(root, 'page', 'api/news/[slug]').files, ['src/pages/api/news/[slug].kiem'])
  assert.equal(readFileSync(loader, 'utf8'), content)
  assert.deepEqual(make(root, 'api', 'news/archive').files, ['src/pages/api/news/archive.ts'])
})

test('dynamic pages get a matching paths() and typed loader', async (t) => {
  const root = scratch(t)
  const result = make(root, 'page', 'blog/[slug]')
  assert.deepEqual(result.files, ['src/pages/blog/[slug].kiem', 'src/pages/blog/[slug].page.ts'])
  const loader = await import(pathToFileURL(join(root, result.files[1])).href)
  const [params] = loader.paths()
  assert.deepEqual(params, { slug: 'hello' })
  assert.deepEqual(loader.load({ params }), { title: 'hello' })
})

test('layouts scaffold a document and share their name with no other component', (t) => {
  const root = scratch(t)
  const preview = make(root, 'layout', 'Shell', true)
  assert.deepEqual(preview.files, ['src/layouts/Shell.kiem'])
  assert.deepEqual(readdirSync(root), [])
  make(root, 'layout', 'Shell')
  const source = readFileSync(join(root, preview.files[0]), 'utf8')
  assert.match(source, /^<!doctype html>/)
  assert.match(source, /<title>\{\{ props\.title \}\}<\/title>/)
  assert.match(source, /<main>\s*<slot \/>\s*<\/main>/)
  assert.throws(() => make(root, 'layout', 'Shell'), /already exists/)
  assert.throws(() => make(root, 'component', 'Shell'), /already defined/)
  assert.throws(() => make(root, 'layout', 'blog/Post'), /PascalCase/)
  make(root, 'component', 'Card')
  assert.throws(() => make(root, 'layout', 'Card'), /already defined/)
})

test('create defaults to a single page and links the framework checkout', (t) => {
  const root = scratch(t)
  const preview = create(root, 'my-site', true)
  assert.deepEqual(readdirSync(root), [])
  const created = create(root, 'my-site')
  assert.deepEqual(preview.files, created.files)
  const project = join(root, 'my-site')
  assert.equal(created.template, 'minimal')
  assert.deepEqual(created.features, [])
  const expected = ['.gitignore', 'package.json', 'src']
  if (globalThis.Deno) {
    expected.push('deno.json')
    const config = JSON.parse(readFileSync(join(project, 'deno.json')))
    assert.match(config.tasks.kiem, /^deno run .*node_modules\/kiem\/bin\/kiem\.mjs$/)
    assert.doesNotMatch(config.tasks.kiem, / (?:-A|--allow-all|--allow-sys)(?: |$)/)
    assert.equal(config.tasks.build, 'deno task kiem build')
  }
  assert.deepEqual(readdirSync(project).sort(), expected.sort())
  const pkg = JSON.parse(readFileSync(join(project, 'package.json')))
  assert.deepEqual(pkg.scripts, {
    dev: 'kiem dev',
    build: 'kiem build',
    check: 'kiem check',
    preview: 'kiem preview',
    kiem: 'kiem',
  })
  assert.match(pkg.devDependencies.kiem, /^file:/)
  assert.equal(
    resolve(realpathSync(project), pkg.devDependencies.kiem.slice(5)),
    resolve(fileURLToPath(new URL('../', import.meta.url))),
  )
  assert.deepEqual(created.files.filter((file) => file.startsWith('my-site/src/')), ['my-site/src/pages/index.kiem'])
  assert.throws(() => create(root, 'my-site'), /already exists/)
})

test('create plans the entire demo and enables the same features as add', (t) => {
  const root = scratch(t)
  const options = { template: 'demo', features: ['tailwind', 'markdown', 'tailwind'] }
  const preview = create(root, 'demo', true, options)
  assert.deepEqual(readdirSync(root), [])
  assert.equal(preview.template, 'demo')
  assert.deepEqual(preview.features, ['tailwind', 'markdown'])
  assert.deepEqual(preview.files.filter((file) => file.endsWith('.kiem')), [
    'demo/src/components/Counter.kiem', 'demo/src/pages/index.kiem',
  ])
  assert.ok(preview.files.includes('demo/public/style.css'))
  assert.ok(preview.files.includes('demo/kiem.config.json'))
  assert.deepEqual(create(root, 'demo', false, options), { ...preview, dryRun: false })
  const project = join(root, 'demo')
  const { devDependencies } = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'))
  for (const feature of ['tailwind', 'markdown'])
    assert.equal(devDependencies['@kiemlabs/' + feature], devDependencies.kiem + '/packages/' + feature)
  assert.deepEqual(readConfig(project), { generator: true, node: false, markdown: true, cloudflare: false, tailwind: true })
  assert.deepEqual(add(project, options.features).files, [])
})

test('create validates the template and every feature before writing anything', (t) => {
  const root = scratch(t)
  for (const template of ['../starter', 'toString', 'demmo']) {
    assert.throws(() => create(root, 'site', false, { template }), (e) => e.diagnostic.code === 'UNKNOWN_TEMPLATE')
  }
  assert.throws(() => create(root, 'site', false, { features: ['markdown', 'tailwnd'] }),
    (e) => e.diagnostic.code === 'UNKNOWN_FEATURE' && e.diagnostic.suggestion === 'tailwind')
  assert.deepEqual(readdirSync(root), [])
})

test('generators reject traversal, symlinks and dangling links', (t) => {
  const root = scratch(t)
  const target = scratch(t)
  for (const name of ['../escape', '/absolute', 'foo/../test', 'foo\\bar', '.', '..', 'a//file']) {
    assert.throws(() => make(root, 'page', name))
    assert.throws(() => create(root, name))
  }
  symlinkSync(target, join(root, 'src'), 'dir')
  symlinkSync(join(target, 'config.json'), join(root, 'kiem.config.json'))
  symlinkSync(target, join(root, 'my-site'), 'dir')
  assert.throws(() => make(root, 'page', 'hello'), /symlink/)
  assert.throws(() => add(root, ['node']), /symlink/)
  assert.throws(() => create(root, 'my-site'), /symlink/)
  assert.deepEqual(readdirSync(target), [])
})

test('the minimal site builds one self-contained page with a visible first edit and no client script', async (t) => {
  const { buildSite } = await import('../lib/build.js')
  const root = scratch(t)
  create(root, 'hello')
  const dir = join(root, 'hello')
  const routes = await buildSite(dir)
  assert.deepEqual(routes.map(route => [route.path, route.mode, route.jsBytes]), [['/', 'static', 0]])
  const html = readFileSync(join(dir, 'dist/client/index.html'), 'utf8')
  assert.match(html, /src\/pages\/index\.kiem/)
  assert.match(html, /<style>/)
  assert.doesNotMatch(html, /<script|<link[^>]+stylesheet|@import|url\(/i)
  for (const path of ['guide', 'docs/cli']) assert.ok(html.includes('href="https://kiem.build/' + path + '/"'))
})
