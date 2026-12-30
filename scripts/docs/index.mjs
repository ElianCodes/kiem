import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { marked } from 'marked'
import { loadMarkdown } from '../../lib/markdown.js'
import { article } from '../../starter/src/shared/article.ts'
import { navigation } from '../../site/src/shared/navigation.ts'
import { searchIndex } from '../../site/src/shared/search.ts'
import { formSnippets } from './snippets.mjs'
import { playgroundGuide } from './guide-playground.mjs'

const { markdown } = await loadMarkdown()
export const root = fileURLToPath(new URL('../../', import.meta.url))
export const origin = 'https://kiem.build'
export const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
const dependencies = {
  'diagnostics#scope': ['diagnostics#loader', 'diagnostics#edit'],
  'forms#action': ['forms#create', 'forms#validate', 'forms#form', 'forms#thanks'],
  'forms#api': ['forms#validate'],
  'routing#rss': ['routing#collection'],
  'routing#render': ['routing#generate'],
  'state#visibility': ['state#scope'],
}
const labels = { npm: 'npm', pnpm: 'pnpm', yarn: 'Yarn', bun: 'Bun', deno: 'Deno' }

// Only rewrite interface elements outside code examples. Preserve the actual
// instructions (including experimental runtime caveats) from the tutorial.
function prose(raw, url) {
  return raw.replace(/^<div class="setup-(\w+)">$/gm, (_, id) => '### ' + (labels[id] ?? id))
    .replace(/^<summary>(.+)<\/summary>$/gm, '### $1')
    .replace(/^<\/?(?:fieldset|legend|input|label|aside|details|div)\b[^\n]*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\]\(((?:#|\/)[^\s)]*)\)/g, (_, href) => '](' + new URL(href, url).href + ')')
}

export function expand(source, snippets, url) {
  const examples = []
  const text = marked.lexer(source).map(block => {
    if (block.type !== 'code') return prose(block.raw, url)
    const [, language, caption = ''] = (block.lang || 'text').match(/^(\S+)(?:\s+(.+))?$/)
    const reference = caption.startsWith('@')
    const name = reference ? caption.slice(1) : caption
    if (reference && (block.text || !Object.hasOwn(snippets, name))) throw Error('Missing or invalid snippet ' + name)
    const code = reference ? snippets[name] : block.text
    examples.push({ language, caption: name, ...(reference && { snippet: name }) })
    if (!reference) return block.raw
    const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map(m => m[0].length + 1)))
    return fence + language + ' ' + name + '\n' + code + '\n' + fence + '\n\n'
  }).join('').trim()
  return { markdown: text, examples }
}

export function checkIndex(index) {
  const ids = new Set()
  const sections = new Set()
  for (const page of index.pages) {
    for (const item of [page, ...page.sections]) {
      if (ids.has(item.id)) throw Error('Duplicate ID ' + item.id)
      ids.add(item.id)
      if (item !== page) sections.add(item.id)
    }
  }
  for (const section of index.pages.flatMap(p => p.sections))
    for (const id of section.related) if (!sections.has(id)) throw Error('Unknown related section ' + id)
  return index
}

export function buildIndex({ version = 'main', revision = git('rev-parse', 'HEAD').trim(), read, vocabulary } = {}) {
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Expected a full source revision')
  read ??= version === 'main'
    ? path => readFileSync(root + path, 'utf8')
    : path => git('show', revision + ':' + path)
  const counter = { 'src/components/Counter.kiem': read('starter/src/components/Counter.kiem').trim() }
  const articles = []
  for (const [group, names] of Object.entries({ Guide: ['guide'], ...(vocabulary?.navigation ?? navigation) })) {
    for (const topic of names) {
      const tutorial = topic === 'guide'
      const path = tutorial ? 'starter/src/content/guide.md' : 'site/src/content/docs/' + topic + '.md'
      const href = tutorial ? '/guide/' : '/docs/' + topic + '/'
      // The public article parser defines boundaries and preserves raw blocks.
      // Only main follows the current site's examples. Frozen releases read
      // their own guide without adding links, examples or fixture data.
      const source = tutorial && version === 'main' ? playgroundGuide(read) : read(path)
      const snippets = tutorial ? counter : topic === 'forms' ? formSnippets(read, source) : {}
      const raw = article(Object.assign(s => s, { blocks: markdown.blocks }), path, source)
      const rendered = article(markdown, path, source, snippets)
      articles.push({ topic, path, group, href, raw, rendered, snippets })
    }
  }
  return serializeIndex(articles, { version, revision, vocabulary }).index
}

// Both readers hand the same section boundaries to the site search and MCP
// serializers. The version and revision belong to this set of pages only.
export function serializeIndex(articles, { version, revision, vocabulary }) {
  const pages = []
  const topics = []
  let guide
  for (const { topic, path, group, href, raw, rendered, snippets } of articles) {
    const url = origin + href
    if (topic === 'guide') guide = { steps: rendered.sections, further: [] }
    else topics.push({ ...rendered, href, slug: topic })
    const sections = raw.sections.map(section => {
      const id = topic + section.anchor
      const part = expand(section.body, snippets, url)
      const failure = id === 'diagnostics#scope' || (version === 'main' && id === 'guide#fixes')
      const kind = failure ? 'intentional-failure' : part.examples.length ? 'example' : 'reference'
      const context = id === 'routing#collection' || id === 'routing#rss' || id === 'forms#start' || id === 'forms#mock' || id === 'getting-started#checkout' ? 'framework-checkout'
        : id === 'guide#start' ? 'setup' : /demo project/i.test(section.body) ? 'demo' : 'generated-project'
      return { id, section: section.id, title: section.title, url: url + section.anchor,
        ...part, kind, context, related: dependencies[id] ?? [] }
    })
    pages.push({ id: topic, title: raw.title, description: raw.description, group, url,
      source: 'https://github.com/Kiemlabs/kiem/blob/' + revision + '/' + path,
      intro: expand(raw.intro, snippets, url).markdown, sections })
  }
  const search = searchIndex(guide, topics, vocabulary)
  const entries = new Map(search.map(row => [origin + row.href, row]))
  for (const section of pages.flatMap(p => p.sections)) {
    const { terms, scope } = entries.get(section.url)
    Object.assign(section, { terms, scope })
  }
  return { index: checkIndex({ schema: 1, version, revision, pages }), search }
}
