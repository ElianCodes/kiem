export function content(context: {
  escape(value: unknown): string
  highlight(text: string, language: string): string
}): {
  render(source: string, snippets?: Record<string, string>): string
  blocks(source: string): {
    type: string
    raw: string
    depth: number | undefined
    text: string | undefined
  }[]
}
