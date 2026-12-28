import type { MarkdownRenderer } from 'kiem/types'
import { reference, meta } from '../../shared/reference'

export function load({ markdown }: { markdown: MarkdownRenderer }) {
  return {
    meta: meta('Documentation', 'Learn Kiem layouts, components, routing, local state and deployment. Find working examples and CLI commands.', '/docs/'),
    groups: reference(markdown).groups,
  }
}
