// Optional checkout example. Use Kiem's own publication rules for drafts,
// sidecars, title fallback, slug resolution and dates.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { blogProvider } from '../../lib/blog-provider.js'
import { planPublication } from '../../lib/publication.js'
import { readConfig, readSite } from '../../lib/scaffold.js'
import { writeCards } from './cards.mjs'

export async function prepareBlogCards(root, options = {}) {
  const { blog, trailingSlash } = readConfig(root)
  if (!blog) throw Error('Expected a project with the Kiem blog preset.')
  const site = readSite(root)
  const provider = await blogProvider(root, blog, site, trailingSlash)
  planPublication([provider], trailingSlash)
  const cards = []
  for (const { document, data: { post, meta } } of provider.entries) {
    if (!document || !meta.socialImage) continue
    if (meta.socialImage !== site + '/v1/generate/og/' + encodeURIComponent(post.slug) + '.png')
      throw Error('Expected blog.socialImage to use /v1/generate/og/{slug}.png for ' + document.source)
    cards.push({
      id: post.slug, title: post.title, date: post.date,
      label: blog.title ?? 'Blog', tags: document.metadata.tags ?? [],
    })
  }
  return writeCards(root, cards, { ...options, strictWithdrawal: true })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw Error('Usage: node examples/images/preset-cards.mjs <project>')
  console.log(await prepareBlogCards(resolve(process.argv[2])))
}
