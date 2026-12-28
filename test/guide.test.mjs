import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { add, create, make } from '../lib/scaffold.js'

// The tutorial lives on kiem.build. Build its source separately from the reader’s project.
async function buildGuide(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-tutorial-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['src', 'public', 'kiem.config.json']) {
    cpSync(new URL('../starter/' + dir, import.meta.url), join(root, dir), { recursive: true })
  }
  const routes = await buildSite(root)
  assert.equal(routes.find((r) => r.path === '/guide').jsBytes, 0)
  return (file) => readFileSync(join(root, 'dist/client', file), 'utf8')
}

test('the published guide builds a meetup, independent counters, talk links and a request page from minimal', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'kiem-guide-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  create(parent, 'site')
  const root = join(parent, 'site')
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const client = (file) => read(join('dist/client', file))
  const page = 'src/pages/meetup.kiem'
  const talk = 'src/components/Talk.kiem'

  // Copy what a reader sees, including the actual file captions and decoded HTML.
  const tutorial = await buildGuide(t)
  const guide = JSDOM.fragment(tutorial('guide/index.html'))
  assert.deepEqual((await buildSite(root)).map((r) => r.path), ['/'])
  function copy(section, file, edit = (source) => source) {
    const example = [...guide.querySelectorAll('#' + section + ' > .example')].find(
      (figure) => figure.querySelector('figcaption').textContent === file,
    )
    assert.ok(example, `Missing ${file} in #${section}`)
    writeFileSync(join(root, file), edit(example.querySelector('pre code').textContent))
  }
  async function staticMeetup() {
    const route = (await buildSite(root)).find((r) => r.path === '/meetup')
    assert.equal(route.mode, 'static')
    assert.equal(route.jsBytes, 0)
    const doc = JSDOM.fragment(client('meetup/index.html'))
    assert.equal(doc.querySelector('h1').textContent, 'Meetup in Gent')
    return doc
  }

  make(root, 'page', 'meetup')
  copy('pages', page)
  await staticMeetup()
  make(root, 'loader', 'meetup')
  copy('data', 'src/pages/meetup.page.ts')
  for (const step of ['data', 'components']) {
    if (step === 'components') {
      make(root, 'component', 'Talk')
      copy(step, talk)
    }
    copy(step, page)
    const schedule = await staticMeetup()
    const rows = [...schedule.querySelectorAll('article')]
    assert.deepEqual(rows.map((row) => row.querySelector('h2').textContent), ['HTML first', 'CSS grids'])
    assert.deepEqual(rows.map((row) => row.querySelector('time').dateTime), ['18:00', '19:00'])
    assert.deepEqual(rows.map((row) => row.querySelector('strong')?.textContent), ['Workshop', undefined])
  }

  copy('state', 'src/components/Counter.kiem')
  copy('state', page)
  const interactive = (await buildSite(root)).find((r) => r.path === '/meetup')
  assert.equal(interactive.mode, 'static')
  assert.ok(interactive.jsBytes > 0)
  assert.deepEqual(interactive.clientSources, ['src/components/Counter.kiem'])
  const { window } = new JSDOM(client('meetup/index.html'), { runScripts: 'outside-only' })
  t.after(() => window.close())
  const { document } = window
  assert.equal(document.scripts.length, 1)
  const counts = () => [...document.querySelectorAll('article output')].map((el) => el.textContent)
  assert.deepEqual(counts(), ['0', '0'])
  window.eval(client(document.scripts[0].src))
  document.dispatchEvent(new window.Event('DOMContentLoaded'))
  const [first, second] = document.querySelectorAll('[data-on-click="count++"]')
  first.click()
  first.click()
  second.click()
  assert.deepEqual(counts(), ['2', '1'])
  document.querySelector('[data-on-click="count = 0"]').click()
  assert.deepEqual(counts(), ['0', '1'])

  make(root, 'page', 'talks/[slug]')
  copy('paths', 'src/pages/talks/[slug].page.ts')
  copy('paths', 'src/pages/talks/[slug].kiem')
  copy('paths', talk, (heading) => read(talk).replace(/<h2>.*?<\/h2>/s, heading))
  await buildSite(root)
  const schedule = JSDOM.fragment(client('meetup/index.html'))
  const links = [...schedule.querySelectorAll('article h2 a')]
  assert.deepEqual(links.map((link) => link.href), ['/talks/html/', '/talks/css/'])
  for (const link of links) {
    const detail = JSDOM.fragment(client(link.href + 'index.html'))
    assert.equal(detail.querySelector('h1').textContent, link.textContent)
    assert.equal(detail.querySelector('a').href, '/meetup/')
    assert.equal(detail.querySelector('script'), null)
  }

  mkdirSync(join(root, 'public'))
  copy('layouts', 'public/style.css')
  make(root, 'layout', 'Shell')
  copy('layouts', 'src/layouts/Shell.kiem')
  copy('layouts', page)
  copy('layouts', 'src/pages/talks/[slug].kiem')
  const withLayout = await buildSite(root)
  assert.equal(withLayout.find((r) => r.path === '/meetup').jsBytes, interactive.jsBytes)
  assert.equal(client('style.css'), read('public/style.css'))
  for (const code of guide.querySelectorAll('#why pre code, #checks pre code')) {
    for (const [, path] of code.textContent.matchAll(/(?:why|inspect|check) (\/\S*)/g)) {
      assert.ok(withLayout.some((route) => route.path === path), 'Unknown tutorial route ' + path)
    }
  }
  for (const link of links) {
    const detail = new JSDOM(client(link.href + 'index.html')).window
    t.after(() => detail.close())
    const doc = detail.document
    assert.equal(doc.title, link.textContent + ' · Gent meetup')
    assert.ok(doc.head.querySelector('meta[name="description"]').content.startsWith(link.textContent + ' starts at '))
    assert.equal(doc.querySelectorAll('main').length, 1)
    assert.equal(doc.querySelector('a').href, '/meetup/')
    assert.equal(doc.scripts.length, 0)
  }

  add(root, ['node'])
  make(root, 'page', 'welcome')
  make(root, 'loader', 'welcome')
  copy('server', 'src/pages/welcome.page.ts')
  copy('server', 'src/pages/welcome.kiem')
  const welcome = (await buildSite(root)).find((r) => r.path === '/welcome')
  assert.equal(welcome.mode, 'request')
  assert.equal(welcome.jsBytes, 0)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')))
  for (const [query, name] of [['?name=Elian', 'Elian'], ['', 'guest']]) {
    const response = await handler(new Request('https://example.test/welcome/' + query))
    const doc = JSDOM.fragment(await response.text())
    assert.equal(doc.querySelector('h1').textContent, `Welcome, ${name}!`)
    assert.equal(doc.querySelector('a').href, '/meetup/')
    assert.equal(doc.querySelector('script'), null)
  }

  copy('server > details', 'src/pages/welcome.page.ts')
  make(root, 'page', '404')
  copy('deploy > details', 'src/pages/404.kiem')
  const config = JSON.parse(read('kiem.config.json'))
  writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ ...config, site: 'https://example.com' }))
  await buildSite(root)
  assert.match(client('sitemap.xml'), /https:\/\/example\.com\/talks\/html\//)
  assert.doesNotMatch(client('sitemap.xml'), /\/404|\/welcome/)
  assert.match(client('robots.txt'), /https:\/\/example\.com\/sitemap\.xml/)
  const updated = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href + '?updated')
  const app = createApp(join(root, 'dist/client'), updated.handler)
  const visit = (path) => app(new Request('https://example.com' + path))
  const html = await visit('/welcome/')
  assert.equal(html.headers.get('content-language'), 'en')
  assert.match(await html.text(), /Welcome, guest!/)
  assert.deepEqual(await (await visit('/welcome/?name=Elian&format=json')).json(), { name: 'Elian' })
  const missing = await visit('/missing')
  assert.equal(missing.status, 404)
  assert.match(await missing.text(), /We couldn’t find that page/)
})

