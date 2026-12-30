// Curated, repository-owned controls. No model response is a test dependency.
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL('../../../' + file, import.meta.url), 'utf8')
function snippet(article, caption) {
  const block = read('site/src/content/docs/' + article + '.md').split('```kiem ' + caption + '\n')[1]
  if (!block) throw Error('Missing fixture ' + caption)
  return block.split('\n```')[0]
}

export const broken = snippet('diagnostics', 'src/pages/blog.kiem')
export const loader = "export function load() { return { posts: [{ title: 'Sow basil' }] } }\n"
export const native = snippet('state', 'src/pages/links.kiem')
const menu = snippet('state', 'src/pages/menu.kiem')
const contact = read('examples/contact/src/pages/contact.kiem')
  .split('<Shell title="Contact">')[1].split('<template slot="scripts">')[0]
const contactCode = read('examples/contact/public/contact.js')

export const reference = {
  version: readVersion(),
  unsupported: 'unsupported_version',
  diagnosis: { code: 'UNKNOWN_PROPERTY', line: 2, column: 10, endColumn: 21 },
  draftPath: 'drafts/note.md',
  pages: {
    counter: `<div data-state='{"count":0}'>
  <output data-value="count">0</output>
  <button type="button" data-on-click="count--">Subtract</button>
  <button type="button" data-on-click="count++">Add</button>
  <button type="button" data-on-click="count = 0">Reset</button>
  <p data-show="count < 0">Below zero</p>
</div>`,
    blog: broken.replace('posts.title', 'post.title'),
    archive: '<h1>Archive</h1><a href="/blog/">Blog</a>',
    meta: `<!doctype html><html lang="en"><head><title>Garden</title>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"Garden"}</script>
</head><body><h1>Garden</h1></body></html>`,
    menu,
    contact: contact + '<script type="module">\n' + contactCode + '</script>',
    image: snippet('styling', 'A photo up to 800 CSS pixels wide').replace('<img ', '<img fetchpriority="high" '),
  },
}

export function readVersion() {
  return JSON.parse(read('package.json')).version
}
