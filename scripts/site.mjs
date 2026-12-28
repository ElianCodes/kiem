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
  'src/content/guide.md',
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
const signup = {}
for (const file of ['pages/signup.kiem', 'shared/signup.ts', 'pages/signup.page.ts', 'pages/thanks.kiem', 'pages/api/signup.ts']) {
  const from = new URL('../examples/forms/src/' + file, import.meta.url)
  signup[file] = readFileSync(from, 'utf8').trimEnd()
}
sync('src/shared/signup.ts', 'export const signup = ' + JSON.stringify(signup, null, 2) + '\n')
