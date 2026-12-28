// The starter owns the examples and tutorial. Share only those files, never a
// developer's extra pages, assets or local configuration. Kiem builds the site.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'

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
  'src/pages/guide.page.ts',
]
for (const file of files) {
  const target = file === 'src/pages/guide.page.ts' ? 'src/shared/guide.ts' : file
  const from = new URL('../starter/' + file, import.meta.url)
  const to = new URL('../site/' + target, import.meta.url)
  mkdirSync(new URL('.', to), { recursive: true })
  try {
    if (readFileSync(to).equals(readFileSync(from))) continue
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  copyFileSync(from, to)
}
