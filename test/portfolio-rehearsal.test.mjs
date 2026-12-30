import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { add } from '../lib/scaffold.js'

function portfolio(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-portfolio-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function write(path, value) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value))
  }
  const read = path => readFileSync(join(root, 'dist/client', path), 'utf8')
  return { root, write, read }
}

// One-time import only. An author must resolve ambiguous historical names
// before committing stable IDs. Kiem builds consume just the IDs.
function legacyTitles(talks) {
  const ids = new Map()
  const key = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  for (const { id, title, aliases = [] } of talks) for (const value of [title, ...aliases]) {
    const name = key(value)
    if (ids.has(name) && ids.get(name) !== id) throw new Error('Ambiguous talk name: ' + name)
    ids.set(name, id)
  }
  return value => ids.get(key(value))
}

test('adding a talk appearance, a panel and an archived talk keeps independent totals and partial dates', async t => {
  const { root, write, read } = portfolio(t)
  const talks = [{ id: 'tooling', title: 'Build tools', aliases: ['Small builds'], bookable: true }]
  assert.throws(() => legacyTitles([...talks, { id: 'other', title: 'Small Builds!' }]), /Ambiguous talk name/)
  const tour = [{ event: 'Spring', date: '2025', talkId: legacyTitles(talks)('Small builds!') }]
  write('kiem.config.json', { data: {
    talks: 'src/data/talks.json', tour: { source: 'src/data/tour.json', references: { talkId: 'talks' } },
  } })
  write('src/pages/index.kiem', `<main>
    <article data-each="talk of data.talks">
      <h2>{{ talk.title }}</h2><i data-if="talk.bookable">Bookable</i>
      <p data-each="stop of talk.referencedBy.tour">{{ stop.event }}</p>
    </article>
    <ol><li data-each="stop of data.tour"><time>{{ stop.date }}</time>{{ stop.event }}
      <strong data-if="stop.references.talkId">{{ stop.references.talkId.title }}</strong>
    </li></ol>
  </main>`)
  async function render() {
    write('src/data/talks.json', talks)
    write('src/data/tour.json', tour)
    const [page] = await buildSite(root)
    assert.ok(!page.loader && page.jsBytes === 0)
    return JSDOM.fragment(read('index.html'))
  }
  const before = await render()
  assert.equal(before.querySelector('strong').textContent, 'Build tools')
  tour.push({ event: 'Summer', date: '2026-07', talkId: 'tooling' }, { event: 'Panel', date: '2026-08-03' })
  talks.push({ id: 'old', title: 'Floppy disks', bookable: false })
  tour.push({ event: 'Archive', date: '1997', talkId: 'old' })
  const after = await render()
  const text = selector => [...after.querySelectorAll(selector)].map(e => e.textContent)
  assert.deepEqual(text('time'), ['2025', '2026-07', '2026-08-03', '1997'])
  assert.deepEqual(text('i'), ['Bookable'])
  assert.deepEqual(text('article:first-child p'), ['Spring', 'Summer'])
  assert.deepEqual(text('article:last-of-type p'), ['Archive'])
  assert.deepEqual(text('li strong'), ['Build tools', 'Build tools', 'Floppy disks'])
  assert.equal(after.querySelector('li:nth-child(3) strong'), null)
})

