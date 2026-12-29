import { resolveFeature } from './feature-packages.js'
import { escape, Markdown } from './markup.js'
import { highlight } from './template.js'

// Only an enabled project loads the parser. Keep the trusted fragment class
// and Kiem template escaping on the compiler side of the integration.
export async function loadMarkdown(root?: string) {
  const entry = (root && resolveFeature(root, 'markdown')) || '@kiemlabs/markdown'
  const { content }: typeof import('@kiemlabs/markdown') = await import(entry)
  const { render, blocks } = content({ escape, highlight })
  function markdown(source: string, snippets?: Record<string, string>) {
    return new Markdown(render(source, snippets))
  }
  markdown.blocks = blocks
  function page(source: string) {
    // Standalone pages go through the template parser. Braces stay literal.
    return '<main>' + render(source).replaceAll('{{', '&#123;&#123;') + '</main>'
  }
  return { markdown, page }
}
