// The harness can import installed framework internals. The site has no JS or TS.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { compare, draft as french, files, fingerprint, http, inventory, moved, old } from './verify.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const repo = resolve(here, '../../..')
const packs = resolve(process.env.KIEM_ARTIFACTS ?? join(repo, '.kiem/artifacts'))
const { version } = JSON.parse(readFileSync(join(repo, 'package.json')))
const cwd = process.cwd()
assert.ok(process.env.DAY_RETURN_ORIGINAL, 'Set DAY_RETURN_ORIGINAL to the unmodified starter-i18n checkout at b3b44ad.')
const original = resolve(process.env.DAY_RETURN_ORIGINAL)
const input = ['kiem.config.json', ...['public', 'src'].flatMap(dir => files(join(original, dir)).map(file => dir + '/' + file))]
assert.equal(fingerprint(original, input), 'f35714d0c36cf74d695ea21195d303c92e769fe1d69fd1fbe77cfac8501e595c')
const root = mkdtempSync(join(tmpdir(), 'kiem-day-return-'))
const installed = join(root, 'node_modules/kiem')
const bin = join(installed, 'bin/kiem.mjs')
const read = file => readFileSync(join(root, file), 'utf8')
const write = (file, value) => writeFileSync(join(root, file), value)

function use(source) {
  for (const file of ['src', 'public', 'kiem.config.json']) {
    rmSync(join(root, file), { force: true, recursive: true })
    cpSync(join(source, file), join(root, file), { recursive: true })
  }
}

