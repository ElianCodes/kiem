import { marked, Renderer } from 'marked'
export * as yaml from 'yaml'
export { slug as githubSlug } from 'github-slugger'
export const tokenize = source => marked.lexer(source)

export function content({ escape, highlight }) {
  // Markdown is trusted author input. Only code and captions are literal text.
  // Use a renderer per parse so the standalone page and loader APIs share the
  // same fences without changing the global Marked defaults.
  function rendererFor(snippets) {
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
    return renderer
  }
  function render(source, snippets = {}) {
    return marked.parse(source, { renderer: rendererFor(snippets), async: false })
  }

  // Structured documents reuse the page renderer. Only the outer headings
  // annotated by the reader define public anchors.
  function renderTokens(tokens, snippets = {}) {
    const renderer = rendererFor(snippets)
    const heading = renderer.heading.bind(renderer)
    renderer.heading = token => {
      if (!token.anchorId) return heading(token)
      const level = 'h' + token.depth
      return '<' + level + ' id="' + escape(token.anchorId) + '">' +
        renderer.parser.parseInline(token.tokens) + '</' + level + '>\n'
    }
    return marked.parser(tokens, { renderer })
  }

  // Let loaders build indexes and outlines without scanning Markdown with a
  // second parser. Top-level tokens keep headings in code fences out of the TOC.
  const blocks = source => marked.lexer(source).map(token => ({
    type: token.type, raw: token.raw,
    depth: token.type === 'heading' ? token.depth : undefined,
    text: 'text' in token ? token.text : undefined,
  }))
  return { render, blocks, renderTokens }
}
