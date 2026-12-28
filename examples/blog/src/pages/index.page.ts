import { posts, tags } from '../posts'

export function load() {
  return { posts, tags, empty: posts.length === 0 }
}
