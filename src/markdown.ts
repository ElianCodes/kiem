import type { Tokens } from 'marked'
import { issue } from './diagnostic.js'
import { headingIds } from './headings.js'
import { resolveFeature } from './feature-packages.js'
import { escape, Markdown } from './markup.js'
import { highlight } from './template.js'

// Only an enabled project loads the parser. Keep the trusted fragment class
// and Kiem template escaping on the compiler side of the integration.
export function markdownEntry(root?: string) {
  return (root && resolveFeature(root, 'markdown')) || '@kiemlabs/markdown'
}

export async function loadMarkdown(root?: string, anchors = false) {
  const { content, tokenize }: typeof import('@kiemlabs/markdown') = await import(markdownEntry(root))
  const { render: plain, renderTokens, blocks } = content({ escape, highlight })
  if (anchors && (!tokenize || !renderTokens))
    throw issue('INCOMPATIBLE_INTEGRATION', 'config', 'Update @kiemlabs/markdown to generate heading IDs.', {
      file: 'kiem.config.json',
    })
  function render(source: string, snippets?: Record<string, string>, file?: string) {
    if (!anchors) return plain(source, snippets)
    const tokens = tokenize(source)
    const assign = headingIds(tokens, file)
    let line = 1
    for (const token of tokens) {
      if (token.type === 'heading') assign(token as Tokens.Heading, line)
      line += token.raw.split('\n').length - 1
    }
    return renderTokens(tokens, snippets)
  }
  function markdown(source: string, snippets?: Record<string, string>) {
    return new Markdown(render(source, snippets))
  }
  markdown.blocks = blocks
  function page(source: string, file?: string) {
    // Standalone pages go through the template parser. Braces stay literal.
    return '<main>' + render(source, undefined, file).replaceAll('{{', '&#123;&#123;') + '</main>'
  }
  return { markdown, page }
}
