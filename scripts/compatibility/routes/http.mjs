import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { site } from './plan.mjs'

const query = '?tag=a&tag=b&plus=%2B'
export async function matrix(label, origin, slash, assets = false) {
  let count = 0
  async function send(path, method) {
    count++
    return fetch(origin + path + query, { method, redirect: 'manual', signal: AbortSignal.timeout(10000) })
  }
  for (const [target, aliases] of [
    ['/nl/thuis', ['/home', '/thuis', '/nl/home']], ['/en/home', []],
    ['/blog/tags/open-source', ['/blog/tags/open%20source']],
  ]) {
    const canonical = slash === 'never' ? target : target + '/'
    for (const base of [...aliases, target]) for (const suffix of ['', '/']) {
      const path = base + suffix
      const moved = base !== target || (slash !== 'ignore' && path !== canonical)
      for (const method of ['GET', 'HEAD']) {
        const first = await send(path, method)
        const status = !moved ? 200 : assets && base === target ? 307 : 301
        assert.equal(first.status, status, label + ' ' + method + ' ' + path + ' → ' + first.status)
        if (method === 'HEAD') assert.equal(await first.text(), '')
        const location = first.headers.get('location')
        if (moved) {
          assert.ok(location)
          assert.equal(new URL(location, origin).href, origin + canonical + query)
          await first.body?.cancel()
        } else assert.equal(location, null)
        const final = moved ? await send(canonical, method) : first
        assert.equal(final.status, 200, label + ' second hop ' + path)
        if (method === 'HEAD') assert.equal(await final.text(), '')
        else {
          const doc = new JSDOM(await final.text()).window.document
          assert.equal(doc.querySelector('link[rel=canonical]')?.href, site + canonical)
          const other = target === '/nl/thuis' ? '/en/home' : '/nl/thuis'
          if (target !== '/blog/tags/open-source')
            assert.equal(doc.querySelector('nav [hreflang]')?.getAttribute('href'), other + (slash === 'never' ? '' : '/'))
        }
      }
    }
  }
  const post = await send('/home', 'POST')
  assert.equal(post.status, assets ? 301 : 405)
  await post.body?.cancel()
  const root = await send('/', 'GET')
  assert.equal(root.status, 404)
  await root.body?.cancel()
  console.log('PASS', label, slash, count, 'HTTP requests · alias POST', post.status)
}

export async function standalone(root, check, preview = false) {
  const bin = fileURLToPath(new URL('../../../bin/kiem.mjs', import.meta.url))
  const child = spawn(process.execPath, preview ? [bin, 'preview', '--port', '0'] : ['dist/server.mjs'], {
    cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(child, 'close')
  let text = ''
  child.stdout.on('data', data => { text += data })
  try {
    const deadline = Date.now() + 30000
    while (!text.match(/http:\/\/127\.0\.0\.1:\d+/) && child.exitCode === null && Date.now() < deadline) await sleep(20)
    const origin = text.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    assert.ok(origin, text)
    await check(origin)
  } finally {
    child.kill()
    await closed
  }
}

// Miniflare is optional and installed outside the project. Test the generated host files.
export async function workerd(root, tools, check) {
  const { Miniflare, convertV4MiniflareOptions } = createRequire(resolve(tools, 'package.json'))('miniflare')
  const dist = join(root, 'dist')
  const read = path => readFileSync(join(dist, path), 'utf8')
  const config = JSON.parse(read('wrangler.jsonc'))
  const assets = config.assets
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, name: config.name, compatibilityDate: config.compatibility_date,
    modules: true, script: config.main ? read(config.main) : 'export default { fetch() { return new Response(null, {status:404}) } }',
    assets: {
      directory: join(dist, assets.directory), binding: assets.binding, assetConfig: assets,
      routerConfig: { has_user_worker: !!config.main }, run_worker_first: assets.run_worker_first,
    },
  }))
  try { await check((await mf.ready).origin) } finally { await mf.dispose() }
}
