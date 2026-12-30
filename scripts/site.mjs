import { playgroundGuide } from './docs/guide-playground.mjs'
import { galleryLinks } from './docs/gallery.mjs'
import { motionCatalog } from './docs/motion.mjs'
import { formSnippets } from './docs/snippets.mjs'
// The starter owns the tutorial. Share only the listed files, never a
// developer's extra pages, assets or local configuration. Kiem builds the site.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

function sync(target, content) {
  const to = new URL('../site/' + target, import.meta.url)
  mkdirSync(new URL('.', to), { recursive: true })
  try {
    if (readFileSync(to, 'utf8') === content) return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  writeFileSync(to, content)
}

const files = [
  'public/kiem.svg',
  'public/mark.svg',
  'public/sprout.svg',
  'public/style.css',
  'src/components/Counter.kiem',
  'src/components/CounterDemo.kiem',
  'src/components/Example.kiem',
  'src/components/Guide.kiem',
  'src/components/SiteFooter.kiem',
  'src/shared/article.ts',
  'src/pages/guide.page.ts',
]
for (const file of files) {
  const target = file === 'src/pages/guide.page.ts' ? 'src/shared/guide.ts' : file
  const from = new URL('../starter/' + file, import.meta.url)
  sync(target, readFileSync(from, 'utf8'))
}

// Keep the docs identical to the form code exercised on Node and Workers.
// Copy it as text so the docs build never imports a server handler.
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
sync('src/content/guide.md', playgroundGuide(read))
const signup = formSnippets(read, read('site/src/content/docs/forms.md'))
sync('src/shared/signup.ts', 'export const signup = ' + JSON.stringify(signup, null, 2) + '\n')

// The prints already ship with the scroll studies. Keep the public site's
// dependency explicit instead of publishing the examples directory.
for (const name of ['dawn', 'marsh', 'dusk']) {
  const path = 'prints/' + name + '.svg'
  sync('public/motion/' + name + '.svg', readFileSync(new URL('../examples/scroll-studies/public/' + path, import.meta.url), 'utf8'))
}
sync('src/shared/motion.json', JSON.stringify(motionCatalog()) + '\n')
sync('src/shared/play-gallery.json', JSON.stringify(galleryLinks()) + '\n')
