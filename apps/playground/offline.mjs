import { readFileSync, writeFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const read = path => readFileSync('dist/client' + path, 'utf8')
const dom = new JSDOM(read('/index.html'))
const doc = dom.window.document
for (const node of doc.querySelectorAll('link[rel=stylesheet]')) {
  const style = doc.createElement('style')
  style.textContent = read(node.getAttribute('href'))
  node.replaceWith(style)
}
for (const node of doc.querySelectorAll('img,link[rel=icon]')) {
  const key = node.tagName === 'IMG' ? 'src' : 'href'
  node.setAttribute(key, 'data:image/svg+xml;base64,' + Buffer.from(read(node.getAttribute(key))).toString('base64'))
}
const script = doc.querySelector('script[src="/play.js"]')
script.textContent = read('/play.js').replace(/<\/script/gi, '<\\/script')
script.removeAttribute('src')
script.removeAttribute('defer')
doc.body.append(script)
writeFileSync('dist/playground.html', dom.serialize())
dom.window.close()
