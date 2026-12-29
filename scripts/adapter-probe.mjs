// Optional local HTTP rehearsal. Use trusted archives and tools from docs/redirects.md.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

assert.equal(process.argv.length, 4, 'Pass the tarball directory and the Miniflare installation directory')
const { Miniflare, convertV4MiniflareOptions } = createRequire(resolve(process.argv[3], 'package.json'))('miniflare')
const archives = resolve(process.argv[2])
const packages = ['kiem', 'node', 'cloudflare', 'netlify', 'vercel'].map(name => {
  const files = readdirSync(archives).filter(file => file.startsWith('kiemlabs-' + name + '-') && file.endsWith('.tgz'))
  assert.equal(files.length, 1, 'Expected one archive for ' + name)
  return join(archives, files[0])
})

const root = mkdtempSync(join(tmpdir(), 'kiem-parity-'))
const cwd = join(root, 'project')
const dist = join(cwd, 'dist')
const cli = join(cwd, 'node_modules/.bin/kiem')
const write = (file, value) => writeFileSync(join(cwd, file), value)
const read = file => readFileSync(join(dist, file), 'utf8')
const move = { redirects: [{ from: '/old', to: '/guide', status: 301 }] }
const policy = { ...move, trailingSlash: 'never' }
function build(config, failure) {
  write('kiem.config.json', JSON.stringify(config))
  const run = () => execFileSync(process.execPath, [cli, 'build'], { cwd, stdio: 'pipe' })
  if (!failure) return run()
  const previous = read('kiem-manifest.json')
  assert.throws(run, error => error.stderr.toString().includes(failure))
  assert.equal(read('kiem-manifest.json'), previous)
}

async function serve(preview, check) {
  const child = spawn(process.execPath, preview ? [cli, 'preview', '--port', '0'] : ['server.mjs'], {
    cwd: preview ? cwd : join(root, 'standalone'),
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', KIEM_ORIGIN: 'https://canonical.invalid' },
  })
  const exit = once(child, 'exit')
  let output = ''
  child.stdout.on('data', bytes => { output += bytes })
  child.stderr.resume()
  async function waitFor(pattern) {
    for (let i = 0; i < 500 && child.exitCode === null; i++) {
      if (pattern.test(output)) return output.match(pattern)[0]
      await delay(20)
    }
    throw Error('Server did not report ' + pattern)
  }
  try {
    const origin = await waitFor(/http:\/\/127\.0\.0\.1:\d+/)
    await check(origin)
    if (!preview) {
      const pending = fetch(origin + '/api/health?slow')
      await waitFor(/startedSlow/)
      child.kill('SIGTERM')
      assert.equal(await (await pending).text(), 'https://canonical.invalid')
      assert.deepEqual(await exit, [0, null])
    }
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill()
    await exit
  }
}

async function workers(check) {
  const config = JSON.parse(read('wrangler.jsonc'))
  const assets = config.assets
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, name: config.name, compatibilityDate: config.compatibility_date,
    modules: true, script: read(config.main),
    assets: {
      directory: join(dist, assets.directory), binding: assets.binding, assetConfig: assets,
      routerConfig: { has_user_worker: true }, run_worker_first: assets.run_worker_first,
    },
  }))
  try { await check((await mf.ready).origin) } finally { await mf.dispose() }
}

// GET and HEAD share a status. POST must reach the action without following
// page redirects. Compare the first response only, including repeated queries.
const paths = [
  ['/', 200], ['/guide', 200], ['/guide/', 301, 405, '/guide'],
  ['/user/Ada', 200], ['/user/Ada/', 301, 405, '/user/Ada'], ['/user/bad', 500],
  ['/api/health', 200, 201], ['/api/health?fail', 500, 201],
  ['/subscribe', 200, 303], ['/subscribe/', 301, 303, '/subscribe'],
  ['/old?a=1&a=2&v=%2B', 301, 405, '/guide?a=1&a=2&v=%2B'], ['/old/', 301, 405, '/guide'],
  ['/asset.txt', 200], ['/missing', 404], ['/%ZZ', 400, 400],
]
async function matrix(origin, production = false) {
  for (const [path, status, post = 405, to] of paths) {
    for (const method of ['GET', 'HEAD', 'POST']) {
      const res = await fetch(origin + path, {
        method, redirect: 'manual', signal: AbortSignal.timeout(5000), body: method === 'POST' ? 'qa' : null,
        headers: production ? { 'x-forwarded-host': 'spoof.invalid', 'x-forwarded-proto': 'http' } : {},
      })
      const body = await res.text()
      assert.equal(res.status, method === 'POST' ? post : status, method + ' ' + path)
      assert.doesNotMatch(body, /confidential/)
      if (method === 'HEAD') assert.equal(body, '')
      if (res.status === 301) assert.equal(res.headers.get('location'), to)
      const base = production ? 'https://canonical.invalid' : origin
      if (res.status === 303) assert.equal(res.headers.get('location'), base + '/guide')
      if (res.status === 201) assert.equal(body, 'Hi qa')
      if (method === 'GET') {
        if (path === '/api/health') assert.equal(body, base)
        if (path === '/user/Ada') assert.match(body, /Hi Ada/)
        if (path === '/asset.txt') assert.equal(body, 'asset')
        if (status === 404) assert.match(body, /Gone forever/)
      }
    }
  }
}

