import type { MarkdownRenderer } from 'kiem/types'
import { reference, meta, slugs } from '../../shared/reference'

export function paths() {
  return slugs.map(slug => ({ topic: slug }))
}

export function load({ params, markdown }: { params: { topic: string }; markdown: MarkdownRenderer }) {
  const { groups, topics } = reference(markdown, params.topic)
  const index = topics.findIndex((topic) => topic.slug === params.topic)
  const topic = topics[index]
  if (!topic) throw new Error('Unknown documentation page ' + params.topic)
  return {
    meta: meta(topic.title, topic.description, topic.href),
    topic,
    groups,
    previous: topics[index - 1] ?? { title: 'All documentation', href: '/docs/' },
    next: topics[index + 1] ?? { title: 'Working examples', href: '/examples/' },
  }
}
