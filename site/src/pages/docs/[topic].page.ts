import { groups, meta, topics } from '../../shared/reference'

export function paths() {
  return topics.map(({ slug }) => ({ topic: slug }))
}

export function load({ params }: { params: { topic: string } }) {
  const index = topics.findIndex((topic) => topic.slug === params.topic)
  const topic = topics[index]
  if (!topic) throw new Error('Unknown documentation page ' + params.topic)
  return {
    meta: meta(topic.title, topic.description, topic.href),
    topic,
    groups: groups(topic.slug),
    previous: topics[index - 1] ?? { title: 'All documentation', href: '/docs/' },
    next: topics[index + 1] ?? { title: 'Working examples', href: '/examples/' },
  }
}
