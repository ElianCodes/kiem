import type { MarkdownRenderer } from 'kiem/types'
import { article } from '../shared/article'
import guide from '../content/guide.md?raw'
import counter from '../components/Counter.kiem?raw'

export function load({ markdown }: { markdown: MarkdownRenderer }) {
  const { intro, sections } = article(markdown, 'guide.md', guide, {
    'src/components/Counter.kiem': counter.trim(),
  })
  const split = sections.findIndex(section => section.id === 'why')
  if (split < 0) throw new Error('guide.md needs the #why section to start the second part of the guide.')
  return { tutorial: { intro, steps: sections.slice(0, split), further: sections.slice(split) } }
}
