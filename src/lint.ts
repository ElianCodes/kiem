import { parse, parseFragment, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import type { Diagnostic } from './diagnostic.js'

// Start from source locations, never generated HTML. Component props and
// literal HTML inside script, style, textareas and comments are not DOM nodes.
export function lintTemplate(text: string, file: string): Diagnostic[] {
  const options = { sourceCodeLocationInfo: true }
  const doc = /^\s*(?:<!doctype\b|<html\b)/i.test(text) ? parse(text, options) : parseFragment(text, options)
  const diagnostics: Diagnostic[] = []
  const ids = new Map<string, { line: number; column: number }>()
  const starts = [0]
  for (const match of text.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length)
  function warn(line: number, start: number, width: number, code: string, message: string, hint: string) {
    const column = start - starts[line - 1] + 1
    const d: Diagnostic = { file, line, column, endColumn: column + width, code, message, hint,
      severity: 'warning', phase: 'lint', origin: 'source' }
    diagnostics.push(d)
    return d
  }
  function visit(parent: DOM.ParentNode) {
    for (const el of parent.childNodes) {
      if (!('tagName' in el)) continue
      const tag = el.tagName
      const loc = el.sourceCodeLocation?.startTag
      if (loc && !/^[A-Z]/.test(text[loc.startOffset + 1])) {
        const attr = (name: string) => el.attrs.find(a => a.name === name)
        const has = (name: string) => attr(name) || attr('data-bind-' + name)
        if (tag === 'img' && !has('alt'))
          warn(loc.startLine, loc.startOffset + 1, 3, 'MISSING_ALT', 'This image has no alt text.',
            'Describe the image with alt or data-bind-alt. For a decorative image use alt="".')
        // Other data-on-* attributes can belong to application code or libraries.
        const submit = el.sourceCodeLocation?.attrs?.['data-on-submit']
        if (tag === 'form' && submit)
          warn(submit.startLine, submit.startOffset, 'data-on-submit'.length, 'UNSUPPORTED_EVENT_DIRECTIVE',
            'Kiem does not register a submit handler for data-on-submit.',
            'Use a native form action or a module with a submit listener. The attribute stays in the HTML.')
        const id = attr('id')?.value
        const point = el.sourceCodeLocation?.attrs?.id
        if (id && !id.includes('{{') && point) {
          const first = ids.get(id)
          if (first) {
            const d = warn(point.startLine, point.startOffset, 2, 'DUPLICATE_ID', 'This id already appears in the template.',
              'Choose a unique id or bind it to a unique value for each item.')
            d.related = [{ file, line: first.line, column: first.column, message: 'First id here' }]
          } else ids.set(id, { line: point.startLine, column: point.startOffset - starts[point.startLine - 1] + 1 })
        }
        const role = el.sourceCodeLocation?.attrs?.role
        const implicit = tag === 'button' ? 'button' : tag === 'nav' ? 'navigation' : tag === 'main' ? 'main' :
          tag === 'a' && attr('href') ? 'link' : undefined
        if (role && implicit && attr('role')?.value === implicit && !attr('data-bind-role')) {
          const from = role.startOffset - (text[role.startOffset - 1] === ' ' ? 1 : 0)
          const before = text.slice(from, role.endOffset)
          const d = warn(role.startLine, from, before.split(/[\n\r]/)[0].length, 'REDUNDANT_ROLE',
            'This element already has the role "' + implicit + '".', 'Remove the redundant role attribute.')
          if (!/[\r\n]/.test(before)) d.edit = { before, after: '' }
        }
      }
      visit(el)
      if ('content' in el) visit(el.content)
    }
  }
  visit(doc)
  return diagnostics
}
