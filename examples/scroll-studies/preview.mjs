// Bundle the same HTML, images and CSS shipped by the static overview.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { JSDOM } from 'jsdom'
import { buildSite } from '../../lib/build.js'

const root = new URL('./', import.meta.url)
const client = new URL('dist/client/', root)
const asset = path => readFile(new URL(path.slice(1), client), 'utf8')
const routes = await buildSite(fileURLToPath(root))
const overview = routes.find(r => r.path === '/')
const html = await asset('/index.html')
const { window } = new JSDOM(html)
const doc = window.document
const chapters = doc.querySelectorAll('section.study')
assert.equal(chapters.length, routes.length - 1)
assert.ok(routes.every(r => r.mode === 'static' && !r.jsBytes && !r.unmeasuredScripts))
assert.equal(doc.querySelectorAll('.references a').length, 15)
let customLines = 0
for (const chapter of chapters) {
  const page = routes.find(r => r.path === '/' + chapter.id)
  const { motion } = page
  const css = chapter.querySelector('[aria-label="Generated Motion CSS"] code')?.textContent ?? ''
  assert.equal(css, motion.source ? await asset(motion.source) : '', chapter.id)
  const authored = await asset(page.path + '.css')
  assert.equal(chapter.querySelector('[aria-label="Authored CSS"] code').textContent, authored)
  // The study stylesheets put custom animation blocks last. Count the guards too.
  const start = authored.indexOf('@media screen and (prefers-reduced-motion: no-preference)')
  const lines = start < 0 ? 0 : authored.slice(start).trimEnd().split('\n').length
  customLines += lines
  const total = page.stylesheets.reduce((n, sheet) => n + sheet.bytes, 0)
  console.log(page.path, motion.bytes + ' B Motion CSS', '·', total + ' B total CSS', '·', lines + ' custom motion lines')
}
for (const a of doc.querySelectorAll('a[href^="#"]')) assert.ok(doc.getElementById(a.hash.slice(1)), a.hash)
window.close()

let output = html
let totalCSS = 0, gzipCSS = 0
for (const { source } of overview.stylesheets) {
  const css = await asset(source)
  totalCSS += Buffer.byteLength(css)
  gzipCSS += gzipSync(css).length
  const link = `<link rel="stylesheet" href="${source}">`
  assert.ok(output.includes(link) && !/<\/style/i.test(css))
  output = output.replace(link, () => '<style>\n' + css + '</style>')
}
console.log('Overview ·', customLines + ' custom motion lines ·', overview.motion.bytes + ' B Motion CSS ·',
  totalCSS + ' B total CSS ·', gzipCSS + ' B gzipped per file · 0 B JS')
const images = new Set([...html.matchAll(/<img\b[^>]*\ssrc="(\/prints\/[a-z]+\.svg)"/g)].map(m => m[1]))
assert.equal(images.size, 6)
for (const src of images) {
  const url = 'data:image/svg+xml;base64,' + Buffer.from(await asset(src)).toString('base64')
  output = output.replaceAll('src="' + src + '"', () => 'src="' + url + '"')
}
assert.doesNotMatch(output, /<script\b|<link rel="stylesheet"|<img\b[^>]*\ssrc="(?!data:)/i)
const path = new URL('dist/Kiem-Scroll-Studies.html', root)
await writeFile(path, output)
console.log(fileURLToPath(path))
