export type Entry = {
  source: string
  title: string
  date: string
  publishedAt?: string
  description?: string
  author?: string
  draft?: boolean
  tags?: string[]
  content: string
}

const segment = /^[a-z0-9_-]+$/
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

// Project policy, not framework syntax. Validate imported data at runtime, too.
export function collect<T extends Entry>(entries: T[], aliases = new Map<string, string>()) {
  const sources = new Map<string, string>()
  const labels = new Map<string, { label: string, source: string }>()
  const posts = [...entries].sort((a, b) => compare(a.source, b.source)).map(entry => {
    const { source, title, date, draft = false, tags = [], content } = entry
    const slug = source.split('/').at(-1)!.replace(/\.md$/, '').toLowerCase()
    if (!segment.test(slug)) throw Error(source + ': invalid slug ' + slug)
    if (sources.has(slug)) throw Error(source + ': duplicate slug ' + slug + ' in ' + sources.get(slug))
    sources.set(slug, source)
    if (typeof title !== 'string' || !title.trim()) throw Error(source + ': expected a title')
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
      throw Error(source + ': expected a calendar date (YYYY-MM-DD)')
    if (typeof draft !== 'boolean') throw Error(source + ': draft must be a boolean')
    if (!Array.isArray(tags)) throw Error(source + ': expected an array of tags')
    const keys = new Set<string>()
    for (const tag of tags) {
      if (typeof tag !== 'string') throw Error(source + ': expected a string tag')
      const key = tag.trim().toLowerCase()
      const label = aliases.get(key) ?? key
      const path = label.replace(/\s+/g, '-')
      if (!segment.test(path)) throw Error(source + ': invalid tag ' + tag)
      const previous = labels.get(path)
      if (previous && previous.label !== label)
        throw Error(source + ': conflicting tag ' + path + ' in ' + previous.source)
      labels.set(path, { label, source })
      keys.add(path)
    }
    return { ...entry, title: title.trim(), draft, slug, href: '/blog/' + slug, keys: [...keys] }
  }).filter(post => !post.draft)
    .sort((a, b) => compare(b.date, a.date) || compare(a.slug, b.slug))

  const bySlug = new Map(posts.map(post => [post.slug, post]))
  // Keep the first published occurrence of each tag and the same order as the list.
  const groups = new Map<string, typeof posts>()
  for (const post of posts) {
    for (const key of post.keys) {
      const group = groups.get(key)
      if (group) group.push(post)
      else groups.set(key, [post])
    }
  }
  const tags = Array.from(groups, ([tag, posts]) => ({
    tag, label: labels.get(tag)!.label, href: '/blog/tags/' + tag, posts,
  }))
  return { posts, tags, bySlug }
}