function run(cmd, ...args) {
  const result = spawnSync(cmd, args, { cwd: root, timeout: 120000, encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr + result.stdout)
}

function install() {
  const devDependencies = {}
  for (const name of ['kiem', 'node', 'markdown', 'cloudflare', 'netlify', 'vercel']) {
    const tarball = join(packs, 'kiemlabs-' + name + '-' + version + '.tgz')
    devDependencies[name === 'kiem' ? name : '@kiemlabs/' + name] = 'file:' + tarball
  }
  write('package.json', JSON.stringify({ private: true, type: 'module', devDependencies }))
  run('npm', 'install', '--offline', '--ignore-scripts', '--no-fund', '--no-audit')
  assert.equal(JSON.parse(read('node_modules/kiem/package.json')).version, version)
  console.log('Installed Kiem', version, 'on', process.version)
}

async function serve(host, state, output) {
  const args = host === 'preview' ? [bin, 'preview', '--port', '0'] : ['dist/server.mjs']
  const child = spawn(process.execPath, args, {
    cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(child, 'close')
  let origin
  child.stdout.on('data', chunk => { origin ??= String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0] })
  try {
    const deadline = Date.now() + 30000
    while (!origin && child.exitCode === null && Date.now() < deadline) await sleep(20)
    assert.ok(origin, host + ' did not start')
    await http(origin, host, state, output)
  } finally {
    child.kill()
    await closed
  }
}

async function trial(buildSite, createDevServer) {
  async function build(state) {
    for (const page of await buildSite(root)) assert.equal(page.jsBytes, 0)
    return inventory(root, state)
  }
  use(original)
  const before = await build('original')
  use(join(here, 'site'))
  assert.ok(files(join(root, 'src')).every(f => /\.(md|kiem|json)$/.test(f)))
  run(process.execPath, bin, 'check', '--links', '--seo', '--i18n', '--deny-warnings', '--max-js', '0')
  const baseline = await build('baseline')
  compare(before, baseline)
  assert.equal((await build('baseline')).hash, baseline.hash)

  const bruges = 'src/content/docs/brugge.fr.md'
  const gand = 'src/content/docs/gent.fr.md'
  const draft = read(bruges)
  const initial = read(gand)
  const rename = initial.replace('slug: gand', 'slug: le-gand\naliases: [' + old + ']')
  const dev = await createDevServer(root, 0)
  try {
    await dev.listen()
    const origin = 'http://127.0.0.1:' + dev.httpServer.address().port
    async function check(state, output) {
      await http(origin, 'dev', state, output)
      await serve('preview', state, output)
      await serve('node', state, output)
    }
    await check('baseline', baseline)
    write(bruges, draft.replace('draft: true\n', ''))
    const published = await build('public')
    const page = published.pages[french].view
    assert.ok(page.content.includes('Ponts et reflets à la tombée du jour.'))
    assert.ok(page.content.some(text => text.startsWith('Partez de la place du Bourg')))
    assert.deepEqual(page.content.slice(-7, -1), ['Prochaine promenade', '12 juin 2027', 'Durée', '60 minutes', 'Par personne', '8,00\u00a0€'])
    for (const [path, original] of Object.entries(baseline.pages)) {
      if (path === '/fr/accueil/' || path.includes('brug')) continue
      assert.deepEqual(published.pages[path], original)
    }
    await check('public', published)
    write(bruges, draft)
    const withdrawn = await build('withdrawn')
    assert.equal(withdrawn.hash, baseline.hash)
    await check('withdrawn', withdrawn)

    write(gand, rename)
    const renamed = await build('moved')
    await check('moved', renamed)
    write(gand, rename.replace(old, '/nl/steden/gent/'))
    await assert.rejects(buildSite(root), e => e.diagnostic?.code === 'DUPLICATE_OUTPUT' &&
      e.diagnostic.file === gand && e.diagnostic.related[0].file === 'src/content/docs/gent.md')
    assert.equal(fingerprint(join(root, 'dist')), renamed.hash)
    write(gand, rename)
    await hosts(buildSite, renamed)
  } finally { await dev.close() }

  use(original)
  assert.equal((await build('original')).hash, before.hash)
  console.log('PASS rollback to original source on the same packages')
}

async function hosts(buildSite, renamed) {
  function checkTarget(publicDir) {
    for (const path of Object.keys(renamed.pages)) {
      const file = path + 'index.html'
      assert.equal(Buffer.byteLength(read(publicDir + file)), renamed.pages[path].bytes)
    }
    assert.ok(!files(join(root, publicDir)).includes(old.slice(1) + 'index.html'))
  }
  const { node, ...config } = JSON.parse(read('kiem.config.json'))
  const select = (name, trailingSlash) => write('kiem.config.json', JSON.stringify({ ...config, [name]: true, trailingSlash }))
  select('cloudflare', 'always')
  await buildSite(root)
  assert.equal(JSON.parse(read('dist/wrangler.jsonc')).assets.html_handling, 'force-trailing-slash')
  assert.ok(read('dist/client/_redirects').includes(old + ' ' + moved + ' 301'))
  checkTarget('dist/client')
  for (const host of ['netlify', 'vercel']) {
    select(host, 'ignore')
    await buildSite(root)
    checkTarget(host === 'netlify' ? 'dist/client' : 'dist/.vercel/output/static')
    if (host === 'netlify') assert.ok(read('dist/client/_redirects').includes(old.slice(0, -1) + ' ' + moved + ' 301'))
    else assert.ok(JSON.parse(read('dist/.vercel/output/config.json')).routes.some(r =>
      r.status === 301 && r.headers.Location === moved && new RegExp(r.src).test(old)))
    for (const slash of ['always', 'never']) {
      select(host, slash)
      await assert.rejects(buildSite(root), e => e.diagnostic?.code === 'REDIRECT_UNSUPPORTED')
    }
  }
  console.log('PASS Cloudflare, Netlify and Vercel artifact checks')
}

try {
  install()
  process.chdir(root) // Match running the CLI from the project directory.
  const { buildSite } = await import(pathToFileURL(join(installed, 'lib/build.js')))
  const { createDevServer } = await import(pathToFileURL(join(installed, 'lib/dev.js')))
  await trial(buildSite, createDevServer)
} finally {
  process.chdir(cwd)
  rmSync(root, { force: true, recursive: true })
}
