import { issue } from './diagnostic.js'
import { escape, Markdown } from './markup.js'
import { highlight } from './template.js'

// Only an enabled project loads the parser. Keep the trusted fragment class
// and Kiem template escaping on the compiler side of the integration.
export async function loadMarkdown() {
  const { content } = await import('@kiemlabs/markdown').catch(error => {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !error.message.includes('@kiemlabs/markdown')) throw error
    throw issue('MISSING_INTEGRATION', 'config', 'Markdown requires @kiemlabs/markdown.', {
      file: 'kiem.config.json',
      hint: 'Install @kiemlabs/markdown at the same version as Kiem, then run "kiem add markdown".',
    })
  })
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
