import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { analyze, buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { add } from '../lib/scaffold.js'
import { tailwind } from '../lib/tailwind.js'

async function site(t) {
  const root = await mkdtemp(join(tmpdir(), 'kiem tailwind-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['src/pages', 'src/components', 'src/styles', 'public']) {
    await mkdir(join(root, dir), { recursive: true })
  }
  await writeFile(join(root, 'src/pages/index.kiem'), '<div class="p-4"><Card /></div>')
  await writeFile(join(root, 'src/components/Card.kiem'), '<p class="font-bold">Hello</p>')
  return root
}

test('Tailwind scans Kiem pages, components, Markdown and loader files, excluding public assets', async (t) => {
  const root = await site(t)
  await writeFile(join(root, 'src/pages/post.md'), '<p class="underline">Post</p>')
  await writeFile(join(root, 'src/pages/raw.html'), '<p class="mt-8">Test</p>')
  await writeFile(join(root, 'src/pages/index.page.ts'), 'export const color = "text-sprout"')
  await writeFile(join(root, 'src/styles/tailwind.css'), '@theme { --color-sprout: #bada55; }')
  await writeFile(join(root, 'public/file.html'), '<p class="italic">Ignored</p>')
  const css = await tailwind(root)
  for (const name of ['p-4', 'font-bold', 'underline', 'mt-8', 'text-sprout']) {
    assert.ok(css.includes('.' + name + '{'), name)
  }
  assert.match(css, /--color-sprout:/)
  assert.doesNotMatch(css, /\.italic\{/)
})

const devSheet = '/_kiem/tailwind.css'
const sheetName = bytes => '/_kiem/tailwind-' + createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '.css'

test('Tailwind stays opt-in and adds no browser JavaScript', async (t) => {
  const root = await site(t)
  const client = join(root, 'dist/client')
  const html = () => readFile(join(client, 'index.html'), 'utf8')
  const [plain] = await buildSite(root)
  assert.doesNotMatch(await html(), /\/_kiem\/tailwind/)
  assert.deepEqual(plain.stylesheets, [])
  add(root, ['tailwind'])
  const [route] = await buildSite(root)
  assert.equal(route.jsBytes, 0)
  const sheet = route.stylesheets[0].source
  assert.equal((await html()).split(sheet).length, 2)
  await assert.rejects(readFile(join(client, devSheet)), { code: 'ENOENT' })
  assert.match(await readFile(join(client, sheet), 'utf8'), /\.font-bold\{/)
})

test('the final Tailwind bytes determine the URL in static HTML, reports, Node and Worker responses', async t => {
  const root = await site(t)
  const client = join(root, 'dist/client')
  add(root, ['tailwind', 'node', 'cloudflare'])
  await writeFile(join(root, 'src/pages/live.kiem'), '<h1 class="font-bold">Live</h1>')
  await writeFile(join(root, 'src/pages/live.page.ts'), "export const render = 'request'")
  async function check() {
    const checked = await analyze(root, { links: true })
    const reports = await buildSite(root)
    const manifest = JSON.parse(await readFile(join(root, 'dist/kiem-manifest.json'), 'utf8'))
    const source = reports.find(route => route.path === '/').stylesheets[0].source
    const bytes = await readFile(join(client, source))
    assert.equal(source, sheetName(bytes))
    assert.ok(checked.find(route => route.path === '/').links.some(link => link.target === source && link.kind === 'file'))
    for (const routes of [checked, reports, manifest.routes]) {
      assert.equal(routes.length, 2)
      for (const route of routes) assert.deepEqual(route.stylesheets, [{ source, bytes: bytes.length }])
    }
    const load = file => import(pathToFileURL(join(root, 'dist', file)).href + '?build=' + source)
    const { handler } = await load('server/entry.mjs')
    const { default: worker } = await load('worker.mjs')
    const request = new Request('https://kiem.test/live/')
    for (const html of [
      await readFile(join(client, 'index.html'), 'utf8'),
      await (await handler(request)).text(),
      await (await worker.fetch(request, {})).text(),
    ]) {
      assert.ok(html.includes('href="' + source + '"'))
      assert.equal(html.split('/_kiem/tailwind').length, 2)
    }
    return { source, css: bytes.toString() }
  }
  const first = await check()
  assert.match(first.css, /\.p-4\{/)
  await writeFile(join(root, 'src/pages/index.kiem'), '<div class="p-8"><Card /></div>')
  const second = await check()
  assert.match(second.css, /\.p-8\{/)
  assert.doesNotMatch(second.css, /\.p-4\{/)
  assert.notEqual(first.source, second.source)
  await assert.rejects(readFile(join(client, first.source)), { code: 'ENOENT' })
})

// Use the Vite middleware directly, without a network socket.
async function get(vite, url) {
  const req = { url, method: 'GET', socket: { localPort: 5173 }, headers: { host: '127.0.0.1:5173' } }
  const res = new PassThrough()
  const headers = new Map()
  res.setHeader = (key, value) => headers.set(key, value)
  res.getHeader = (key) => headers.get(key)
  res.writeHead = (status, values) => {
    if (url === devSheet) assert.equal(values['Cache-Control'], 'no-store')
    res.statusCode = status
    return res
  }
  vite.middlewares(req, res, (error) => res.destroy(error ?? new Error('Unhandled ' + url)))
  const body = await text(res)
  assert.equal(res.statusCode, 200)
  return body
}

test('development styles reflect edited classes without stale utilities', async (t) => {
  const root = await site(t)
  add(root, ['tailwind'])
  const vite = await createDevServer(root, 5173, true)
  t.after(() => vite.close())
  assert.ok((await get(vite, '/')).includes(devSheet))
  assert.match(await get(vite, devSheet), /\.p-4\{/)
  await writeFile(join(root, 'src/pages/index.kiem'), '<p class="p-8">Edited</p>')
  const css = await get(vite, devSheet)
  assert.match(css, /\.p-8\{/)
  assert.doesNotMatch(css, /\.p-4\{/)
})

test('theme changes reach dev and check, and disabling Tailwind leaves the theme intact', async (t) => {
  const root = await site(t)
  const theme = join(root, 'src/styles/tailwind.css')
  const source = '@theme { --color-sprout: #bada55; }'
  await writeFile(join(root, 'src/pages/index.kiem'), '<div class="text-sprout">Hello</div>')
  add(root, ['tailwind'])
  const vite = await createDevServer(root, 5173, true)
  t.after(() => vite.close())
  assert.doesNotMatch(await get(vite, devSheet), /\.text-sprout\{/)
  await writeFile(theme, source)
  const edited = await get(vite, devSheet)
  assert.match(edited, /\.text-sprout\{/)
  const sheet = sheetName(edited)
  const css = join(root, 'dist/client', sheet)
  const [checked] = await analyze(root)
  assert.deepEqual(checked.stylesheets, [{ source: sheet, bytes: Buffer.byteLength(edited) }])
  await assert.rejects(readFile(css), { code: 'ENOENT' })
  await buildSite(root)
  assert.equal(await readFile(css, 'utf8'), edited)
  await writeFile(join(root, 'kiem.config.json'), '{"tailwind":false}')
  const [plain] = await buildSite(root)
  assert.deepEqual(plain.stylesheets, [])
  assert.equal(plain.jsBytes, 0)
  await assert.rejects(readFile(css), { code: 'ENOENT' })
  assert.equal(await readFile(theme, 'utf8'), source)
})

test('Tailwind reports a failed theme and a reserved asset without replacing the last build', async (t) => {
  const root = await site(t)
  add(root, ['tailwind'])
  const [report] = await buildSite(root)
  const sheet = report.stylesheets[0].source
  const css = join(root, 'dist/client', sheet)
  const original = await readFile(css, 'utf8')
  const file = 'src/styles/tailwind.css'
  await writeFile(join(root, file), '@import "./missing.css";')
  for (const run of [analyze, buildSite]) {
    await assert.rejects(run(root), ({ diagnostic }) => diagnostic.code === 'TAILWIND_FAILED' && diagnostic.file === file)
  }
  await rm(join(root, file))
  await mkdir(join(root, 'public/_kiem'))
  await writeFile(join(root, 'public', sheet), '/* authored */')
  await assert.rejects(buildSite(root), ({ diagnostic }) =>
    diagnostic.code === 'RESERVED_ASSET_PATH' && diagnostic.file === 'public' + sheet)
  assert.equal(await readFile(css, 'utf8'), original)
})
