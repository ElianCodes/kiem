// Bundle the actual production HTML and its two local stylesheets for offline review.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { buildSite } from '../../lib/build.js'
import { motionCSS } from '../../lib/motion.js'
import { highlight } from '../../lib/template.js'

const root = new URL('./', import.meta.url)
const [page] = await buildSite(fileURLToPath(root))
if (page.jsBytes || page.unmeasuredScripts || !page.motion?.source) throw new Error('Expected the CSS-only motion demo.')
const output = new URL('dist/Kiem-Motion.html', root)
let html = await readFile(new URL('dist/client/index.html', root), 'utf8')
for (const { source } of page.stylesheets) {
  const css = await readFile(new URL('dist/client' + source, root), 'utf8')
  const link = `<link rel="stylesheet" href="${source}">`
  if (!html.includes(link) || /<\/style/i.test(css)) throw new Error('Cannot inline ' + source)
  html = html.replace(link, () => `<style>\n${css}\n</style>`)
  if (source === page.motion.source) {
    const fade = motionCSS(page.motion.uses.filter(use => use.preset === 'scroll:fade-up'))
    const sample = `<details class="source">
      <summary>CSS for this line · ${Buffer.byteLength(fade)} B</summary>
      <pre tabindex="0" aria-label="CSS for a scroll fade"><code>${highlight(fade, 'css')}</code></pre>
    </details>`
    html = html.replace('</pre>', () => '</pre>\n          ' + sample)
    const sourceView = `<details class="source">
      <summary>See the generated CSS · ${page.motion.bytes.toLocaleString('en-US')} B</summary>
      <p>These are the rules for the four studies above. Repeated effects share a single rule.
      The page layout and botanical prints have their own stylesheet.</p>
      <pre tabindex="0" aria-label="Generated motion stylesheet"><code>${highlight(css, 'css')}</code></pre>
    </details>`
    html = html.replace('</main>', () => sourceView + '\n    </main>')
  }
}
await writeFile(output, html)
console.log(fileURLToPath(output))

if (process.argv.includes('--playground')) {
  const playground = await readFile(new URL('../../apps/playground/dist/playground.html', root), 'utf8')
  const marker = '<div id="playground">'
  if (!playground.includes(marker)) throw new Error('Missing playground root.')
  for (const [id, name] of [['motion', 'Motion'], ['stack', 'Stack']]) {
    const editor = new URL(`dist/Kiem-${name}-Playground.html`, root)
    await writeFile(editor, playground.replace(marker, `<div id="playground" data-initial-example="${id}">`))
    console.log(fileURLToPath(editor))
  }
}
