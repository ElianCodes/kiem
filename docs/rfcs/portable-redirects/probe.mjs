// Run only against an owned, read-only preview of the migration fixture.
import assert from 'node:assert/strict'

const origin = new URL(process.argv[2])
assert.ok(['http:', 'https:'].includes(origin.protocol) && origin.href === origin.origin + '/',
  'Pass a bare HTTP(S) origin without credentials, path, query or fragment')
const tags = ['web development', 'open source', 'react native', 'open web',
  'github actions', 'google cloud', 'static hosting', 'google fonts']
const moves = tags.flatMap(tag => {
  const from = '/blog/tags/' + encodeURIComponent(tag)
  const to = '/blog/tags/' + tag.replaceAll(' ', '-')
  return [[from, to], [from + '/', to]]
})
moves.push(['/rss.xml', '/blog.xml'])

async function check(method, path, target) {
  const url = new URL(path, origin)
  const res = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(10000) })
  try {
    assert.equal(res.status, target ? 301 : 200)
    if (method === 'HEAD') assert.equal(res.body, null)
    if (target) {
      const location = res.headers.get('location')
      assert.ok(location, 'missing Location')
      const actual = new URL(location, url)
      assert.ok(actual.href === new URL(target, origin).href, 'unexpected Location')
    }
  } finally {
    await res.body?.cancel()
  }
}

let failed = 0
let total = 0
for (const method of ['GET', 'HEAD']) {
  for (const query of ['', '?a=one&a=two&empty=&escaped=%2B&utm_source=old']) {
    const cases = moves.map(([from, to]) => [from + query, to + query])
    for (const to of new Set(moves.map(([, to]) => to))) cases.push([to + query])
    for (const [path, target] of cases) {
      total++
      try {
        await check(method, path, target)
      } catch (error) {
        failed++
        console.error(method, path.split('?')[0], query ? '(query)' : '', error.message)
      }
    }
  }
}
console.log(total - failed + '/' + total + ' checks passed')
if (failed) process.exitCode = 1
