import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSite } from '../lib/build.js'
import { serve } from '../lib/http.js'

const movie = Buffer.from([0, 255, 254, 0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
const old = 'Tue, 03 Jan 2017 00:00:00 GMT'
const later = 'Tue, 10 Jan 2017 00:00:00 GMT'
const immutable = 'public, max-age=31536000, immutable'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-cache-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(name, data) {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
    return file
  }
  return { root, write }
}

// Use real HTTP so the adapter must also transfer exact lengths, status and
// empty response bodies correctly. Preserve conditional headers verbatim.
async function listen(t, dir, runtime = { serve, handler: async () => undefined }) {
  let server
  try {
    server = await runtime.serve(dir, runtime.handler, 0)
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error.code)) throw error
    t.diagnostic('SKIP: loopback sockets unavailable (' + error.code + ')')
    t.skip('Loopback sockets unavailable')
    return
  }
  t.after(() => server.close())
  const { port } = server.address()
  return (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers, method }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.setTimeout(10000, () => req.destroy(new Error('Static response timed out')))
    req.on('error', reject)
    req.end()
  })
}

test('standalone Node entry serves immutable generated JS and Motion CSS, while HTML and public files revalidate', async t => {
  const { root, write } = fixture(t)
  write('kiem.config.json', JSON.stringify({ node: true, experimental: { motion: true } }))
  write('src/pages/index.kiem', `<main data-scroll="fade-up" data-state='{"n":0}'>
    <button data-on-click="n++">Next</button><output data-value="n">0</output></main>`)
  write('src/pages/live.kiem', '<p>Live</p>')
  write('src/pages/live.page.ts', 'export const render = "request"')
  write('src/pages/404.kiem', '<p>Missing</p>')
  write('public/movie.mp4', movie)
  write('public/client-0123456789ab.js', 'ordinary')
  const reports = await buildSite(root)
  const home = reports.find(r => r.path === '/')
  const client = join(root, 'dist/client')
  const runtime = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const send = await listen(t, client, runtime)
  if (!send) return
  for (const [path, cache] of [
    ['/', 'no-cache'], ['/movie.mp4', 'no-cache'], ['/client-0123456789ab.js', 'no-cache'],
    [home.scripts[0].source, immutable], [home.motion.source, immutable],
  ]) {
    const data = readFileSync(join(client, path === '/' ? 'index.html' : path))
    const { status, headers, body } = await send(path + '?cache=1')
    assert.equal(status, 200)
    assert.deepEqual(body, data)
    assert.equal(headers['content-length'], String(data.length))
    assert.equal(headers['cache-control'], cache)
    assert.equal(headers['x-content-type-options'], 'nosniff')
    assert.equal(headers['accept-ranges'], 'bytes')
    assert.match(headers.etag, /^"[^"]+"$/)
    assert.ok(Number.isFinite(Date.parse(headers['last-modified'])))
    const head = await send(path, {}, 'HEAD')
    assert.equal(head.status, 200)
    assert.equal(head.body.length, 0)
    for (const name of ['cache-control', 'etag', 'last-modified', 'content-length', 'content-type', 'accept-ranges'])
      assert.equal(head.headers[name], headers[name])
    for (const method of ['GET', 'HEAD']) {
      const fresh = await send(path, { 'If-None-Match': headers.etag, Range: 'bytes=0-1' }, method)
      assert.equal(fresh.status, 304)
      assert.equal(fresh.body.length, 0)
      for (const key of ['etag', 'cache-control', 'last-modified']) assert.equal(fresh.headers[key], headers[key])
      assert.equal(fresh.headers['content-range'], undefined)
      assert.equal(fresh.headers['content-length'], undefined)
    }
  }
  const seek = await send('/movie.mp4', { Range: 'bytes=0-9' })
  assert.equal(seek.status, 206)
  assert.equal(seek.headers['content-range'], 'bytes 0-9/16')
  assert.deepEqual(seek.body, movie.subarray(0, 10))
  const conditional = { Range: 'bytes=0-1', 'If-None-Match': '*' }
  const live = await send('/live/', conditional)
  assert.equal(live.status, 200)
  assert.match(live.body.toString(), /<p>Live<\/p>/)
  assert.equal(live.headers['cache-control'], 'private, no-store')
  assert.equal(live.headers.etag, undefined)
  const fallback = await send('/missing', conditional)
  assert.equal(fallback.status, 404)
  assert.deepEqual(fallback.body, readFileSync(join(client, '404.html')))
  assert.equal(fallback.headers['content-range'], undefined)
  assert.equal(fallback.headers.etag, undefined)
  assert.equal((await send('/missing', conditional, 'HEAD')).body.length, 0)
  assert.equal((await send('/movie.mp4', conditional, 'POST')).status, 405)
})

