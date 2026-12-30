// Take one snapshot per channel. Model calls are separate and never run in CI.
// Usage: node capture.mjs <built checkout with MCP indexes> <empty output path>
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

const root = resolve(process.argv[2])
const out = resolve(process.argv[3])
const load = name => import(pathToFileURL(join(root, name)))
const read = file => readFileSync(join(root, file), 'utf8')
const indexes = JSON.parse(read('apps/mcp/src/indexes.json'))
const { catalog } = await load('apps/mcp/src/catalog.js')
const { exportsFor } = await load('scripts/docs/text.mjs')
const lookup = catalog(indexes)
const queries = ['data-show', 'UNKNOWN_PROPERTY', 'draft', 'JSON-LD', 'send JSON request body',
  'keyboard menu', 'responsive images', 'blog slug', 'zero JS']
const current = indexes.find(i => i.version === 'main')
assert.equal(current.revision, read('site/dist/client/llms-full.txt').split('\n')[2].split(' ').at(-1))
const { window } = new JSDOM(read('site/dist/client/docs/index.html'), {
  runScripts: 'outside-only', url: 'https://kiem.build/docs/',
})
window.eval(read('site/dist/client/docs-search.js'))
const field = window.document.querySelector('#find-doc')
function site(query, match) {
  field.value = query
  field.dispatchEvent(new window.Event('input'))
  const hit = window.document.querySelector('#doc-results a')
  assert.equal(hit?.href, match?.url, query)
  if (!hit) return
  const body = read('site/dist/client' + hit.pathname + 'index.html')
  const article = JSDOM.fragment(body).getElementById(hit.hash.slice(1))
  assert.ok(article)
  return [article.textContent.trim(), Buffer.byteLength(body)]
}

mkdirSync(out)
const stats = []
for (const version of ['main', '0.0.1-alpha.4']) {
  const snapshot = indexes.find(i => i.version === version)
  const { revision } = snapshot
  const full = exportsFor(snapshot)['llms-full.txt']
  if (version === 'main') assert.equal(full, read('site/dist/client/llms-full.txt'))
  const name = version === 'main' ? 'current' : 'early'
  for (const mode of version === 'main' ? ['site','text','mcp'] : ['text','mcp']) {
    const seen = new Set()
    const responses = []
    let calls = mode === 'mcp' ? 0 : 1
    let bytes = mode === 'text' ? Buffer.byteLength(full) :
      mode === 'site' ? Buffer.byteLength(read('site/dist/client/docs/index.html')) : 0
    const begin = performance.now()
    for (const query of queries) {
      // Hold section selection constant between the complete export and MCP.
      // Charge the text reader once for the full file.
      const search = lookup('search_docs', { query, version, revision, limit: 1 })
      const hit = search.results[0]
      if (mode === 'mcp') { calls++; bytes += Buffer.byteLength(JSON.stringify(search)) }
      if (!hit) { responses.push([query, 'No matching section']); continue }
      if (seen.has(hit.id)) continue
      seen.add(hit.id)
      let content
      if (mode === 'site') {
        const [text, size] = site(query, hit)
        bytes += size
        calls++
        content = text
      } else if (mode === 'text') {
        const section = snapshot.pages.flatMap(p => p.sections).find(s => s.id === hit.id)
        const offset = full.indexOf(section.markdown)
        assert.ok(offset >= 0)
        content = full.slice(offset, offset + section.markdown.length)
      } else {
        const answer = lookup('get_docs', { version, revision, topic: hit.id })
        assert.equal(answer.revision, revision)
        calls++
        bytes += Buffer.byteLength(JSON.stringify(answer))
        content = JSON.stringify({ markdown: answer.markdown, related: answer.related,
          notes: answer.notes, scope: answer.scope, kind: answer.kind })
      }
      responses.push([query, hit.id, content])
    }
    const packet = [version + ' ' + revision, ...responses.map(r => r.join('\n'))].join('\n\n')
    assert.ok(Buffer.byteLength(packet) <= 20000)
    const file = name + '-' + mode
    writeFileSync(join(out,file + '.txt'),packet)
    stats.push({ file, revision, calls, bytes, shown: Buffer.byteLength(packet), sections: seen.size,
      elapsedMs: Math.round(performance.now()-begin) })
  }
}
window.close()
console.log(JSON.stringify(stats, null, 2))
