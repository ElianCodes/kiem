import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { createApp } from '../lib/http.js'
import { add } from '../lib/scaffold.js'
import { presets } from '../lib/motion-presets.js'

function site(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem motion-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const client = join(root, 'dist/client')
  const read = file => readFileSync(join(client, file), 'utf8')
  function write(file, source) {
    const path = join(root, 'src', file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, source)
  }
  return { root, client, read, write }
}

function stylesheet(html) {
  const { window } = new JSDOM(html)
  const links = window.document.head.querySelectorAll('link[rel="stylesheet"]')
  assert.equal(links.length, 1)
  const url = links[0].getAttribute('href')
  window.close()
  assert.match(url, /^\/_kiem\/motion-[a-f0-9]{12}\.css$/)
  return url
}

test('motion respects existing data attributes until explicitly enabled', async t => {
  const { root, write, read } = site(t)
  write('pages/index.kiem', '<p data-scroll="fade-up" data-motion="author">Hello</p>')
  assert.deepEqual(add(root, ['motion'], true).files, ['kiem.config.json'])
  assert.equal(existsSync(join(root, 'kiem.config.json')), false)
  const [route] = await buildSite(root)
  assert.deepEqual(route.stylesheets, [])
  assert.equal(route.motion, undefined)
  assert.match(read('index.html'), /data-motion="author"/)
  assert.doesNotMatch(read('index.html'), /_kiem\/motion-/)
  assert.deepEqual(add(root, ['motion']).added, ['motion'])
  assert.deepEqual(add(root, ['motion']).files, [])
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'kiem.config.json'))), { experimental: { motion: true } })
  await assert.rejects(buildSite(root), e => e.diagnostic?.code === 'INVALID_MOTION')
  writeFileSync(join(root, 'kiem.config.json'), '{"experimental":{"motion":false}}')
  assert.deepEqual((await buildSite(root))[0].stylesheets, [])
})

test('static paths share CSS by rendered recipes, ignoring empty loops, comments and examples', async t => {
  const { root, write, read, client } = site(t)
  add(root, ['motion'])
  write('layouts/Shell.kiem', '<!doctype html><html><head><title>Test</title></head><body><slot /></body></html>')
  write('components/Card.kiem', `<article data-scroll="fade-up">
    <slot name="label"><b data-scroll="zoom-in">Fallback</b></slot>
  </article>`)
  write('pages/[view].kiem', `<Shell>
      <!-- <p data-scroll="zoom-in">Example</p> -->
      <code>&lt;p data-reveal="fade-up"&gt;</code>
      <Card data-each="item of items"><template slot="label">{{ item }}</template></Card>
      <details data-if="more" data-motion="expand"><summary>More</summary>Info</details>
    </Shell>`)
  write('pages/[view].page.ts', `
    export const paths = () => ['plain', 'short', 'long', 'more'].map(view => ({view}))
    export function load({params: {view}}) {
      return {items: view === 'plain' ? [] : view === 'short' ? ['A'] : ['A','B'], more: view === 'more'}
    }`)
  const routes = await buildSite(root)
  assert.ok(routes.every(r => r.jsBytes === 0 && r.scripts.length === 0))
  assert.deepEqual(routes.find(r => r.path === '/plain').stylesheets, [])
  assert.doesNotMatch(read('plain/index.html'), /_kiem\/motion-/)
  const short = stylesheet(read('short/index.html'))
  assert.equal(stylesheet(read('long/index.html')), short)
  const [use] = routes.find(r => r.path === '/long').motion.uses
  assert.equal(use.file, 'src/components/Card.kiem')
  assert.equal(use.count, 2)
  const more = stylesheet(read('more/index.html'))
  assert.notEqual(more, short)
  assert.deepEqual(readdirSync(join(client, '_kiem')).sort(), [basename(short), basename(more)].sort())
  const css = read(short)
  assert.deepEqual(routes.find(r => r.path === '/short').stylesheets, [{ source: short, bytes: Buffer.byteLength(css) }])
  assert.equal(css.match(/@keyframes/g)?.length, 1)
  assert.match(css, /prefers-reduced-motion:\s*no-preference/)
  assert.match(css, /animation-timeline:\s*view\(\)/)
  assert.match(css, /:focus-within/)
  assert.doesNotMatch(css, /zoom-in|reveal|details-content/)
  assert.match(read(more), /::details-content/)
  assert.match(read(more), /interpolate-size/)
})