test('old tag URLs redirect once and a nested RSS feed keeps stable GUIDs across a failed edit', async t => {
  const { root, write, read } = portfolio(t)
  const site = 'https://example.org'
  const alias = '/blog/tags/reactnative'
  const tag = '/blog/tags/react%20native'
  const feed = '/feeds/blog.xml'
  const config = { site, node: true, trailingSlash: 'never', redirects: [{ from: alias, to: tag, status: 301 }],
    blog: { tags: { aliases: { reactnative: 'react native' } }, title: 'Tools & guides', rss: feed, markdown: true } }
  write('kiem.config.json', config)
  add(root, ['blog', 'node'])
  write('src/content/blog/tools.md', '# 🧰 Tools\n\n## Making & sharing\n')
  const metadata = { date: '2026-03-01', tags: ['reactnative'], guid: 'legacy-id&1' }
  write('src/content/blog/tools.json', metadata)
  await buildSite(root)
  async function server(revision) {
    const entry = pathToFileURL(join(root, 'dist/server/entry.mjs'))
    entry.searchParams.set('revision', revision)
    const { handler } = await import(entry.href)
    const app = createApp(join(root, 'dist/client'), handler)
    return (path, method) => app(new Request(site + path, { method }))
  }
  const request = await server('published')
  for (const method of ['GET', 'HEAD']) {
    const redirect = await request(alias, method)
    assert.equal(redirect.status, 301)
    assert.equal(redirect.headers.get('location'), tag)
    assert.equal((await request(tag, method)).status, 200)
    assert.match((await request(feed, method)).headers.get('content-type'), /application\/xml/)
  }
  const saved = read(feed)
  assert.equal(await (await request(feed)).text(), saved)
  const xml = new JSDOM(saved, { contentType: 'application/xml' }).window.document
  assert.equal(xml.querySelector('channel > title').textContent, 'Tools & guides')
  assert.equal(xml.querySelector('guid').textContent, metadata.guid)
  assert.equal(xml.querySelector('item title').textContent, '🧰 Tools')
  write('src/content/blog/tools.json', { ...metadata, guid: 'invalid\u0001value' })
  await assert.rejects(buildSite(root), error => error.diagnostic.code === 'BLOG_CONFIG')
  assert.equal(read(feed), saved)
  write('src/content/blog/tools.json', { ...metadata, draft: true })
  await assert.rejects(buildSite(root), error => error.diagnostic.code === 'REDIRECT_MISSING_TARGET')
  write('kiem.config.json', { ...config, redirects: [] })
  await buildSite(root)
  const withdrawn = await server('withdrawn')
  assert.equal((await withdrawn(tag)).status, 404)
  assert.equal((await withdrawn(alias)).status, 404)
  assert.doesNotMatch(read(feed), /legacy-id/)
})

test('migration options preserve GitHub fragments and feed fields independently of archive labels', async t => {
  const { root, write, read } = portfolio(t)
  const site = 'https://garden.example'
  const rss = { title: 'Plants & tools', description: 'From <home>', language: 'en-gb',
    link: '/', author: 'garden@example.org (A & B)', categories: true }
  const blog = { headingIds: 'github', rss, tags: { aliases: { sweetpea: 'sweet pea', 'a & b': 'a-b' }, labels: { 'sweet pea': 'Peas' } } }
  write('kiem.config.json', { site, blog })
  add(root, ['blog'])
  write('src/content/blog/sow.md', [
    '---', 'date: 2026-03-01', 'tags: [SweetPea, "A & B"]', '---',
    '# Seeds', '', '## Start & finish!', '', '## Start & finish!', '', '## [Earlier](#start--finish-1)',
    '', '## *Café*’s tools', '', '## 🌱', '', '## 🌱', '',
  ].join('\n'))
  await buildSite(root)
  const html = JSDOM.fragment(read('blog/sow/index.html'))
  assert.deepEqual([...html.querySelectorAll('h2')].map(h => h.id),
    ['start--finish', 'start--finish-2', 'start--finish-1', 'cafés-tools', 'section', 'section-1'])
  assert.equal(html.querySelector('a[rel=tag]').textContent, 'Peas')
  const xml = new JSDOM(read('blog.xml'), { contentType: 'application/xml' }).window.document
  const get = selector => xml.querySelector(selector).textContent
  for (const field of ['title', 'description', 'language']) assert.equal(get('channel > ' + field), rss[field])
  assert.equal(get('channel > link'), site)
  assert.equal(get('item author'), rss.author)
  assert.deepEqual([...xml.querySelectorAll('category')].map(n => n.textContent), ['SweetPea', 'A & B'])
  assert.equal(get('item guid'), get('item link'))
  assert.equal(xml.querySelector('guid').getAttribute('isPermaLink'), 'true')
  for (const option of [{ headingIds: 'auto' }, { rss: { link: '//outside.example' } },
    { rss: { categories: 'true' } }, { rss: { path: null } }, { rss: { unknown: true } }]) {
    write('kiem.config.json', { site, blog: { ...blog, ...option } })
    await assert.rejects(buildSite(root), error => error.diagnostic.code === 'BLOG_CONFIG')
  }
})
