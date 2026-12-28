import { tags } from '../../../posts'

export function paths() {
  return tags.map(({ tag }) => ({ tag }))
}

export function load({ params }: { params: Record<string, string> }) {
  const archive = tags.find(row => row.tag === params.tag)
  if (!archive) throw Error('Missing tag ' + params.tag)
  return { label: archive.label, posts: archive.posts }
}
