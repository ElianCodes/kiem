import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { JSDOM } from 'jsdom'

const site = 'https://dayreturn.example'
const homes = ['/nl/thuis/', '/fr/accueil/', '/en/home/']
export const old = '/fr/villes/gand/'
export const moved = '/fr/villes/le-gand/'
export const draft = '/fr/villes/bruges/'
const lang = path => path.split('/')[1] || 'en'

function groups(state) {
  return [
    homes,
    ['/nl/steden/gent/', state === 'moved' ? moved : old, '/en/cities/ghent/'],
    ['/nl/steden/brugge/', ...state === 'public' ? [draft] : [], '/en/cities/bruges/'],
  ]
}

export function files(root) {
  return readdirSync(root, { withFileTypes: true, recursive: true }).filter(e => e.isFile())
    .map(e => relative(root, join(e.parentPath, e.name)).split(sep).join('/')).sort()
}

export function fingerprint(root, names = files(root)) {
  const hash = createHash('sha256')
  for (const file of names) hash.update(file + '\0').update(readFileSync(join(root, file))).update('\0')
  return hash.digest('hex')
}

// Compare what a reader gets with scripting disabled. Normalize layout whitespace,
// but preserve non-breaking spaces in currency labels and all control names.
function screen(html, path, state, dev = false) {
  const dom = new JSDOM(html)
  const doc = dom.window.document
  const all = selector => [...doc.querySelectorAll(selector)]
  const one = selector => doc.querySelector(selector)
  const text = node => node.textContent.trim().replace(/[\r\n\t ]+/g, ' ')
  const peers = groups(state).find(group => group.includes(path)) ?? homes
  try {
    if (!dev) assert.equal(one('script, [data-i18n]'), null)
    assert.equal(doc.documentElement.lang, lang(path))
    assert.deepEqual(all('link[rel=canonical]').map(e => e.href), [site + path])
    assert.equal(one('meta[property="og:url"]').content, site + path)
    assert.deepEqual(all('link[hreflang]').map(e => [e.hreflang, e.href]), [
      ...peers.map(p => [lang(p), site + p]),
      ...(path === '/' || state === 'original' && homes.includes(path) ? [['x-default', site + '/']] : []),
    ])
    const links = all('nav a')
    assert.deepEqual(links.map(e => [e.lang, text(e), e.href, e.getAttribute('aria-current') === 'page']),
      peers.map(p => [lang(p), lang(p), p, p === path]))
    if (homes.includes(path)) assert.deepEqual(all('.grid a').map(e => e.href),
      groups(state).slice(1).flat().filter(p => lang(p) === lang(path)))
    if (one('article')) assert.equal(!!one('dl + p'), peers.length < 3)
    const nav = one('nav')
    return {
      title: doc.title.toLowerCase(), menu: nav.getAttribute('aria-label') ?? text(doc.getElementById(nav.getAttribute('aria-labelledby'))),
      labels: links.map(e => e.getAttribute('aria-label').toLowerCase()),
      anchors: all('a').map(e => [e.href, text(e)]),
      content: all('h1,h2,main p,small,dt,dd,footer').map(text),
      date: one('time')?.dateTime,
      images: all('img').map(e => [e.src, e.alt]),
    }
  } finally { dom.window.close() }
}

export function inventory(root, state) {
  const dist = join(root, 'dist')
  const client = join(dist, 'client')
  const paths = ['/', ...groups(state).flat()]
  const html = files(client).filter(f => f.endsWith('.html'))
  assert.deepEqual(html, paths.map(path => path.slice(1) + 'index.html').sort())
  assert.ok(!files(client).some(f => /\.[cm]?js$/.test(f)))
  const read = file => readFileSync(join(client, file), 'utf8')
  const xml = new JSDOM(read('sitemap.xml'), { contentType: 'application/xml' })
  const urls = [...xml.window.document.querySelectorAll('loc')].map(e => e.textContent)
  xml.window.close()
  assert.deepEqual(urls.sort(), paths.map(p => site + p).sort())
  for (const file of files(client)) {
    if (state !== 'public') assert.ok(!read(file).includes(draft), file)
    if (state === 'moved') assert.ok(!read(file).includes(old), file)
  }
  const pages = {}
  for (const path of paths) {
    const source = read(path.slice(1) + 'index.html')
    pages[path] = { view: screen(source, path, state), bytes: Buffer.byteLength(source) }
  }
  return { pages, hash: fingerprint(dist) }
}

export function compare(before, after) {
  const rows = []
  for (const [path, { view, bytes }] of Object.entries(before.pages)) {
    const next = after.pages[path]
    assert.deepEqual(next.view, view, path)
    rows.push({ path, before: bytes, after: next.bytes, delta: next.bytes - bytes })
  }
  console.table(rows)
  console.log('HTML bytes', rows.reduce((n, r) => n + r.before, 0), '→', rows.reduce((n, r) => n + r.after, 0))
  console.log('dist SHA-256', after.hash)
}

export async function http(origin, host, state, { pages }) {
  const query = '?tag=a&tag=b&plus=%2B'
  const dev = host === 'dev'
  async function send(path, status, method = 'GET', to) {
    const res = await fetch(origin + path + query, { method, redirect: 'manual', signal: AbortSignal.timeout(20000) })
    const body = await res.text()
    assert.equal(res.status, status, [host, state, method, path, res.status, body.slice(0, 100)].join(' '))
    if (to) assert.equal(new URL(res.headers.get('location'), origin).href, origin + to + query)
    if (method === 'HEAD') assert.equal(body, '')
    return body
  }
  for (const [path, { view }] of Object.entries(pages)) {
    const html = await send(path, 200)
    assert.deepEqual(screen(html, path, state, dev), view, host + ' ' + path)
  }
  if (state !== 'public') await send(draft, 404)
  if (state === 'moved') {
    for (const method of ['GET', 'HEAD']) {
      for (const [alias, target] of [['/home', homes[0]], ['/thuis', homes[0]], ['/gent', '/nl/steden/gent/'], [old.slice(0, -1), moved]]) {
        for (const suffix of ['', '/']) await send(alias + suffix, 301, method, target)
      }
      await send(moved.slice(0, -1), 301, method, moved)
      await send(moved, 200, method)
    }
  }
  console.log('PASS HTTP', host, state, Object.keys(pages).length, 'pages')
}
