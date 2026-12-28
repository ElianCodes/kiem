import type { MarkdownRenderer } from 'kiem/types'

// A real Markdown link gives each section a public URL independent of its
// displayed heading. Only top-level headings define sections.
export function article(markdown: MarkdownRenderer, file: string, source: string, snippets: Record<string, string> = {}) {
  if (!markdown) throw new Error(file + ' requires "kiem add markdown" and a static loader.')
  const blocks = markdown.blocks(source)
  const [heading, description] = blocks.filter(block => block.type !== 'space')
  let intro = ''
  if (heading?.depth !== 1 || !heading.text || description?.type !== 'paragraph' || !description.text)
    throw new Error(file + ' must start with a title and an introductory paragraph.')
  const chapters: { title: string; id: string; anchor: string; source: string }[] = []
  // Slice whole blocks so blank lines, nested HTML and fenced examples survive.
  for (const block of blocks) {
    if (block.depth === 1 && block !== heading) throw new Error(file + ' has more than one title.')
    if (block.depth === 2) {
      const match = /^\[(.+)\]\(#([a-z][a-z0-9-]*)\)$/.exec(block.text!)
      if (!match) throw new Error(file + ' needs a stable link on each section, e.g. ## [Start here](#start).')
      const [, title, id] = match
      if (chapters.some(item => item.id === id)) throw new Error(file + ' repeats the anchor #' + id)
      chapters.push({ title: title.replaceAll('`', ''), id, anchor: '#' + id, source: '' })
    }
    const current = chapters.at(-1)
    if (current) current.source += block.raw
    else intro += block.raw
  }
  if (!chapters.length) throw new Error(file + ' needs at least one section.')
  return {
    title: heading.text,
    description: description.text,
    intro: markdown(intro, snippets),
    sections: chapters.map(({ source, ...section }) => ({
      ...section, body: markdown(source, snippets),
    })),
  }
}
