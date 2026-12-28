import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { add, create, make } from '../lib/scaffold.js'

test('the published guide builds a meetup, independent counters, talk links and a request page', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'kiem-guide-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  create(parent, 'site')
  const root = join(parent, 'site')
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const client = (file) => read(join('dist/client', file))
  const page = 'src/pages/meetup.kiem'
  const talk = 'src/components/Talk.kiem'

  // Copy what a reader sees, including the actual file captions and decoded HTML.
  await buildSite(root)
  const guide = JSDOM.fragment(client('guide/index.html'))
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
})