try {
  mkdirSync(join(cwd, 'src/pages/api'), { recursive: true })
  mkdirSync(join(cwd, 'src/pages/user'))
  mkdirSync(join(cwd, 'public'))
  write('package.json', '{"name":"kiem-parity","type":"module","private":true}')
  execFileSync('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', ...packages], { cwd })
  write('public/asset.txt', 'asset')
  write('src/pages/index.kiem', '<h1>Home</h1>')
  write('src/pages/guide.kiem', '<h1>Guide</h1>')
  write('src/pages/404.kiem', '<h1>Gone forever</h1>')
  write('src/pages/subscribe.kiem', '<h1>Sign up</h1>')
  write('src/pages/subscribe.page.ts', 'export function POST({request}) { return Response.redirect(new URL("/guide", request.url),303) }')
  write('src/pages/user/[id].kiem', '<h1>Hi {{ name }}</h1>')
  write('src/pages/user/[id].page.ts', `
    export const render = 'request'
    export function load({params}) { if (params.id === 'bad') throw Error('confidential'); return { name: params.id } }
  `)
  write('src/pages/api/health.ts', `
    export async function GET({request}) {
      const url = new URL(request.url)
      if (url.searchParams.has('fail')) throw Error('confidential')
      if (url.searchParams.has('slow')) { console.log('startedSlow'); await new Promise(r => setTimeout(r, 500)) }
      return new Response(url.origin)
    }
    export async function POST({request}) { return new Response('Hi ' + await request.text(), { status: 201 }) }
  `)
  build({ cloudflare: true, ...policy })
  await workers(matrix)
  await serve(true, matrix)
  build({ node: true, ...policy })
  cpSync(dist, join(root, 'standalone'), { recursive: true })
  await serve(false, origin => matrix(origin, true))
  await serve(true, matrix)
  console.log('PASS 45 requests each on workerd, Node and both previews, plus Node shutdown')
  build({ node: true, cloudflare: true, ...move }, 'REDIRECT_UNSUPPORTED')
  for (const host of ['netlify', 'vercel']) {
    build({ [host]: true }, 'MISSING_ADAPTER')
    build({ [host]: true, node: true }, 'CONFLICTING_ADAPTERS')
  }
  build({ cloudflare: true, cloudflareBindings: { kv_namespaces: [{ binding: 'ASSETS', id: 'invalid' }] } }, 'INVALID_CLOUDFLARE_BINDINGS')
  for (const file of ['api', 'user', 'subscribe.page.ts']) rmSync(join(cwd, 'src/pages', file), { recursive: true })
  for (const host of ['cloudflare', 'netlify', 'vercel', 'node', 'netlify', 'plain']) {
    build(host === 'plain' ? {} : { [host]: true, ...(host === 'cloudflare' ? policy : move) })
    const expected = {
      cloudflare: ['wrangler.jsonc', 'client/_redirects'], netlify: ['client/_redirects', 'client/guide.html'],
      vercel: ['.vercel'], node: ['server', 'server.mjs'], plain: [],
    }
    for (const file of [...Object.values(expected).flat(), 'worker.mjs'])
      assert.equal(existsSync(join(dist, file)), expected[host].includes(file), host + ' ' + file)
    assert.match(read(host === 'netlify' ? 'client/guide.html' : 'client/guide/index.html'), /Guide/)
  }
  console.log('PASS adapter conflicts and sequential rebuilds ending in a plain static site')
} finally {
  rmSync(root, { recursive: true, force: true })
}
