import test from 'node:test'
import assert from 'node:assert/strict'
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

const sheet = '/_kiem/tailwind.css'

test('Tailwind stays opt-in and adds no browser JavaScript', async (t) => {
  const root = await site(t)
  const client = join(root, 'dist/client')
  const html = () => readFile(join(client, 'index.html'), 'utf8')
  await buildSite(root)
  assert.ok(!(await html()).includes(sheet))
  await assert.rejects(readFile(join(client, sheet)), { code: 'ENOENT' })
  add(root, ['tailwind'])
  const [route] = await buildSite(root)
  assert.equal(route.jsBytes, 0)
  assert.equal((await html()).split(sheet).length, 2)
  assert.match(await readFile(join(client, sheet), 'utf8'), /\.font-bold\{/)
})

// Use the Vite middleware directly, without a network socket.
async function get(vite, url) {
  const req = { url, method: 'GET', socket: { localPort: 5173 }, headers: { host: '127.0.0.1:5173' } }
  const res = new PassThrough()
  const headers = new Map()
  res.setHeader = (key, value) => headers.set(key, value)
  res.getHeader = (key) => headers.get(key)
  res.writeHead = (status) => {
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
  assert.ok((await get(vite, '/')).includes(sheet))
  assert.match(await get(vite, sheet), /\.p-4\{/)
  await writeFile(join(root, 'src/pages/index.kiem'), '<p class="p-8">Edited</p>')
  const css = await get(vite, sheet)
  assert.match(css, /\.p-8\{/)
  assert.doesNotMatch(css, /\.p-4\{/)
})

test('theme changes reach dev and check, and disabling Tailwind leaves the theme intact', async (t) => {
  const root = await site(t)
  const theme = join(root, 'src/styles/tailwind.css')
  const css = join(root, 'dist/client', sheet)
  const source = '@theme { --color-sprout: #bada55; }'
  await writeFile(join(root, 'src/pages/index.kiem'), '<div class="text-sprout">Hello</div>')
  add(root, ['tailwind'])
  const vite = await createDevServer(root, 5173, true)
  t.after(() => vite.close())
  assert.doesNotMatch(await get(vite, sheet), /\.text-sprout\{/)
  await writeFile(theme, source)
  const edited = await get(vite, sheet)
  assert.match(edited, /\.text-sprout\{/)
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
  await buildSite(root)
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
