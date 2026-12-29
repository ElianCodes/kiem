import { marked, Renderer } from 'marked'

export function content({ escape, highlight }) {
  // Markdown is trusted author input. Only code and captions are literal text.
  // Use a renderer per parse so the standalone page and loader APIs share the
  // same fences without changing the global Marked defaults.
  function render(source, snippets = {}) {
    const renderer = new Renderer()
    renderer.code = ({ text, lang }) => {
      const [, syntax, caption] = /^(\S+)(?:\s+(.+))?$/.exec(lang?.trim() || 'text')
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

  // Let loaders build indexes and outlines without scanning Markdown with a
  // second parser. Top-level tokens keep headings in code fences out of the TOC.
  const blocks = source => marked.lexer(source).map(token => ({
    type: token.type, raw: token.raw,
    depth: token.type === 'heading' ? token.depth : undefined,
    text: 'text' in token ? token.text : undefined,
  }))
  return { render, blocks }
}
