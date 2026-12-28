import { posts, bySlug, card } from '../../posts'
import type { LoadContext } from 'kiem/types'

export function paths() {
  return posts.map(({ slug }) => ({ slug }))
}

export function load({ params, markdown }: LoadContext) {
  const post = bySlug.get(params.slug)
  if (!post) throw Error('Missing published post ' + params.slug)
  if (!markdown) throw Error('Enable Markdown in kiem.config.json')
  return { image: card(post.slug), post, body: markdown(post.content) }
}
