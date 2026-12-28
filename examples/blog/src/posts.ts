import settings from './cards.json'
import config from '../kiem.config.json'
import { collect, type Entry } from './collection'

const files = import.meta.glob<string>('./content/*.md', { query: '?raw', import: 'default', eager: true })
const metadata = import.meta.glob<Omit<Entry, 'content' | 'source'>>('./content/*.json', {
  import: 'default', eager: true,
})

export const { posts, tags, bySlug } = collect(Object.entries(files).map(([source, content]) => {
  const file = source.replace(/\.md$/, '.json')
  if (!metadata[file]) throw Error(source + ': missing ' + file)
  return { ...metadata[file], source, content }
}), new Map([['kitchengarden', 'kitchen garden']]))

export function card(slug = 'default') {
  return settings.enabled ? new URL('/v1/generate/og/' + slug + '.png', config.site).href : ''
}
