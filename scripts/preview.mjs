// Merge the built pages into one offline file, including the bundled counter.
import { readFileSync, writeFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

export function renderPreview(dist) {
  const read = (file, encoding = 'utf8') =>
    readFileSync(new URL('client/' + file.replace(/^\//, ''), dist), encoding)
  const origin = 'https://kiem.invalid'
  const home = new JSDOM(read('index.html'), { url: origin + '/' })
  const { document } = home.window
  const guide = new JSDOM(read('guide/index.html'), { url: origin + '/guide/' }).window.document

  // Resolve each fragment in its original page before moving the nodes.
  for (const page of [document, guide]) {
    for (const link of page.querySelectorAll('a[href]')) {
      if (link.origin !== origin || !['/', '/guide/', '/guide'].includes(link.pathname)) continue
      const top = link.pathname === '/' ? '#main' : '#guide'
      link.href = !link.hash || link.hash === '#main' ? top : link.hash
    }
  }

  // Keep the original aria-current, skip link and footer for the visible page.
  for (const selector of ['.skip', '.masthead nav', '.footer']) {
    const first = document.querySelector(selector)
    const second = guide.querySelector(selector)
    first.dataset.page = 'home'
    second.dataset.page = 'guide'
    first.after(second)
  }
  const main = document.querySelector('main')
  const panel = (page, id) => {
    const section = document.createElement('div')
    section.className = page.className
    section.id = id
    section.dataset.page = id === 'main' ? 'home' : 'guide'
    section.tabIndex = -1
    section.append(...page.childNodes)
    return section
  }
  const front = panel(main, 'main')
  main.append(front, panel(guide.querySelector('main'), 'guide'))
  main.removeAttribute('id')
  main.removeAttribute('class')

  const style = document.createElement('style')
  style.textContent =
    read('style.css') +
    `
body:has(#guide:target, #guide :target) [data-page="home"],
body:not(:has(#guide:target, #guide :target)) [data-page="guide"] { display: none }
#main, #guide { scroll-margin-top: 12rem }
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
  return home.serialize()
}

if (import.meta.main) {
  const project = process.argv[2] === 'site' ? 'site' : 'starter'
  const dist = new URL('../' + project + '/dist/', import.meta.url)
  writeFileSync(new URL('preview.html', dist), renderPreview(dist))
  console.log('Offline preview ready in ' + project + '/dist/preview.html')
}
