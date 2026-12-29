// Build a standalone tour from Kiem's generated HTML. Use real links and
// CSS targets so every section stays navigable even without scripting.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

export async function renderPreview(dist) {
  const read = (file, encoding = 'utf8') =>
    readFileSync(new URL('client/' + file.replace(/^\//, ''), dist), encoding)
  const origin = 'https://kiem.invalid'
  const { routes } = JSON.parse(readFileSync(new URL('kiem-manifest.json', dist), 'utf8'))
  const pages = new Map()
  const styles = new Set()
  const scripts = new Set()
  const rules = []
  const included = routes.filter(r => r.mode === 'static' && !r.errorStatus)
  for (const { path } of included) {
    const url = path === '/' ? '/' : path + '/'
    const id = path === '/' ? 'main' : path.slice(1).replaceAll('/', '-')
    const page = new JSDOM(read(url + 'index.html'), { url: origin + url }).window.document
    // Namespace article anchors. For the starter, preserve existing deep links.
    const prefix = path.startsWith('/docs/') ? id + '-' : ''
    pages.set(path, { id, page, prefix })
    for (const link of page.querySelectorAll('link[rel="stylesheet"]')) styles.add(link.getAttribute('href'))
    for (const tag of page.querySelectorAll('script[src]')) scripts.add(tag.getAttribute('src'))
  }
  const document = pages.get('/').page
  const main = document.querySelector('main')
  const panels = []
  const original = ['.skip', '.masthead nav', '.footer'].map((selector) => document.querySelector(selector))
  for (const [path, { page, id, prefix }] of pages) {
    for (const link of page.querySelectorAll('a[href]')) {
      if (link.origin !== origin) continue
      const dest = pages.get(link.pathname.replace(/\/$/, '') || '/')
      if (!dest) throw new Error('Missing local preview route: ' + link.href)
      const hash = link.hash.slice(1)
      if (link.hasAttribute('data-terms')) link.dataset.slug = link.pathname.split('/').at(-2)
      link.href = '#' + (hash && hash !== 'main' ? dest.prefix + hash : dest.id)
    }
    const source = page.querySelector('main')
    if (prefix) {
      for (const el of source.querySelectorAll('[id]')) el.id = prefix + el.id
    }
    const panel = document.createElement('div')
    panel.className = source.className
    panel.id = id
    panel.dataset.page = id
    panel.tabIndex = -1
    panel.append(...source.childNodes)
    panels.push(panel)
    for (const [i, selector] of ['.skip', '.masthead nav', '.footer'].entries()) {
      // Clone before inserting so a later copy of the home navigation is unambiguous.
      const copy = (page === document ? original[i] : page.querySelector(selector)).cloneNode(true)
      copy.dataset.page = id
      original[i].before(copy)
    }
    if (path !== '/') {
      const match = `:has(#${id}:target, #${id} :target)`
      rules.push(`body${match} [data-page="main"], body:not(${match}) [data-page="${id}"] { display: none }`)
    }
  }
  for (const element of original) element.remove()
  main.append(...panels)
  main.removeAttribute('id')
  main.removeAttribute('class')
  // Keep the generated cascade layer intact. The offline DOM serializer
  // cannot parse @layer, which would discard all the tour's navigation CSS.
  const generated = [...styles].filter(src => src.startsWith('/_kiem/motion-'))
  for (const src of generated) styles.delete(src)
  const style = document.createElement('style')
  style.textContent = [...styles].map((src) => read(src)).join('\n') +
    '\nmain > [data-page] { scroll-margin-top: 12rem }\n' + rules.join('\n')
  for (const link of document.querySelectorAll('link[rel="stylesheet"],script[src]')) link.remove()
  document.head.append(style)
  for (const src of generated) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'data:text/css;base64,' + read(src, 'base64')
    document.head.append(link)
  }
  for (const image of document.querySelectorAll('img,link[rel="icon"]')) {
    const prop = image.tagName === 'IMG' ? 'src' : 'href'
    image[prop] = 'data:image/svg+xml;base64,' + read(image.getAttribute(prop), 'base64')
  }
  // Every runtime mounts the whole document. When combining different page
  // runtimes, inline one client for all panels and keep author scripts in order.
  const clients = [...scripts].filter(src => /^\/_kiem\/client-[a-f0-9]+\.js$/.test(src))
  let combined
  if (clients.length > 1) {
    const { bundleClient } = await import('../lib/build.js')
    const features = new Set(included.flatMap(r => r.clientFeatures ?? []))
    combined = await bundleClient(fileURLToPath(new URL('../', dist)), features.size ? features : undefined)
    for (const src of clients.slice(1)) scripts.delete(src)
  }
  for (const src of scripts) {
    const tag = document.createElement('script')
    tag.textContent = combined && src === clients[0] ? combined.bytes.toString() : read(src)
    document.body.append(tag)
  }
  return '<!DOCTYPE html>\n' + document.documentElement.outerHTML
}

if (import.meta.main) {
  const project = process.argv[2] === 'site' ? 'site' : 'starter'
  const dist = new URL('../' + project + '/dist/', import.meta.url)
  writeFileSync(new URL('preview.html', dist), await renderPreview(dist))
  console.log('Offline preview ready in ' + project + '/dist/preview.html')
}
