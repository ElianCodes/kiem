import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

function escape(text) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(text)) throw Error('Invalid XML character')
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function rss(posts, site, title = 'Garden notes', description = 'Notes from the garden') {
  const origin = new URL(site)
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password)
    throw Error('Expected a public HTTP(S) site')
  const rows = posts.filter(post => post.draft === undefined || post.draft === false).map(post => {
    const when = post.publishedAt ?? post.date + 'T00:00:00Z'
    if (typeof when !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(when) ||
        !Number.isFinite(Date.parse(when)) || new Date(when.slice(0, 10)).toISOString().slice(0, 10) !== when.slice(0, 10))
      throw Error(post.source + ': expected publishedAt with a timezone')
    const url = new URL(post.href, origin).href
    return { post, url, time: Date.parse(when) }
  })
  // Preserve the deterministic order from the collection for ties.
  rows.sort((a, b) => b.time - a.time)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0"><channel>',
    '<title>' + escape(title) + '</title>',
    '<link>' + escape(origin.href) + '</link>',
    '<description>' + escape(description) + '</description>',
    ...rows.map(({ post, url, time }) => [
      '<item>',
      '<title>' + escape(post.title) + '</title>',
      '<link>' + escape(url) + '</link>',
      '<guid isPermaLink="true">' + escape(url) + '</guid>',
      '<pubDate>' + new Date(time).toUTCString() + '</pubDate>',
      ...(post.description ? ['<description>' + escape(post.description) + '</description>'] : []),
      ...(post.tags ?? []).map(tag => '<category>' + escape(tag) + '</category>'),
      ...(post.author ? ['<author>' + escape(post.author) + '</author>'] : []),
      '</item>',
    ].join('\n')),
    '</channel></rss>',
    '',
  ].join('\n')
}

// Only replace a previous, unmodified output from this script.
const mark = body => '<!-- Garden feed ' + createHash('sha256').update(body).digest('hex') + ' -->\n'

export async function prepareFeed(root, { title, description } = {}) {
  const dir = join(root, 'public')
  const file = join(dir, 'blog.xml')
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Refusing public symlink')
  const { site } = JSON.parse(readFileSync(join(root, 'kiem.config.json'), 'utf8'))
  // Load exactly the same project module as the routes, including Vite's import.meta.glob.
  const vite = await createServer({ root, logLevel: 'silent', configFile: false, envDir: false, publicDir: false,
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true }, cacheDir: join(root, '.kiem/feed') })
  let body, published
  try {
    const { posts } = await vite.ssrLoadModule('/src/posts.ts')
    body = rss(posts, site, title, description)
    published = posts
  } finally { await vite.close() }

  const config = join(root, 'src/cards.json')
  if (lstatSync(config, { throwIfNoEntry: false })) {
    const settings = JSON.parse(readFileSync(config, 'utf8'))
    if (typeof settings.enabled !== 'boolean') throw Error('Expected enabled to be a boolean in cards.json')
    if (settings.enabled || lstatSync(join(root, '.kiem/cards.json'), { throwIfNoEntry: false })) {
      const { blogCards } = await import('../images/cards.mjs')
      await blogCards(root, published, settings)
    }
  }

  mkdirSync(dir, { recursive: true })
  const output = body + mark(body)
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    writeFileSync(file, output, { flag: 'wx' })
    return
  }
  if (!lstatSync(file).isFile()) throw Error('Expected a regular file at ' + file)
  const previous = readFileSync(file, 'utf8')
  if (previous === output) return
  const content = previous.slice(0, previous.lastIndexOf('<!-- Garden feed '))
  if (previous !== content + mark(content)) throw Error('Refusing to overwrite ' + file)
  const next = file + '.' + process.pid + '.tmp'
  writeFileSync(next, output, { flag: 'wx' })
  renameSync(next, file)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await prepareFeed(fileURLToPath(new URL('.', import.meta.url)))