test('Node and Workers serve the same reachable motion CSS without executing a loader at build time', async t => {
  const { root, write, client, read } = site(t)
  writeFileSync(join(root, 'kiem.config.json'), '{"experimental":{"motion":true},"node":true,"cloudflare":true}')
  write('components/Unused.kiem', '<p data-scroll="zoom-in">Other</p>')
  write('components/Filters.kiem', `<button popovertarget="filters">Filters</button>
    <div id="filters" popover data-place="bottom-start" data-motion="fade-up">Options</div>`)
  write('pages/live.kiem', '<main><p data-if="live" data-reveal="fade-up">Live</p><Filters data-if="show" /></main>')
  write('pages/live.page.ts', `export const render = 'request'
    export const load = ({request}) => ({
      live: !request.url.endsWith('?empty'), show: request.url.endsWith('?show')
    })`)
  const [route] = await buildSite(root)
  assert.equal(route.jsBytes, 0)
  assert.deepEqual(route.motion.uses.map(u => u.preset).sort(), ['motion:fade-up', 'place:bottom-start', 'reveal:fade-up'])
  const [{ source }] = route.stylesheets
  const css = read(source)
  assert.deepEqual(route.stylesheets, [{ source, bytes: Buffer.byteLength(css) }])
  for (const token of ['position-try-fallbacks', '@starting-style', 'allow-discrete', 'trigger-scope', 'play-once'])
    assert.ok(css.includes(token), token)
  assert.doesNotMatch(css, /zoom-in/)
  const load = file => import(pathToFileURL(join(root, 'dist', file)).href)
  const { handler } = await load('server/entry.mjs')
  const { default: worker } = await load('worker.mjs')
  const env = { ASSETS: { fetch: createApp(client, async () => undefined) } }
  for (const run of [createApp(client, handler), req => worker.fetch(req, env)]) {
    const get = path => run(new Request('https://kiem.test' + path))
    await Promise.all(['/live?empty', '/live', '/live?show', '/live?empty'].map(async path => {
      const response = await get(path)
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.equal(html.includes('Options'), path.endsWith('?show'))
      if (path.endsWith('?empty')) assert.doesNotMatch(html, /_kiem\/motion-/)
      else assert.equal(stylesheet(html), source)
      assert.doesNotMatch(html, /<script\b/)
    }))
    const asset = await get(source)
    assert.match(asset.headers.get('content-type'), /text\/css/)
    assert.equal(await asset.text(), css)
  }
})

test('opt-in motion diagnoses invalid, dynamic and conflicting recipes at the source', async t => {
  const { root, write } = site(t)
  add(root, ['motion'])
  write('components/Card.kiem', '<p>Card</p>')
  for (const markup of [
    '<div data-scroll="unknown"></div>',
    '<div data-scroll="curtain"></div>',
    '<img src="/a.png" data-scroll="progress">',
    '<ol data-scroll="fly-through"></ol>',
    '<li data-scroll="stack"></li>',
    '<div data-scroll="fold"></div>',
    '<h2 data-scroll="milestone">Day one</h2>',
    '<img src="/a.png" alt="" data-scroll="cover-flow">',
    '<div data-scroll="parallax"></div>',
    '<li data-scroll="carousel"></li>',
    '<img src="/a.png" alt="" data-scroll="turn">',
    '<span data-scroll="shadows"></span>',
    '<p data-scroll="horizontal"></p>',
    '<p data-scroll="reverse-columns"></p>',
    '<div data-bind-data-scroll="effect"></div>',
    '<div data-scroll="{{ effect }}"></div>',
    '<Card data-scroll="fade-up" />',
    '<div data-scroll="zoom-in" data-reveal="fade-up"></div>',
    '<div data-motion="expand"></div>',
    '<div data-place="bottom-start"></div>',
  ]) {
    write('pages/index.kiem', '<main>\n  ' + markup + '\n</main>')
    await assert.rejects(buildSite(root), ({ diagnostic: d }) =>
      /MOTION/.test(d?.code) && d.file === 'src/pages/index.kiem' && d.line === 2 && !!d.hint, markup)
  }
})

