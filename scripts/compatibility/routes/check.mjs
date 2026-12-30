// Run from the repository after npm run build:framework. No public route API is installed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { analyzeProject, buildSite } from '../../../lib/build.js'
import { createDevServer } from '../../../lib/dev.js'
import { translatedRoute } from '../../../lib/content-inspection.js'
import { fixture, plan, prefixes, site, template } from './plan.mjs'
import { matrix, standalone, workerd } from './http.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'kiem-names-'))
const root = join(tmp, 'prototype')
const tools = process.argv[2]
const read = file => readFileSync(join(root, 'dist', file), 'utf8')
function write(file, value, dir = root) {
  const path = join(dir, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
}

function setup(rows, policy, host, trailingSlash) {
  const model = plan(rows, policy, trailingSlash)
  for (const name of model.providers[0].templates) write('src/pages/' + name, template)
  const config = { site, [host]: true, trailingSlash, redirects: model.redirects }
  write('kiem.config.json', config)
  return { ...model, config }
}

function verify({ providers, bindings }) {
  const sitemap = new JSDOM(read('client/sitemap.xml'), { contentType: 'application/xml' }).window.document
  const urls = [...sitemap.querySelectorAll('loc')].map(e => e.textContent)
  assert.deepEqual(urls.sort(), bindings.map(b => site + b.href).sort())
  for (const b of bindings) {
    const doc = new JSDOM(read('client' + b.output)).window.document
    const peers = bindings.filter(other => other.edition.id === b.edition.id && other.edition.locale)
    const links = selector => [...doc.querySelectorAll(selector)].map(e =>
      [e.getAttribute('hreflang'), new URL(e.getAttribute('href'), site).href])
    const expected = items => items.map(e => [e.edition.locale, site + e.href])
    assert.equal(doc.querySelector('link[rel=canonical]').href, site + b.href)
    assert.equal(doc.querySelector('meta[property="og:url"]').content, site + b.href)
    assert.deepEqual(links('link[rel=alternate]'), expected(peers))
    assert.deepEqual(links('a[hreflang]'), expected(peers.filter(other => other !== b)))
    assert.equal(doc.querySelector('p').textContent, JSON.stringify(b.params))
    assert.equal(doc.querySelector('nav a').dataset.route, 'authored')
    assert.ok(urls.includes(site + doc.querySelector('nav a').getAttribute('href')))
    assert.equal(doc.querySelector('script'), null)
    assert.equal(b.sources[0], providers[0].entries.find(row => row.path === b.path).sources[0])
  }
}

async function build(model) {
  const { reports } = await analyzeProject(root, { providers: model.providers, links: true, inspect: true })
  for (const report of reports) {
    assert.equal(report.jsBytes, 0)
    assert.ok(report.links.every(link => !link.problem))
  }
  await buildSite(root, model.providers)
  verify(model)
  return reports
}

const servePreview = check => standalone(root, check, true)

async function lifecycle() {
  const rows = fixture()
  const policy = { ...prefixes, nl: '' }
  rows[0].aliases = ['/home/']
  const revise = () => setup(rows, policy, 'node', 'always')
  const original = await build(revise())
  const dutch = original.find(r => r.path === '/trouwen/gent')
  const french = translatedRoute(dutch, original, 'fr')
  assert.equal(french.path, '/fr/mariage/gand')
  assert.deepEqual(french.publication.params, { city: 'gent' })
  rows[3].path = '/mariage/ville'
  rows[3].aliases.push('/fr/mariage/gand/')
  const renamed = await build(revise())
  const moved = translatedRoute(dutch, renamed, 'fr')
  assert.equal(moved.path, '/fr/mariage/ville')
  for (const key of ['params', 'routeId', 'edition']) assert.deepEqual(moved.publication[key], french.publication[key])
  await servePreview(async origin => {
    const get = path => fetch(origin + path, { redirect: 'manual' })
    for (const from of ['/fr/mariage/gand/', '/fr/ceremonie/gand']) {
      const first = await get(from)
      assert.equal(first.status, 301)
      assert.equal(first.headers.get('location'), '/fr/mariage/ville/')
      assert.equal((await get('/fr/mariage/ville/')).status, 200)
    }
  })
  rows[3].draft = true
  const withdrawn = await build(revise())
  assert.throws(() => translatedRoute(dutch, withdrawn, 'fr'), e => e.diagnostic.code === 'CONTENT_TRANSLATION_UNAVAILABLE')
  await servePreview(async origin => {
    for (const path of ['/fr/mariage/gand/', '/fr/mariage/ville/', '/fr/ceremonie/gand'])
      assert.equal((await fetch(origin + path, { redirect: 'manual' })).status, 404)
  })
  console.log('PASS rename and withdrawal · original parameters, switch links, alternates, canonical, sitemap and HTTP')
}

async function hosts() {
  for (const slash of ['always', 'never', 'ignore']) {
    const model = setup(fixture(), prefixes, 'node', slash)
    await build(model)
    await standalone(root, origin => matrix('Node', origin, slash))
    if (slash !== 'always') continue
    await servePreview(origin => matrix('preview', origin, slash))
    const dev = await createDevServer(root, 0, false, model.providers)
    try {
      await dev.listen()
      await matrix('dev', 'http://127.0.0.1:' + dev.httpServer.address().port, slash)
    } finally { await dev.close() }
  }
  const cf = setup(fixture(), prefixes, 'cloudflare', 'always')
  await build(cf)
  checkFiles(cf)
  assert.match(read('client/_redirects'), /\/blog\/tags\/open%20source \/blog\/tags\/open-source\/ 301/)
  if (tools) {
    await workerd(root, tools, origin => matrix('assets', origin, 'always', true))
    write('src/pages/api/status.ts', 'export function GET() { return new Response("OK") }')
    await buildSite(root, cf.providers)
    assert.equal(JSON.parse(read('wrangler.jsonc')).assets.run_worker_first, true)
    await workerd(root, tools, origin => matrix('Worker', origin, 'always'))
    rmSync(join(root, 'src/pages/api/status.ts'))
  } else console.log('SKIP local workerd · supply the Miniflare tools directory')
}

async function controls() {
  const dir = join(tmp, 'plain')
  const page = (file, source) => write('src/pages/' + file, source, dir)
  page('home.kiem', '<a data-route="authored" data-bind-href="href">Home</a>')
  const load = 'export const load = ({ path }) => ({ href: path })'
  page('home.page.ts', load)
  page('news/index.kiem', '<p>News</p>')
  page('tags/[tag].kiem', '<p>{{ tag }} {{ href }}</p>')
  page('tags/[tag].page.ts', `export const paths = () => [{ tag: 'open source' }]
    export const load = ({ params, path }) => ({ tag: params.tag, href: path })`)
  const before = await buildSite(dir)
  assert.deepEqual(before.map(r => r.path).sort(), ['/home', '/news', '/tags/open source'])
  const files = () => ['home', 'news', 'tags/open source'].map(name =>
    readFileSync(join(dir, 'dist/client', name, 'index.html'), 'utf8'))
  const outputs = files()
  assert.match(outputs[0], /data-route="authored" href="\/home\/"/)
  assert.match(outputs[2], /open source \/tags\/open%20source\//)
  page('home.page.ts', load + '\nexport const route = { id: "home", path: "/thuis/", aliases: ["/home/"] }')
  assert.deepEqual(await buildSite(dir, []), before)
  assert.deepEqual(files(), outputs)

  const [nl, en] = fixture()
  nl.aliases = ['/home/']
  await build(setup([nl], { nl: '' }, 'node', 'always'))
  nl.path = '/'
  await build(setup([nl], { nl: '' }, 'node', 'always'))
  await servePreview(async origin => {
    const first = await fetch(origin + '/home', { redirect: 'manual' })
    assert.equal(first.status, 301)
    assert.equal(first.headers.get('location'), '/')
    assert.equal((await fetch(origin + '/', { redirect: 'manual' })).status, 200)
  })
  nl.path = '/home'
  nl.aliases = []
  await build(setup([nl, en], prefixes, 'node', 'always'))
  console.log('PASS unchanged file defaults, one language, explicit root and identical prefixed slugs')
}

// The CLI has no provider injection flag. Give it ordinary files and loader data
// for the same five URLs, then compare the HTML with the private binding experiment.
function checkFiles({ config, providers, bindings }) {
  const dir = join(tmp, 'files')
  write('kiem.config.json', config, dir)
  for (const { path, data } of providers[0].entries) {
    write('src/pages' + path + '.kiem', template, dir)
    write('src/pages' + path + '.page.ts', 'export function load() { return ' + JSON.stringify(data) + ' }', dir)
  }
  const bin = fileURLToPath(new URL('../../../bin/kiem.mjs', import.meta.url))
  const cli = (...args) => {
    const result = spawnSync(process.execPath, [bin, ...args, '--json'], { cwd: dir, encoding: 'utf8', timeout: 60000 })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr + result.stdout)
    return JSON.parse(result.stdout)
  }
  const check = cli('check', '--static', '--links', '--max-js', '0')
  assert.deepEqual(check.diagnostics, [])
  assert.deepEqual(check.routes.map(r => r.path).sort(), bindings.map(b => b.path).sort())
  cli('build')
  for (const file of [...bindings.map(b => b.output), '/sitemap.xml'])
    assert.equal(readFileSync(join(dir, 'dist/client', file), 'utf8'), read('client' + file))
  console.log('PASS public CLI check --static --links --max-js 0 · same five HTML files and sitemap')
}

async function conflicts() {
  const [nl, en, city, french, tag] = fixture()
  assert.throws(() => plan([nl], {}, 'always'), /Missing prefix for nl/)
  const resolve = rows => plan(rows, prefixes, 'always')
  assert.throws(() => resolve([nl, { ...en, template: 'start.kiem' }]), /home.kiem and start.kiem/)
  assert.throws(() => resolve([nl, { ...nl }]), e => e.diagnostic.code === 'CONTENT_DUPLICATE_EDITION')
  assert.throws(() => resolve([nl, { ...city, path: '/THUIS' }]),
    e => e.diagnostic.code === 'DUPLICATE_OUTPUT' && e.diagnostic.related[0].file !== e.diagnostic.file)
  assert.throws(() => resolve([nl, { ...en, aliases: ['/nl/%74huis/'] }]), /home.en.json.*home.nl.json/)
  assert.throws(() => resolve([nl, { ...en, aliases: ['/home'] }]), /home.en.json.*home.nl.json/)
  assert.throws(() => resolve([nl, tag, { ...tag, id: 'existing', aliases: [] }]),
    e => e.diagnostic.code === 'DUPLICATE_OUTPUT' && e.diagnostic.related[0].file.includes('open.default'))
  assert.throws(() => resolve([nl, tag, { ...tag, id: 'old', path: '/blog/tags/open source', aliases: [] }]),
    /open.default.json.*old.default.json/)
  for (const bad of ['//host', '/bad%2Fname', '/%2e%2e', '/old?key=value', '/old#fragment'])
    assert.throws(() => resolve([{ ...nl, aliases: [bad] }]), e => e.diagnostic.code === 'REDIRECT_INVALID_PATH')

  const model = setup([nl, en, city, french, tag], prefixes, 'node', 'always')
  await build(model)
  const prior = read('kiem-manifest.json')
  write('public/badge.svg', '<svg/>')
  write('src/pages/series/[num].kiem', '<p>Archive</p>')
  write('src/pages/series/[num].page.ts', 'export const paths = () => [{ num: "404" }]')
  write('src/pages/api/status.ts', 'export function GET() { return new Response("OK") }')
  const rule = (from, to = '/nl/thuis/') => ({ from, to, status: 301 })
  for (const [from, owner] of [
    ['/en/home', 'src/pages/home.kiem'], ['/badge.svg', 'public/badge.svg'],
    ['/series/404', 'src/pages/series/[num].kiem'], ['/api/status', 'src/pages/api/status.ts'],
  ]) {
    write('kiem.config.json', { ...model.config, redirects: [rule(from)] })
    await assert.rejects(buildSite(root, model.providers), e => e.diagnostic.code === 'REDIRECT_CONFLICT' &&
      e.diagnostic.file === 'kiem.config.json' && e.message.includes('redirects[0]') && e.message.includes(owner))
  }
  for (const [code, redirects] of [
    ['LOOP', [rule('/a', '/b/'), rule('/b', '/a/')]],
    ['CHAIN', [rule('/a', '/b/'), rule('/b')]],
    ['MISSING_TARGET', [rule('/old', '/withdrawn/')]],
    ['UNSUPPORTED', [rule('/old', '/api/status/')]],
  ]) {
    write('kiem.config.json', { ...model.config, redirects })
    await assert.rejects(buildSite(root, model.providers), e => e.diagnostic.code === 'REDIRECT_' + code)
  }
  assert.equal(read('kiem-manifest.json'), prior)
  console.log('PASS collisions, malformed paths, loops, chains, missing or API targets and rollback')
}

async function staticHosts() {
  for (const host of ['netlify', 'vercel']) {
    const model = setup(fixture(), prefixes, host, 'ignore')
    await build(model)
    if (host === 'netlify') assert.match(read('client/_redirects'), /\/home \/nl\/thuis\/ 301/)
    else assert.ok(JSON.parse(read('.vercel/output/config.json')).routes.some(r =>
      r.status === 301 && r.headers.Location === '/nl/thuis/' && new RegExp(r.src).test('/home')))
    for (const trailingSlash of ['always', 'never']) {
      write('kiem.config.json', { ...model.config, trailingSlash })
      await assert.rejects(buildSite(root, model.providers), e => e.diagnostic.code === 'REDIRECT_UNSUPPORTED')
    }
  }
  const { config, providers } = setup(fixture(), prefixes, 'cloudflare', 'ignore')
  for (const cloudflare of [true, false]) {
    write('kiem.config.json', { ...config, cloudflare })
    await assert.rejects(buildSite(root, providers), e => e.diagnostic.code === 'REDIRECT_UNSUPPORTED')
  }
  console.log('PASS Netlify and Vercel output and unsupported host policies')
}

try {
  await controls()
  await lifecycle()
  await staticHosts()
  await hosts()
  await conflicts()
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
