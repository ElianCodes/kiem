// Local migration adapter only. No site or Worker entry point imports this file.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { docsProvider } from '../../lib/docs-provider.js'
import { loadMarkdown } from '../../lib/markdown.js'
import { navigation } from '../../site/src/shared/navigation.ts'
import { origin, root, serializeIndex } from './index.mjs'
import { playgroundGuide } from './guide-playground.mjs'
import { formSources } from './snippets.mjs'
import { exportsFor } from './text.mjs'

const { markdown } = await loadMarkdown()
const guidePath = 'starter/src/content/guide.md'
const counter = 'src/components/Counter.kiem'
const template = 'docs/[topic].kiem'
const directory = 'docs/index.kiem'
const tutorial = 'guide.kiem'

// Stage the existing public templates without their old loaders. The guide is
// a separate source set with its own URL. No writes go back to the checkout.
export function stage(project, { read, version, revision, vocabulary }) {
  const write = (file, value) => {
    const path = join(project, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, value)
  }
  write('kiem.config.json', JSON.stringify({ site: origin, markdown: true }))
  for (const file of ['src/layouts', 'src/components', 'public'])
    cpSync(join(root, 'site', file), join(project, file), { recursive: true })
  for (const name of [template, directory, tutorial])
    write('src/pages/' + name, readFileSync(join(root, 'site/src/pages', name)))
  const order = vocabulary?.navigation ?? navigation
  for (const slug of Object.values(order).flat()) {
    const file = 'src/content/docs/' + slug + '.md'
    write(file, read('site/' + file))
  }
  write('src/tutorial/guide.md', version === 'main' ? playgroundGuide(read) : read(guidePath))
  write('src/content/next.md', read('site/src/content/next.md'))
  const files = { [counter]: 'starter/' + counter, ...formSources(read('site/src/content/docs/forms.md')) }
  for (const file of Object.values(files)) write(file, read(file))
  return { project, files, order, version, revision, vocabulary, write }
}

// Retain the current site's section wrapper, Markdown captions and search
// vocabulary. Only the provider chooses the boundaries and the public URLs.
function article(entry, snippets) {
  const { document, data: { page } } = entry
  const intro = document.raw.slice(0, page.sections[0].start)
  // Schema 1 preserves emphasis in its title and links in its description.
  const [title, description] = markdown.blocks(intro).filter(block => block.type !== 'space')
  const sections = page.sections.map(({ id, title, anchor, start, end }) => ({
    id, title, anchor, body: document.raw.slice(start, end),
  }))
  const raw = { title: title.text, description: description.text, intro, sections }
  const rendered = {
    ...raw, intro: markdown(intro, snippets),
    sections: sections.map(part => ({ ...part, body: markdown(part.body, snippets) })),
  }
  return { topic: page.id, path: page.id === 'guide' ? guidePath : 'site/' + document.source,
    group: page.group, href: page.href, raw, rendered, snippets }
}

export async function publication({ project, files, order, version, revision, vocabulary }) {
  const read = file => readFileSync(join(project, file), 'utf8')
  // An absent example should point to its requesting Markdown fence.
  const available = Object.entries(files).filter(([, file]) => existsSync(join(project, file)))
  const snippets = Object.fromEntries(available)
  const values = Object.fromEntries(available.map(([name, path]) => [name, read(path).trimEnd()]))
  const docs = await docsProvider(project, { navigation: order, snippets }, origin)
  const guide = await docsProvider(project, { title: 'Guide', base: '/', source: 'src/tutorial', snippets }, origin)
  const [index, ...topics] = docs.entries
  const [, lesson] = guide.entries
  const entries = [index, lesson, ...topics]
  for (const entry of entries) entry.edition.version = version
  const articles = [lesson, ...topics].map(entry => article(entry, values))
  const result = serializeIndex(articles, { version, revision, vocabulary })

  const groups = nav => nav.map(group => ({ title: group.title, topics: group.pages.map(p => ({
    ...p, description: p.summary,
  })) }))
  const meta = data => ({ ...data, docs: 'page', examples: null, guide: null, motion: null, home: null })
  index.data = {
    meta: meta({ ...index.data.meta, description: 'Learn Kiem layouts, components, routing, local state and deployment. Find working examples and CLI commands.' }),
    groups: groups(index.data.navigation), sections: result.search,
  }
  for (const [i, entry] of topics.entries()) {
    const { data } = entry
    const { rendered, group } = articles[i + 1]
    entry.data = {
      meta: meta({ ...data.meta, description: rendered.description }), topic: { ...rendered, group },
      groups: groups(data.navigation),
      previous: data.previous ?? { title: 'All documentation', href: '/docs/' },
      next: data.next ?? { title: 'Working examples', href: '/examples/' },
    }
  }
  const { intro, sections } = articles[0].rendered
  const split = sections.findIndex(section => section.id === 'why')
  if (split < 0) throw Error('Missing guide#why')
  lesson.template = tutorial
  lesson.params = {}
  lesson.data = {
    tutorial: { intro, steps: sections.slice(0, split), further: sections.slice(split) },
    motion: null, home: null, guide: 'page', docs: null, examplesPage: null, next: markdown(read('src/content/next.md')),
  }
  const outputs = { ...exportsFor(result.index), 'docs/search.json': JSON.stringify(result.search) + '\n' }
  const sources = [...new Set(entries.flatMap(entry => entry.sources))]
  const artifacts = Object.entries(outputs).map(([file, content]) => ({
    path: '/' + file, owner: 'docs', edition: index.edition, sources, content,
    mediaType: file.endsWith('.json') ? 'application/json' : 'text/plain',
  }))
  return { ...result, provider: { entries, artifacts, templates: [directory, template, tutorial] } }
}