test('development middleware serves edited motion CSS without stale recipes', async t => {
  const { root, write } = site(t)
  add(root, ['motion'])
  write('pages/index.kiem', '<p data-scroll="zoom-in">First</p>')
  const vite = await createDevServer(root, 5173, true)
  t.after(() => vite.close())
  async function get(url) {
    const req = { url, method: 'GET', socket: { localPort: 5173 }, headers: { host: '127.0.0.1:5173' } }
    const res = new PassThrough()
    const headers = new Map()
    res.setHeader = (key, value) => headers.set(key, value)
    res.getHeader = key => headers.get(key)
    res.writeHead = status => { res.statusCode = status; return res }
    vite.middlewares(req, res, error => res.destroy(error ?? new Error('Unhandled ' + url)))
    const body = await text(res)
    assert.equal(res.statusCode, 200)
    return body
  }
  const first = stylesheet(await get('/'))
  assert.match(await get(first), /zoom-in/)
  write('pages/index.kiem', '<p data-scroll="fade-up">Edited</p>')
  const next = stylesheet(await get('/'))
  assert.notEqual(next, first)
  const css = await get(next)
  assert.match(css, /fade-up/)
  assert.doesNotMatch(css, /zoom-in/)

  add(root, ['node'])
  write('pages/live.kiem', '<div data-if="show"><p data-scroll="fade-up">Hello</p></div>')
  write('pages/live.page.ts', `export const render = 'request'
    export const load = ({request}) => ({show: request.url.endsWith('?show')})`)
  assert.doesNotMatch(await get('/live'), /_kiem\/motion-/)
  assert.equal(stylesheet(await get('/live?show')), next)
  assert.doesNotMatch(await get('/live'), /_kiem\/motion-/)
})

test('why --motion reports source locations, exact CSS and the same costs in text and JSON', async t => {
  const { root, write, read } = site(t)
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const cli = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
  const run = (status, ...args) => {
    const result = spawnSync(process.execPath, [cli, 'why', ...args, '--root', root], { encoding: 'utf8' })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stdout + result.stderr)
    return result.stdout
  }
  writeFileSync(join(root, 'kiem.config.json'), '{"generator":false,"experimental":{"motion":true},"node":true}')
  write('pages/index.kiem', '<!doctype html><html><title>Implicit</title><body><Card /><Card /></body></html>')
  write('components/Card.kiem', '<div data-scroll="fade-up">Card</div>')
  write('pages/plain.kiem', '<h1>Home</h1>')
  write('pages/live.kiem', '<Card />')
  write('pages/live.page.ts', 'export const render = "request"')
  await buildSite(root)
  const html = read('index.html')
  assert.doesNotMatch(html, /name="generator"/)
  const css = read(stylesheet(html))
  const text = run(0, '/', '--motion', '--source', '--js', '--css')
  assert.ok(text.includes(css.trim()))
  assert.match(text, /Direct JavaScript\s+0 B/)
  assert.match(text, /2 × data-scroll="fade-up"/)
  assert.match(text, /src\/components\/Card.kiem:1:/)
  assert.doesNotMatch(text, /public\/_kiem/)
  const { routes, reasons } = JSON.parse(run(0, '--motion', '--source', '--json'))
  const home = routes.find(r => r.path === '/').motion
  assert.equal(home.css, css)
  assert.deepEqual(home.presets, { included: 1, available: Object.keys(presets).length })
  assert.ok(text.includes(`1 of ${home.presets.available} presets`))
  assert.match(text, /reduced motion/)
  const plain = routes.find(r => r.path === '/plain').motion
  assert.deepEqual(plain.presets, { included: 0, available: Object.keys(presets).length })
  assert.equal(plain.bytes, 0)
  assert.equal(plain.source, undefined)
  assert.equal(plain.css, '')
  assert.equal(home.bytes, Buffer.byteLength(css))
  assert.ok(reasons['/live'].some(line => line.includes('Possible declarations')))
  assert.ok(reasons['/plain'].some(line => line.includes('No Kiem motion CSS')))
  assert.equal(JSON.parse(run(0, '/', '--motion', '--json')).routes[0].motion.css, undefined)
  assert.equal(JSON.parse(run(1, '/', '--source', '--json')).diagnostics[0].code, 'USAGE')
})

