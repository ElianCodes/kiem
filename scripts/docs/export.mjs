import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { buildIndex, root, origin } from './index.mjs'
import { exportsFor } from './text.mjs'

const output = root + 'site/dist/client'
const cache = new Map()
function documentFor(url) {
  if (!cache.has(url.pathname)) {
    const path = output + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')
    cache.set(url.pathname, new JSDOM(readFileSync(path, 'utf8')).window.document)
  }
  return cache.get(url.pathname)
}
const index = buildIndex()
const files = exportsFor(index)
for (const page of index.pages) {
  const doc = documentFor(new URL(page.url))
  const ids = [...doc.querySelectorAll('article section[id]')].map(e => e.id)
  if (JSON.stringify(ids) !== JSON.stringify(page.sections.map(s => s.section)))
    throw Error('Section mismatch on ' + page.id)
}
for (const text of Object.values(files)) {
  marked.walkTokens(marked.lexer(text), token => {
    if (token.type !== 'link') return
    const url = new URL(token.href, origin)
    if (url.origin !== origin || Object.hasOwn(files, url.pathname.slice(1))) return
    const doc = documentFor(url)
    if (url.hash && !doc.getElementById(url.hash.slice(1))) throw Error('Broken link ' + url.href)
  })
}
mkdirSync(root + '.kiem/docs', { recursive: true })
writeFileSync(root + '.kiem/docs/main.json', JSON.stringify(index) + '\n')
for (const [file, text] of Object.entries(files)) writeFileSync(output + '/' + file, text)
console.log('Exported ' + index.pages.length + ' public pages at ' + index.revision)
