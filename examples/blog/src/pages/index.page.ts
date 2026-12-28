import { posts, tags, card } from '../posts'

export function load() {
  return { image: card(), posts, tags, empty: posts.length === 0 }
}