test('motion points to the exact attribute and distinguishes generated Markdown locations', async t => {
  const { root, write } = site(t)
  add(root, ['markdown', 'motion'])
  write('pages/index.kiem', '<p\n  id="title"\n  data-scroll="fdae-up">Demo</p>')
  await assert.rejects(buildSite(root), ({ diagnostic: d }) =>
    d.code === 'INVALID_MOTION' && d.line === 3 && d.column === 16 && d.hint.includes('fade-up')
      && d.edit.before === 'fdae-up' && d.edit.after === 'fade-up')
  write('pages/index.kiem', '<p data-scroll="f&#100;ae-up">Demo</p>')
  await assert.rejects(buildSite(root), ({ diagnostic: d }) =>
    d.code === 'INVALID_MOTION' && d.suggestion === 'fade-up' && !d.edit)
  write('pages/index.kiem', '<div data-bind-popover="flag" data-place="bottom-start"></div>')
  await assert.rejects(buildSite(root), ({ diagnostic: d }) => d.code === 'INVALID_MOTION' && d.hint.includes('literal'))
  write('pages/index.kiem', '<p\n  data-scroll="fade-up">Demo</p>')
  write('pages/docs.md', '<article data-scroll="fade-up">Page</article>')
  const routes = await buildSite(root)
  assert.equal(routes.find(r => r.path === '/').motion.uses[0].line, 2)
  assert.equal(routes.find(r => r.path === '/docs').motion.uses[0].origin, 'generated')
})

test('motion keeps static HTML bytes and coexists with authored metadata, scripts and Tailwind', async t => {
  const { root, write, read } = site(t)
  const fragment = `<main id=sample hidden>
  <input readonly data-scroll="zoom-in" inert/>
  <details data-motion="expand"><summary>Q</summary>A</details>
</main>`
  write('pages/index.kiem', `<!doctype html><html><head><meta name="generator" content="Handwritten">
    <script type="application/json">"data-reveal=fade-up"</script></head><body>${fragment}</body></html>`)
  add(root, ['tailwind', 'motion'])
  const [route] = await buildSite(root)
  const html = read('index.html')
  assert.ok(html.includes(fragment))
  assert.equal(html.match(/name="generator"/g).length, 1)
  assert.equal(route.stylesheets.length, 2)
  assert.equal(route.jsBytes, 0)
  assert.deepEqual(route.motion.uses.map(use => use.preset), ['scroll:zoom-in', 'motion:expand'])
})

test('one hundred uses cost the same stylesheet as one, with no browser JS', async t => {
  const { root, write, read } = site(t)
  add(root, ['motion'])
  write('pages/[size].kiem', '<figure data-each="n of items" data-scroll="fade-up">{{ n }}</figure>')
  write('pages/[size].page.ts', `
    export const paths = () => [0, 1, 100].map(size => ({size: String(size)}))
    export function load({params}) { return {items: Array.from({length: +params.size}, (_, i) => i)} }
  `)
  const routes = await buildSite(root)
  const report = n => routes.find(route => route.path === '/' + n).motion
  assert.ok(routes.every(r => !r.jsBytes && !r.scripts.length))
  assert.equal(report(0).bytes, 0)
  assert.equal(report(100).uses[0].count, 100)
  assert.equal(report(1).source, report(100).source)
  assert.equal(report(1).bytes, report(100).bytes)
  const css = read(report(1).source)
  assert.equal(css.match(/@keyframes/g).length, 1)
  assert.doesNotMatch(css, /zoom-in|details-content|popover|play-once/)
})

