import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { escape } from './markup.js'
import type { Template } from './template.js'

export const isDocument = (html: string) => /^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\b|<html\b)/i.test(html)

export interface GeneratorReport {
  setting: boolean | 'name'
  scope: 'rendered' | 'possible'
  origin: 'framework' | 'author' | 'disabled' | 'dynamic'
  value: string | null
  htmlBytes: number | null
}

// Select once from the composed head. Script text, comments, template content
// and body tags cannot suppress Kiem's tag, even with an implicit head.
export function generatorDecision(root: DOM.ParentNode, configured?: string) {
  const element = (parent: DOM.ParentNode, name: string) =>
    parent.childNodes.find((n): n is DOM.Element => 'tagName' in n && n.tagName === name)
  const document = element(root, 'html')
  const head = document && element(document, 'head')
  const author = head?.childNodes.find((n): n is DOM.Element => 'tagName' in n && n.tagName === 'meta' &&
    n.attrs.some(a => a.name === 'name' && a.value.toLowerCase() === 'generator'))
  const offset = head?.sourceCodeLocation?.endTag?.startOffset
    ?? head?.sourceCodeLocation?.startTag?.endOffset
    ?? head?.childNodes[0]?.sourceCodeLocation?.startOffset
    ?? document?.sourceCodeLocation?.startTag?.endOffset
    ?? root.childNodes.find(n => n.nodeName === '#documentType')?.sourceCodeLocation?.endOffset
  const tag = !author && configured && head && offset !== undefined
    ? `<meta name="generator" content="${escape(configured)}">` : ''
  const report = (scope: GeneratorReport['scope']): GeneratorReport => ({
    scope,
    setting: configured === 'Kiem' ? 'name' : !!configured,
    origin: author ? 'author' : tag ? 'framework' : 'disabled',
    value: author ? author.attrs.find(a => a.name === 'content')?.value ?? null : configured ?? null,
    htmlBytes: new TextEncoder().encode(tag).byteLength,
  })
  return { offset: head && offset, tag, report }
}

// Request inspection must never call load() or pretend it observed a response.
// Project the compiled document structure, including filled head slots. Probe
// optional markup both ways when a condition or binding could change the tag.
export function requestGenerator(page: { template: Template; components: Record<string, Template>; generator?: string }) {
  type Slot = (name?: string) => string | undefined
  let optional = false
  function probe(include: boolean) {
    function project(nodes: Template['body'], slot?: Slot): string {
      let html = ''
      for (const n of nodes) {
        if (typeof n === 'string') { html += n; continue }
        if ('path' in n) continue
        if (n.when || n.each) {
          optional = true
          if (!include) continue
        }
        if (n.component) {
          html += project(page.components[n.tag].body, name => {
            const fill = name ? n.fills?.find(f => f.name === name)?.children : n.children
            if (fill?.some(part => typeof part !== 'string' || part.trim())) return project(fill, slot)
            if (name && fill) return ''
          })
        } else if (n.tag === 'slot' && slot) {
          html += slot(n.outlet) ?? project(n.children, slot)
        } else if (n.tag === 'body') {
          html += '<body></body>'
        } else {
          html += '<' + n.tag
          if (n.tag === 'meta') for (const attr of n.attrs) {
            if (!['name', 'content'].includes(attr.name)) continue
            if (attr.value.every(v => typeof v === 'string')) html += ` ${attr.name}="${escape(attr.value.join(''))}"`
            else if (attr.name === 'name') {
              optional = true
              if (include) html += ' name="generator"'
            }
          }
          html += '>' + project(n.children, slot) + n.end
        }
      }
      return html
    }
    const html = project(page.template.body)
    const doc = parse(isDocument(html) ? html : '<!doctype html><html><head></head></html>', { sourceCodeLocationInfo: true })
    return generatorDecision(doc, page.generator).report('possible')
  }
  const base = probe(false)
  if (optional) {
    const other = probe(true)
    if (other.origin !== base.origin) return {
      ...base, origin: 'dynamic', value: null, htmlBytes: page.generator ? null : 0,
    } as const
    if (other.value !== base.value) base.value = null
  }
  return base
}

export function describeGenerator(g: GeneratorReport, prefix = 'Generator · ') {
  const value = g.value === null ? '' : ' ' + JSON.stringify(g.value).replace(/[\x7f-\x9f]/g, '�')
  const source = g.origin === 'framework' ? 'Kiem framework' + value + (g.value === 'Kiem' ? ' (name only)' : '')
    : g.origin === 'author' ? 'author-provided' + value
    : g.origin === 'dynamic' ? 'depends on request data' : 'disabled'
  const bytes = g.htmlBytes === null ? 'HTML bytes depend on response' : g.htmlBytes + ' B of HTML added by Kiem'
  const scope = g.scope === 'possible' ? ' · possible HTML only, no request made' : ''
  return [
    `${prefix}${source} · ${bytes}${scope}.`,
    'The tag identifies the software that generated this page.',
    'In kiem.config.json use "generator": "name" to hide the version or "generator": false to disable injection. Authored tags stay intact.',
  ]
}