test('all five setup choices show public commands without browser scripts', async (t) => {
  const read = await buildGuide(t)
  const { window } = new JSDOM(read('guide/index.html'))
  t.after(() => window.close())
  const doc = window.document
  const style = doc.createElement('style')
  style.textContent = read('style.css')
  doc.head.append(style)
  assert.equal(doc.scripts.length, 0)
  const { tag } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).publishConfig
  assert.ok(doc.querySelector('#start').textContent.includes(`npm view create-kiem@${tag} version`))
  assert.match(doc.querySelector('#checkout pre code').textContent, /^npm ci\nnpm run build\nnode packages\/create-kiem\/index\.mjs my-site/)
  for (const name of ['npm', 'pnpm', 'yarn', 'bun', 'deno']) {
    doc.querySelector('label[for="setup-' + name + '"]').click()
    const visible = [...doc.querySelectorAll('.install > div')].filter(
      (panel) => window.getComputedStyle(panel).display !== 'none',
    )
    assert.equal(visible.length, 1)
    assert.equal(visible[0].className, 'setup-' + name)
    const commands = [...visible[0].querySelectorAll('pre code')].map((el) => el.textContent).join('\n')
    const generator = name === 'deno'
      ? `deno run --allow-read --allow-write npm:create-kiem@${tag} my-site`
      : 'npm create kiem my-site'
    assert.ok(commands.startsWith(`${generator}\ncd my-site\n`), name)
    assert.doesNotMatch(commands, /npm ci|packages\/create-kiem/)
    assert.ok(commands.split('\n').at(-1).startsWith(name))
  }
})
