import { Tokenizer, TokenizerMode, type Token } from 'parse5'
import { compile } from './template.js'

const empty = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
const raw = new Set('style iframe xmp noembed noframes noscript'.split(' '))
const literal = new Set('pre code textarea title script svg math listing option'.split(' '))
const blocks = new Set((
  'html head body main article section aside nav header footer address div p h1 h2 h3 h4 h5 h6 ' +
  'blockquote pre figure figcaption ol ul li dl dt dd hr form fieldset details summary ' +
  'table caption colgroup thead tfoot tbody tr td th'
).split(' '))

interface Frame {
  preserve: boolean
  blockOnly: boolean
  hasChild: boolean
}

type Options = { tabSize?: number; insertSpaces?: boolean }

// The compiler's optimized plan folds static subtrees into strings. Use the same
// HTML tokenizer on the source to retain tag case, quote style and source ranges.
export function formatDocument(text: string, options: Options = {}, file = 'document.kiem'): string {
  compile(text, file)
  const { tabSize = 2, insertSpaces = true } = options
  const unit = insertSpaces ? ' '.repeat(Number.isInteger(tabSize) && tabSize > 0 && tabSize <= 16 ? tabSize : 2) : '\t'
  const newline = text.match(/\r\n?|\n/)?.[0] ?? '\n'
  const root: Frame = { preserve: false, blockOnly: true, hasChild: false }
  const stack = [root]
  const output: string[] = []
  // Defer new line breaks until all siblings are known. A later text node or
  // inline element means the whole run must keep its original boundaries.
  const breaks: { parent: Frame; index: number; depth: number }[] = []
  let offset = text.startsWith('\uFEFF') ? 1 : 0
  output.push(text.slice(0, offset))
  const indent = (depth: number) => unit.repeat(Math.min(256, depth))
  const bindings = (s: string) => s.replace(/\{\{[ \t]*([\w$.]+)[ \t]*\}\}/g, '{{ $1 }}')

  function gap(end: number, parent: Frame, depth: number, contentDepth = depth) {
    const space = text.slice(offset, end)
    if (/[^ \t\r\n]/.test(space)) {
      parent.blockOnly = false
      // Shift only the outside edges of a multiline text run. Keep internal
      // spaces, entities and explicit line breaks exactly as written.
      const content = bindings(space)
        .replace(/^([ \t\r\n]*[\r\n])[ \t]*/, (_, lead) => lead + indent(contentDepth))
        .replace(/([\r\n])[ \t]*$/, (_, end) => end + indent(depth))
      output.push(content)
    } else if (/[\r\n]/.test(space)) {
      output.push(space.replace(/[ \t]+/g, '') + indent(depth))
    } else {
      if (parent.blockOnly && (parent !== root || parent.hasChild))
        breaks.push({ parent, index: output.length, depth })
      output.push(space)
    }
  }

  function startTag(token: Token.TagToken, spelling: string, depth: number) {
    const loc = token.location!
    let cursor = loc.startOffset + 1 + spelling.length
    let multiline = false
    const attrs = token.attrs.map(({ name }) => {
      const attr = loc.attrs![name]
      if (/[\r\n]/.test(text.slice(cursor, attr.startOffset))) multiline = true
      cursor = attr.endOffset
      // Only remove whitespace around the attribute assignment. Everything
      // inside a value, including entities, JSON and line breaks, is verbatim.
      const key = text.slice(attr.startOffset, attr.startOffset + name.length)
      return key + text.slice(attr.startOffset + name.length, attr.endOffset).replace(/^[ \t\r\n\f]*=[ \t\r\n\f]*/, '=')
    })
    if (attrs.length && /[\r\n]/.test(text.slice(cursor, loc.endOffset))) multiline = true
    if (multiline) {
      const prefix = newline + indent(depth + 1)
      return '<' + spelling + prefix + attrs.join(prefix) + newline + indent(depth) + (token.selfClosing ? '/>' : '>')
    }
    return '<' + [spelling, ...attrs].join(' ') + (token.selfClosing ? ' />' : '>')
  }

  function verbatim(token: Token.Token) {
    const parent = stack.at(-1)!
    if (parent.preserve) return
    const { startOffset, endOffset } = token.location!
    gap(startOffset, parent, stack.length - 1)
    parent.blockOnly = false
    parent.hasChild = true
    output.push(text.slice(startOffset, endOffset))
    offset = endOffset
  }

  const tokenizer = new Tokenizer({ sourceCodeLocationInfo: true }, {
    onCharacter() {},
    onNullCharacter() {},
    onWhitespaceCharacter() {},
    onComment: verbatim,
    onDoctype: verbatim,
    onStartTag(token) {
      const { tagName: name, selfClosing } = token
      const { startOffset, endOffset } = token.location!
      const spelling = text.slice(startOffset + 1, startOffset + 1 + name.length)
      const component = /^[A-Z][A-Za-z0-9_]*$/.test(spelling)
      const parent = stack.at(-1)!
      const preserve = parent.preserve || (!component && (literal.has(name) || raw.has(name))) ||
        token.attrs.some(a => (a.name === 'xml:space' && a.value === 'preserve') ||
          a.name === 'contenteditable' || (a.name === 'style' && /white-space\s*:/i.test(a.value)))
      if (!parent.preserve) {
        const depth = stack.length - 1
        gap(startOffset, parent, depth)
        parent.hasChild = true
        if (component || !blocks.has(name) || token.attrs.some(a => a.name === 'data-if' || a.name === 'data-each'))
          parent.blockOnly = false
        output.push(preserve ? text.slice(startOffset, endOffset) : startTag(token, spelling, depth))
        offset = endOffset
      }
      if (selfClosing || (!component && empty.has(name))) return
      stack.push({ preserve, blockOnly: !component && blocks.has(name), hasChild: false })
      if (component) return
      if (name === 'script') tokenizer.state = TokenizerMode.SCRIPT_DATA
      else if (raw.has(name)) tokenizer.state = TokenizerMode.RAWTEXT
      else if (name === 'title' || name === 'textarea') tokenizer.state = TokenizerMode.RCDATA
    },
    onEndTag(token) {
      const frame = stack.pop()!
      if (stack.at(-1)!.preserve) return
      const { startOffset, endOffset } = token.location!
      if (frame.preserve) output.push(text.slice(offset, endOffset))
      else {
        gap(startOffset, frame, stack.length - 1, stack.length)
        output.push(text.slice(startOffset, endOffset).replace(/[ \t\r\n\f]+>$/, '>'))
      }
      offset = endOffset
    },
    onEof() {
      const tail = text.slice(offset)
      if (/[^ \t\r\n]/.test(tail)) root.blockOnly = false
      output.push(bindings(tail))
    },
  })
  tokenizer.write(text, true)
  // Leading whitespace can be visible when a component begins with inline content.
  if (root.blockOnly && root.hasChild && /^[ \t]+$/.test(output[1])) output[1] = ''
  for (const { parent, index, depth } of breaks)
    if (parent.blockOnly && parent.hasChild) output[index] = newline + indent(depth)
  return output.join('')
}
