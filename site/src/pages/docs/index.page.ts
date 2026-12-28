import { load as guide } from '../../shared/guide'
import type { MarkdownRenderer } from 'kiem/types'
import { reference, meta } from '../../shared/reference'
import { searchIndex } from '../../shared/search'

export function load({ markdown }: { markdown: MarkdownRenderer }) {
  const { groups, topics } = reference(markdown)
  return {
    meta: meta('Documentation', 'Learn Kiem layouts, components, routing, local state and deployment. Find working examples and CLI commands.', '/docs/'),
    groups, sections: searchIndex(guide({ markdown }).tutorial, topics),
  }
}