test('the CLI explains how to go from disabled to a first scroll effect', async t => {
  const { root, write } = site(t)
  const { execFileSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const cli = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
  const run = (...args) => execFileSync(process.execPath, [cli, ...args, '--root', root], { encoding: 'utf8' })
  write('pages/index.kiem', '<figure data-scroll="fade-up">Print</figure>')
  assert.match(run('why', '/', '--motion'), /Motion is off.*kiem add motion/)
  const added = run('add', 'motion')
  assert.match(added, /experimental\.motion/)
  assert.match(added, /<figure data-scroll="fade-up">/)
  assert.match(added, /kiem why \/ --motion --source/)
  assert.equal(JSON.parse(run('doctor', '--json')).config.experimental.motion, true)
  assert.match(run('why', '/', '--motion', '--source'), /@keyframes kiem-scroll-fade-up/)
})

test('only scroll fade-up uses the longer cover range', () => {
  const fade = presets['scroll:fade-up']
  assert.match(fade, /from \{ opacity: \.18; translate: 0 3rem;/)
  assert.match(fade, /@supports .*\(animation-range: entry 0% cover 32%\)/)
  assert.match(fade, /animation-range: entry 0% cover 32%;/)
  assert.match(presets['scroll:zoom-in'], /animation-range: entry 0% entry 65%;/)
  assert.match(presets['reveal:fade-up'], /from \{ opacity: \.55; translate: 0 1rem;/)
  assert.match(presets['motion:fade-up'], /opacity: 0;\s+translate: 0 \.5rem;/)
})

test('scroll study presets keep distinct timelines, keyboard exceptions and a visible fallback', async t => {
  const { root, write, read } = site(t)
  add(root, ['motion'])
  write('pages/index.kiem', `<div aria-hidden="true" data-scroll="progress"></div>
    <img data-scroll="curtain" src="/print.svg" alt="Mountain">
    <ul><li data-scroll="fly-through"><a href="/">Back</a></li></ul>`)
  const [route] = await buildSite(root)
  const css = read(stylesheet(read('index.html')))
  assert.equal(route.motion.presets.included, 3)
  assert.equal(route.jsBytes, 0)
  assert.match(css, /animation-timeline: scroll\(root block\)/)
  assert.match(css, /:dir\(rtl\)/)
  assert.match(css, /img\[data-scroll="curtain"\]/)
  assert.match(css, /clip-path: inset/)
  assert.match(css, /exit 100%/)
  assert.match(css, /li\[data-scroll="fly-through"\]:not\(:focus-within/)
  assert.equal(css.match(/prefers-reduced-motion: no-preference/g).length, 3)
  assert.doesNotMatch(css, /zoom-in|fade-up|play-once|@starting-style/)
})

test('fold and milestone keep the navigation and labels out of the fading content', async t => {
  const { root, write, read } = site(t)
  add(root, ['motion'])
  write('pages/cover.kiem', `<header data-scroll="fold">
    <nav><a href="/">Home</a></nav><h1>Title</h1>
  </header>`)
  write('pages/entries.kiem', `<ol><li><span data-scroll="milestone" aria-hidden="true"></span>Sunrise</li></ol>`)
  const routes = await buildSite(root)
  assert.ok(routes.every(route => !route.jsBytes && route.motion.presets.included === 1))
  const fold = read(stylesheet(read('cover/index.html')))
  const dot = read(stylesheet(read('entries/index.html')))
  for (const css of [fold, dot]) {
    assert.match(css, /prefers-reduced-motion: no-preference/)
    assert.match(css, /@supports/)
    assert.match(css, /:focus-within/)
    assert.doesNotMatch(css, /(?:^|\s)body[ {:]|\.cover|\.field-notes|<\/style/)
  }
  assert.match(fold, /header\[data-scroll="fold"\]/)
  assert.match(fold, /scroll\(root block\)/)
  assert.match(fold, /--kiem-fold-height/)
  assert.doesNotMatch(fold, /milestone|fly-through/)
  assert.match(dot, /span\[data-scroll="milestone"\]/)
  assert.match(dot, /animation-timeline: view\(\)/)
  assert.doesNotMatch(dot, /kiem-scroll-fold|sticky|opacity: 0/)
})

test('one stack sheet serves six and seven cards, independent of the card markup', async t => {
  const { root, write, read } = site(t)
  add(root, ['motion'])
  write('pages/[size].kiem', `<ol data-if="visible" data-scroll="stack">
    <li data-each="card of cards"><article>{{ card }}</article></li>
  </ol>`)
  write('pages/[size].page.ts', `
    export const paths = () => ['0', '6', '7'].map(size => ({ size }))
    export function load({ params }) {
      return { visible: params.size !== '0', cards: Array.from({ length: Number(params.size) }, (_, i) => i + 1) }
    }`)
  const routes = await buildSite(root)
  assert.ok(routes.every(route => !route.jsBytes && !route.unmeasuredScripts))
  assert.doesNotMatch(read('0/index.html'), /motion-/)
  const url = stylesheet(read('6/index.html'))
  const seven = read('7/index.html')
  assert.equal(stylesheet(seven), url)
  assert.equal(JSDOM.fragment(seven).querySelectorAll('ol[data-scroll="stack"] > li').length, 7)
  const css = read(url)
  assert.match(css, /sibling-index\(\)/)
  assert.match(css, /sibling-count\(\)/)
  assert.match(css, /prefers-reduced-motion: no-preference/)
  assert.match(css, /:focus-within/)
  assert.match(css, /:target/)
  assert.doesNotMatch(css, /:nth-child|carousel|parallax|cover-flow|horizontal|\.study-/)
})

test('carousel and parallax only share axis defaults when both effects render', async t => {
  const { root, write, read } = site(t)
  add(root, ['motion'])
  const track = '<section data-scroll="carousel"><div><p>First</p><p>Second</p></div></section>'
  const image = '<img data-scroll="parallax" src="/print.svg" alt="Dunes">'
  write('pages/pan.kiem', image)
  write('pages/slides.kiem', track)
  write('pages/both.kiem', track.replace('First', image))
  await buildSite(root)
  const css = name => read(stylesheet(read(name + '/index.html')))
  assert.doesNotMatch(css('pan'), /carousel|--kiem-slides/)
  assert.doesNotMatch(css('slides'), /parallax/)
  assert.match(css('both'), /--kiem-parallax-axis: inline/)
  assert.match(css('both'), /sibling-count\(\)/)
})

test('the ten scroll studies isolate layout CSS and tree-shake the combined page per static path', async () => {
  const { analyze } = await import('../lib/build.js')
  const { fileURLToPath } = await import('node:url')
  const root = fileURLToPath(new URL('../examples/scroll-studies/', import.meta.url))
  const routes = await analyze(root, { links: true })
  assert.equal(routes.length, 11)
  const selected = {
    '/opening': ['scroll:progress', 'scroll:fold'], '/reveal': ['scroll:curtain'],
    '/directory': ['scroll:shadows', 'scroll:fly-through'], '/carousel': ['scroll:carousel', 'scroll:parallax'],
    '/flow': ['scroll:cover-flow'], '/stack': ['scroll:stack'], '/strip': ['scroll:horizontal'],
    '/columns': ['scroll:reverse-columns'], '/objects': ['scroll:turn'],
    '/timeline': ['scroll:fade-up', 'scroll:zoom-in', 'scroll:milestone'],
  }
  for (const route of routes) {
    const { path, motion } = route
    if (path !== '/') {
      // A study supplies the design. Kiem owns each scroll timeline and its fallback.
      const css = readFileSync(join(root, 'public', path.slice(1) + '.css'), 'utf8')
      assert.doesNotMatch(css, /@keyframes|animation[-:]|(?:view|scroll)-timeline|position:\s*sticky/, path)
    }
    assert.equal(route.mode, 'static')
    assert.equal(route.jsBytes, 0)
    assert.equal(route.unmeasuredScripts, false)
    assert.deepEqual(route.links.filter(l => l.problem), [])
    const expected = path === '/' ? Object.values(selected).flat() : selected[path]
    assert.deepEqual(motion.uses.map(use => use.preset).sort(), [...expected].sort(), path)
    assert.equal(motion.presets.included, expected.length)
    assert.equal(motion.bytes > 0, expected.length > 0)
    if (path === '/timeline') assert.equal(motion.uses.find(use => use.preset === 'scroll:milestone').count, 6)
    if (path === '/directory') assert.equal(motion.uses.find(use => use.preset === 'scroll:fly-through').count, 12)
    if (path !== '/') assert.deepEqual(
      route.stylesheets.map(sheet => sheet.source),
      ['/gallery.css', path + '.css', ...(motion.source ? [motion.source] : [])],
    )
  }
})
