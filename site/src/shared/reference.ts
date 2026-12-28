import type { MarkdownRenderer } from 'kiem/types'
import { article } from './article'
import { signup } from './signup'

export function meta(title: string, description: string, path: string) {
  return {
    title, description, canonical: 'https://kiem.build' + path,
    home: null, guide: null, docs: path.startsWith('/docs/') ? 'page' : null,
    examples: path === '/examples/' ? 'page' : null,
  }
}

const files = import.meta.glob<string>('../content/docs/*.md', { query: '?raw', import: 'default', eager: true })
const navigation = {
  'First steps': ['getting-started'],
  'Write pages': ['templates', 'layouts', 'state', 'routing', 'rendering', 'error-pages', 'forms', 'styling'],
  Tools: ['cli', 'diagnostics', 'runtimes'],
  Ship: ['deployment', 'troubleshooting'],
}
export const slugs = Object.values(navigation).flat()
const snippets = Object.fromEntries(Object.entries(signup).map(([file, source]) => ['src/' + file, source]))

function readTopics(markdown: MarkdownRenderer) {
  const remaining = new Set(Object.keys(files))
  const topics = Object.entries(navigation).flatMap(([group, entries]) => entries.map(slug => {
    const file = '../content/docs/' + slug + '.md'
    if (!remaining.delete(file)) throw new Error('Missing or duplicate navigation entry for ' + file)
    const source = files[file]
    const content = article(markdown, file, source, snippets)
    const examples = Object.entries(snippets).filter(([name]) => source.includes('@' + name)).map(([, text]) => text)
    const terms = [...new Set([source, ...examples].join(' ').toLowerCase().split(/\s+/))].join(' ')
    return { ...content, group, slug, href: '/docs/' + slug + '/', terms }
  }))
  if (remaining.size) throw new Error('Add these articles to the documentation navigation: ' + [...remaining].join(', '))
  return topics
}

let cache: ReturnType<typeof readTopics> | undefined

export function reference(markdown: MarkdownRenderer, active = '') {
  const topics = cache ??= readTopics(markdown)
  const groups = Object.keys(navigation).map(title => ({
    title,
    topics: topics.filter(item => item.group === title).map(item => ({
      ...item, current: active === item.slug ? 'page' : null,
    })),
  }))
  return { topics, groups }
}