test('only exact compiler-owned asset spellings qualify for immutable caching', async t => {
  const { root, write } = fixture(t)
  const style = '/_kiem/tailwind-0123456789ab.css'
  const other = ['/_kiem/tailwind.css', '/_kiem/client.js', '/_kiem/client-0123456789ab.css',
    '/_kiem/motion-0123456789AB.css', '/_kiem/tailwind-123.css', '/nested/_kiem/client-0123456789ab.js']
  for (const path of [style, ...other]) write(path, 'body{}')
  const index = '/_kiem/client-abcedf012345.js'
  write(index + '/index.html', '<p>Page</p>')
  const send = await listen(t, root)
  if (!send) return
  const css = await send(style)
  assert.equal(css.headers['cache-control'], immutable)
  assert.equal(css.body.toString(), 'body{}')
  for (const path of [...other, index]) assert.equal((await send(path)).headers['cache-control'], 'no-cache', path)
})

test('ETag lists, weak comparison, date precedence and same-size replacement', async t => {
  const { root, write } = fixture(t)
  const file = write('note.txt', 'before')
  utimesSync(file, new Date(old), new Date(old))
  const send = await listen(t, root)
  if (!send) return
  const get = headers => send('/note.txt', headers)
  const { headers: { etag } } = await get()
  for (const [headers, expected] of [
    [{ 'If-None-Match': '*' }, 304],
    [{ 'If-None-Match': '"unrelated", W/' + etag }, 304],
    [{ 'If-None-Match': '"stale"', 'If-Modified-Since': later }, 200],
    [{ 'If-Modified-Since': old }, 304],
    [{ 'If-Modified-Since': later }, 304],
    [{ 'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT' }, 200],
    [{ 'If-Modified-Since': '2028' }, 200],
    [{ 'If-Match': '*' }, 200],
    [{ 'If-Match': 'W/' + etag }, 412],
    [{ 'If-Match': etag, 'If-Unmodified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT' }, 200],
    [{ 'If-Unmodified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT' }, 412],
  ]) assert.equal((await get(headers)).status, expected, JSON.stringify(headers))

  const newer = write('next.txt', 'after!')
  utimesSync(newer, new Date(old), new Date(old))
  renameSync(newer, file)
  const current = await get({ 'If-None-Match': etag, 'If-Modified-Since': old })
  assert.equal(current.status, 200)
  assert.equal(current.body.toString(), 'after!')
  assert.notEqual(current.headers.etag, etag)
  assert.equal((await get({ Range: 'bytes=0-2', 'If-Range': etag })).status, 200)
})

test('single video ranges use inclusive byte offsets and honor If-Range', async t => {
  const { root, write } = fixture(t)
  const file = write('movie.mp4', movie)
  utimesSync(file, new Date(old), new Date(old))
  write('empty.mp4', '')
  const send = await listen(t, root)
  if (!send) return
  const { headers: { etag } } = await send('/movie.mp4')
  for (const [range, start, end, condition] of [
    ['bytes=0-9', 0, 9], ['bytes=5-5', 5, 5], ['bytes=10-', 10, 15, etag], ['bytes=-3', 13, 15, old],
    ['bytes=-99', 0, 15], ['BYTES=12-99999999999999999999', 12, 15],
  ]) {
    const { status, headers, body } = await send('/movie.mp4', { Range: range, ...(condition && { 'If-Range': condition }) })
    assert.equal(status, 206)
    assert.equal(headers['content-range'], `bytes ${start}-${end}/16`)
    assert.equal(headers['content-length'], String(end + 1 - start))
    assert.equal(headers['content-type'], 'video/mp4')
    assert.equal(headers['cache-control'], 'no-cache')
    assert.equal(headers.etag, etag)
    assert.deepEqual(body, movie.subarray(start, end + 1))
  }
  for (const range of ['bytes=16-', 'bytes=6-3', 'bytes=-0', 'bytes=99999999999999999999-']) {
    const result = await send('/movie.mp4', { Range: range })
    assert.equal(result.status, 416)
    assert.equal(result.headers['content-range'], 'bytes */16')
    assert.equal(result.headers['cache-control'], 'no-store')
    assert.equal(result.body.length, 0)
  }
  assert.equal((await send('/empty.mp4')).status, 200)
  const empty = await send('/empty.mp4', { Range: 'bytes=0-' })
  assert.equal(empty.status, 416)
  assert.equal(empty.headers['content-range'], 'bytes */0')
  for (const range of ['bytes=0-1,4-9', 'bytes=bad', 'bytes=-', 'items=1-2', 'bytes=1-2-3']) {
    const result = await send('/movie.mp4', { Range: range })
    assert.equal(result.status, 200)
    assert.equal(result.headers['content-range'], undefined)
    assert.deepEqual(result.body, movie)
  }
  for (const condition of ['"other"', 'W/' + etag, 'bad', later]) {
    const result = await send('/movie.mp4', { Range: 'bytes=1-2', 'If-Range': condition })
    assert.equal(result.status, 200)
    assert.deepEqual(result.body, movie)
  }
  const head = await send('/movie.mp4', { Range: 'bytes=1-2' }, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.headers['content-length'], '16')
  assert.equal(head.body.length, 0)
})
