import type { Token, Tokens } from 'marked'
import { parseFragment } from 'parse5'
import { issue } from './diagnostic.js'

export function text(tokens: Token[]): string {
  return tokens.map(token => {
    if (token.type === 'html') return ''
    if ('tokens' in token && token.tokens) return text(token.tokens)
    const value: string = 'text' in token ? token.text : token.raw
    if (token.type !== 'text' || !value.includes('&')) return value
    return parseFragment(value.replaceAll('<', '&lt;')).childNodes.map(n => 'value' in n ? n.value : '').join('')
  }).join('')
}

// Reserve authored targets first, even when they follow a generated heading.
export function headingIds(tokens: Token[], file?: string, githubSlug?: (title: string) => string) {
  const explicitIds = new Set<string>()
  for (const token of tokens) {
    if (token.type !== 'heading' || token.tokens?.length !== 1) continue
    const part = token.tokens[0]
    if (part.type === 'link' && part.href.startsWith('#')) explicitIds.add(part.href.slice(1))
  }
  const taken = new Map<string, number | undefined>()
  function reserveHTML(items: Token[]) {
    for (const token of items) {
      if (token.type === 'html' && /\bid\s*=/i.test(token.raw)) {
        const nodes = [...parseFragment(token.raw).childNodes]
        for (const node of nodes) {
          if (!('attrs' in node)) continue
          const id = node.attrs.find(a => a.name === 'id')?.value
          if (id) taken.set(id, undefined)
          nodes.push(...node.childNodes)
        }
      }
      if ('tokens' in token && token.tokens) reserveHTML(token.tokens)
      if (token.type === 'list') reserveHTML(token.items)
    }
  }
  reserveHTML(tokens)
  return (heading: Tokens.Heading, line: number) => {
    const part = heading.tokens.length === 1 ? heading.tokens[0] : undefined
    const explicit = part?.type === 'link' && part.href.startsWith('#') ? part.href.slice(1) : undefined
    if (explicit !== undefined) heading.tokens = (part as Tokens.Link).tokens
    const title = text(heading.tokens).trim()
    if (explicit !== undefined && (!explicit || /[\s#]/.test(explicit)))
      throw issue('DOCUMENT_HEADING', 'parse', 'Expected a non-empty heading ID without spaces.', { file, line })
    const base = explicit ?? ((githubSlug ? githubSlug(title)
      : title.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '')) || 'section')
    let id = base
    if (explicit && taken.has(base))
      throw issue('DOCUMENT_HEADING', 'parse', `Duplicate heading #${base}.`, {
        file, line, related: file ? [{ file, line: taken.get(id), message: 'First target.' }] : undefined,
      })
    for (let i = githubSlug ? 1 : 2; taken.has(id) || (!explicit && explicitIds.has(id)); i++) id = base + '-' + i
    taken.set(id, line)
    Object.assign(heading, { anchorId: id })
    return { id, title }
  }
}
