import { marked, Renderer } from 'marked'
import { escape, Markdown } from './markup.js'
import { highlight } from './template.js'

// Markdown is trusted author input. Only code and captions are literal text.
// Use a renderer per parse so the standalone page and loader APIs share the
// same fences without changing the global Marked defaults.
function html(source: string, snippets: Record<string, string> = {}) {
  const renderer = new Renderer()
  renderer.code = ({ text, lang }) => {
    const [, syntax, caption] = /^(\S+)(?:\s+(.+))?$/.exec(lang?.trim() || 'text')!
    const language = syntax === 'sh' || syntax === 'bash' ? 'shell' : syntax
    const file = caption?.startsWith('@') ? caption.slice(1) : undefined
    if (file !== undefined) {
      if (text || !Object.hasOwn(snippets, file)) throw new Error('Expected an empty fence and a supplied snippet for @' + file)
      text = snippets[file]
    }
    const label = escape(file ?? caption)
    const code = '<code data-syntax="' + escape(language) + '">' + highlight(text, language) + '</code>'
    const pre = '<pre tabindex="0"' + (label ? ' aria-label="' + label + '"' : '') + '>' + code + '</pre>'
    return (label ? '<figure class="example"><figcaption>' + label + '</figcaption>' + pre + '</figure>' : pre) + '\n'
  }
  return marked.parse(source, { renderer, async: false })
}

export function markdownPage(source: string) {
  // Native .md pages go through the Kiem compiler. Braces in prose and examples
  // are literal. A loader fragment below never re-enters the template parser.
  return '<main>' + html(source).replaceAll('{{', '&#123;&#123;') + '</main>'
}

export function markdown(source: string, snippets?: Record<string, string>) {
  return new Markdown(html(source, snippets))
}

// Let loaders build indexes and outlines without scanning Markdown with a
// second parser. Top-level tokens keep headings in code fences out of the TOC.
markdown.blocks = (source: string) => marked.lexer(source).map(token => ({
  type: token.type, raw: token.raw,
  depth: token.type === 'heading' ? token.depth as number : undefined,
  text: 'text' in token ? token.text as string : undefined,
}))
