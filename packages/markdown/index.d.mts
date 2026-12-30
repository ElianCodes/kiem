import type { Token, TokensList } from 'marked'
export * as yaml from 'yaml'
export { slug as githubSlug } from 'github-slugger'
export function tokenize(source: string): TokensList

export function content(context: {
  escape(value: unknown): string
  highlight(text: string, language: string): string
}): {
  render(source: string, snippets?: Record<string, string>): string
  renderTokens(tokens: Token[], snippets?: Record<string, string>): string
  blocks(source: string): {
    type: string
    raw: string
    depth: number | undefined
    text: string | undefined
  }[]
}
