import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { add } from '../lib/scaffold.js'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-worker-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dist = join(root, 'dist')
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@Kiem/my_site' }))
  writeFileSync(join(pages, 'index.kiem'), '<h1>Static</h1>')
  add(root, ['cloudflare'])
  return { root, pages, dist }
}

const config = (dist) => JSON.parse(readFileSync(join(dist, 'wrangler.jsonc'), 'utf8'))

test('Cloudflare static sites need only an assets directory', async (t) => {
  const { root, dist } = project(t)
  await buildSite(root)
  const wrangler = config(dist)
  assert.equal(wrangler.name, 'kiem-my-site')
  assert.equal(wrangler.main, undefined)
  assert.equal(wrangler.routes, undefined)
  assert.deepEqual(wrangler.assets, { directory: './client' })
  assert.ok(existsSync(join(dist, 'client/index.html')))
  assert.ok(!existsSync(join(dist, 'worker.mjs')))
  assert.ok(!existsSync(join(dist, 'server.mjs')))
})

test('Cloudflare uses the generated 404 document for static sites and Worker asset fallbacks', async (t) => {
  const { root, pages, dist } = project(t)
  writeFileSync(join(pages, '404.kiem'), '<h1>Page not found</h1>')
  await buildSite(root)
  assert.deepEqual(config(dist).assets, { directory: './client', not_found_handling: '404-page' })
  assert.match(readFileSync(join(dist, 'client/404.html'), 'utf8'), /Page not found/)

  writeFileSync(join(pages, 'index.page.ts'), "export const render = 'request'")
  await buildSite(root)
  assert.deepEqual(config(dist).assets, {
    directory: './client', binding: 'ASSETS', not_found_handling: '404-page',
  })

  writeFileSync(join(pages, '404.page.ts'), "export const render = 'request'")
  await buildSite(root)
  assert.ok(!existsSync(join(dist, 'client/404.html')))
  assert.deepEqual(config(dist).assets, { directory: './client', binding: 'ASSETS' })
})

test('a Cloudflare custom domain works with static assets and with a Worker', async (t) => {
  const { root, pages, dist } = project(t)
  const setDomain = (cloudflareDomain) =>
    writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ cloudflare: true, cloudflareDomain }))
  setDomain('kiem.build')
  await buildSite(root)
  assert.deepEqual(config(dist).routes, [{ pattern: 'kiem.build', custom_domain: true }])
  assert.equal(config(dist).main, undefined)

  setDomain('Docs-2.Kiem.build')
  writeFileSync(join(pages, 'index.page.ts'), "export const render = 'request'")
  await buildSite(root)
  assert.deepEqual(config(dist).routes, [{ pattern: 'docs-2.kiem.build', custom_domain: true }])
  assert.equal(config(dist).main, './worker.mjs')
})

test('Cloudflare accepts only one bare ASCII hostname', async (t) => {
  const { root, dist } = project(t)
  for (const cloudflareDomain of [
    'https://kiem.build', '*.kiem.build', 'kiem.build/docs', 'kiem.build:443',
    'localhost', '127.0.0.1', 'a..build', '-a.build', 'a-.build', 'kiém.build',
    'a'.repeat(64) + '.build', 'abc.'.repeat(63) + 'build', '', null, ['kiem.build'],
  ]) {
    writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ cloudflare: true, cloudflareDomain }))
    await assert.rejects(buildSite(root), /cloudflareDomain.*bare hostname/, JSON.stringify(cloudflareDomain))
  }
  assert.ok(!existsSync(dist))
})

test('Workers use Web APIs for request routes and fall back to ASSETS for static pages', async (t) => {
  const { root, pages, dist } = project(t)
  writeFileSync(join(pages, 'index.page.ts'), "export const load = () => ({ hidden: 'BUILD_ONLY_FIXTURE' })")
  writeFileSync(join(pages, '[name].kiem'), '<p>{{ greeting }}</p>')
  writeFileSync(
    join(pages, '[name].page.ts'),
    `
    export const render = 'request'
    export function load({ request, params }: { request: Request, params: { name: string } }) {
      if (params.name === 'fail') throw new Error('confidential')
      return { greeting: params.name + ' ' + new URL(request.url).searchParams.get('msg') }
    }
  `,
  )
  writeFileSync(join(pages, 'about.kiem'), '<h1>About</h1>')
  await buildSite(root)
  const wrangler = config(dist)
  assert.equal(wrangler.main, './worker.mjs')
  assert.deepEqual(wrangler.assets, { directory: './client', binding: 'ASSETS' })
  assert.ok(!existsSync(join(dist, 'server.mjs')))
  assert.ok(!existsSync(join(dist, 'client/worker.mjs')))
  const file = join(dist, wrangler.main)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /node:(fs|http)|BUILD_ONLY_FIXTURE/)
  const { default: worker } = await import(pathToFileURL(file).href)
  const env = {
    ASSETS: {
      fetch: (req) =>
        new URL(req.url).pathname === '/about'
          ? new Response('asset')
          : new Response('missing', { status: 404 }),
    },
  }
  const get = (path, method = 'GET') => worker.fetch(new Request('https://kiem.test' + path, { method }), env)
  const hello = await get('/Gent?msg=%3Chello%3E')
  assert.equal(hello.status, 200)
  assert.match(hello.headers.get('cache-control'), /no-store/)
  assert.match(await hello.text(), /<p>Gent &lt;hello&gt;<\/p>/)
  assert.equal((await get('/Gent', 'HEAD')).body, null)
  assert.equal((await get('/Gent', 'POST')).status, 405)
  assert.equal((await get('/%ZZ')).status, 400)
  assert.equal(await (await get('/about')).text(), 'asset')
  assert.equal((await get('/missing/data')).status, 404)
  const failure = await get('/fail')
  assert.equal(failure.status, 500)
  assert.doesNotMatch(await failure.text(), /confidential/)
})

test('Cloudflare rejects Node-only dependencies in a request loader', async (t) => {
  const { root, pages } = project(t)
  writeFileSync(
    join(pages, 'index.page.ts'),
    `
    import { readFileSync } from 'node:fs'
    export const render = 'request'
    export const load = () => ({ title: readFileSync('title.txt', 'utf8') })
  `,
  )
  await assert.rejects(buildSite(root), ({ diagnostic }) => {
    assert.equal(diagnostic.code, 'WORKER_NODE_IMPORT')
    assert.match(diagnostic.message, /node:fs/)
    assert.equal(diagnostic.file, 'src/pages/index.page.ts')
    assert.equal(diagnostic.line, 2)
    assert.equal(diagnostic.route, '/')
    return true
  })
})
