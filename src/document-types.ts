import type { Markdown } from './markup.js'

export interface Span { line: number; column: number; start: number; end: number }
export interface Destination extends Span { rawHref: string; href: string }
export interface Heading extends Span { id: string; anchor: string; title: string; depth: number }
export interface Snippet extends Span { name: string }
export type Resolve = (href: string, kind: 'link' | 'image', source: string) => string

/** Static author input. The document renders in full. Its body omits the opening title. */
export interface MarkdownDocument extends Markdown {
  readonly source: string
  readonly raw: string
  readonly metadata: Record<string, unknown>
  readonly id: string
  readonly slug: string
  readonly locale: string | null
  readonly title: string
  readonly summary: string
  readonly body: Markdown
  readonly content: string
  readonly headings: Heading[]
  readonly links: Destination[]
  readonly images: Destination[]
  readonly snippets: Snippet[]
  /** Rebind destinations after all public routes are known, without another file read or parse. */
  resolve(resolve: Resolve): MarkdownDocument
}
