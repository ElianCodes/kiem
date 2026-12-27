// Make a single offline file from the actual starter build, including the bundled counter.
import { readFileSync, writeFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const dist = new URL('../starter/dist/', import.meta.url)
const read = (file, encoding = 'utf8') =>
  readFileSync(new URL('client/' + file.replace(/^\//, ''), dist), encoding)
const home = new JSDOM(read('index.html'))
const { document } = home.window
const guide = new JSDOM(read('guide/index.html')).window.document.querySelector('main')
guide.id = 'guide'
guide.querySelector('p').textContent =
  'Kiem renders this command list at build time. The standalone /guide page ships zero JavaScript.'
const main = document.querySelector('main')
const asPanel = (page) => {
  const panel = document.createElement('div')
  panel.className = page.className
  panel.id = page.id
  panel.append(...page.childNodes)
  return panel
}
const front = asPanel(main)
main.removeAttribute('id')
main.removeAttribute('class')
main.append(asPanel(guide), front)
for (const link of document.querySelectorAll('a[href]')) {
  link.href = link.getAttribute('href') === '/guide/' ? '#guide' : '#main'
  link.removeAttribute('aria-current')
}
const style = document.createElement('style')
style.textContent =
  read('style.css') +
  `
#guide:not(:target), #guide:target + #main { display: none }
body:has(#guide:target) nav a[href="#guide"], body:not(:has(#guide:target)) nav a[href="#main"] { font-weight: 700 }
main > div { scroll-margin-top: 6rem }
`
document.querySelector('link[rel="stylesheet"]').replaceWith(style)
for (const image of document.querySelectorAll('img,link[rel="icon"]')) {
  const prop = image.tagName === 'IMG' ? 'src' : 'href'
  image[prop] = 'data:image/svg+xml;base64,' + read(image.getAttribute(prop), 'base64')
}
const runtime = document.querySelector('script[src]')
runtime.textContent = read(runtime.getAttribute('src'))
runtime.removeAttribute('src')
runtime.removeAttribute('type')
writeFileSync(new URL('preview.html', dist), home.serialize())
console.log('Offline preview ready in starter/dist/preview.html')
