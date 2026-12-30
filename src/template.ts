import {
  Tokenizer,
  TokenizerMode,
  parse,
  parseFragment,
  type DefaultTreeAdapterTypes as DOM,
  type Token,
} from 'parse5'
import { generatorDecision, isDocument, type GeneratorReport } from './generator.js'
import { stateBindings, type StateBinding } from './compiler-state.js'
import { escape, Markdown } from './markup.js'
import { tokenize } from './highlight.js'
import { DiagnosticError, issue, suggest } from './diagnostic.js'
import { parseAction, parseShow, readCondition, parseState, assertKey, assertModel, StateError, type State, type ClientFeature } from './client.js'

type Data = Record<string, unknown>
type Point = { line: number; column: number }
type Expression = Point & { path: string; decoded?: true }
type Text = Array<string | Expression>
type Attribute = { name: string; value: Text; bind: boolean; location?: Point & { literalAt?: Point } }
type Fill = Point & { name: string; children: Part[] }
type Element = Point & {
  tag: string
  component: boolean
  literalStart?: string
  end: string
  attrs: Attribute[]
  children: Part[]
  fills?: Fill[]
  outlet?: string
  each?: Expression & { alias: string }
  when?: Expression
  text?: Expression
  markdown?: Expression
  json?: Expression
}
export type TemplateElement = Element
type Part = string | Expression | Element

/** A tree of data, never executable code. Safe to persist in a server build. */
export interface Template {
  file: string
  components: string[]
  interactive: boolean
  markdown?: Point
  body: Part[]
  slots?: string[]
}

const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
const rawTags = new Set('script style iframe xmp noembed noframes noscript'.split(' '))
const booleanAttrs = new Set(
  (
    'allowfullscreen async autofocus autoplay checked controls default defer disabled ' +
    'formnovalidate hidden inert ismap itemscope loop multiple muted nomodule novalidate open playsinline readonly ' +
    'required reversed selected'
  ).split(' '),
)
const clientAttrs = new Set(['data-state', 'data-on-click', 'data-value', 'data-show', 'data-model'])
const identifier = /^[a-zA-Z_$][\w$]*$/
const forbidden = new Set(['__proto__', 'prototype', 'constructor'])
const documentTags = ['!doctype', 'html', 'head', 'body']
const slotName = /^[\w-]+$/
const jsonHint = 'Return an object or array and bind it with <script type="application/ld+json" data-json="graph"></script>.'
const jsonAttributes = new Set(['type', 'id', 'nonce', 'data-bind-id', 'data-bind-nonce', 'data-if', 'data-each', 'data-json'])

function jsonScript(node: Element) {
  const type = node.attrs.find(a => a.name.toLowerCase() === 'type' && !a.bind)?.value
  return type?.length === 1 && typeof type[0] === 'string' && /^application\/(?:ld\+)?json$/i.test(type[0].trim())
}

// Index by UTF-16 offsets, including CRLF as a single newline. HTML token
// columns count astral characters differently from editor positions.
function positions(source: string) {
  const starts = [0]
  for (const match of source.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length)
  return (offset: number): Point => {
    let lo = 0, hi = starts.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (starts[mid] <= offset) lo = mid
      else hi = mid
    }
    return { line: lo + 1, column: offset - starts[lo] + 1 }
  }
}

function span(file: string, { line, column }: Point, width = 1) {
  return {
    file, line, column, endColumn: column + Math.max(1, width),
    ...(file.endsWith('.md') ? { origin: 'generated' as const } : {}),
  }
}

function tagSpan(file: string, node: Element) {
  return span(file, node, node.tag.length)
}

/** The first use in this file, including components inside named slots. */
function componentReference(template: Template, name: string) {
  function find(parts: Part[]): Element | undefined {
    for (const item of parts) {
      if (typeof item === 'string' || !('tag' in item)) continue
      if (item.component && item.tag === name) return item
      const child = find(item.children)
      if (child) return child
      for (const fill of item.fills ?? []) {
        const nested = find(fill.children)
        if (nested) return nested
      }
    }
  }
  const node = find(template.body)
  if (node) return { location: tagSpan(template.file, node), selfClosing: !node.end }
}

export function componentLocation(template: Template, name: string) {
  return componentReference(template, name)?.location
}

export function unknownComponent(template: Template, name: string, files: ReadonlyMap<string, string>, route?: string) {
  const reference = componentReference(template, name)
  const suggestion = suggest(name, files.keys())
  const create = name.includes('_') ? `create src/components/${name}.kiem` : `run "kiem make component ${name}"`
  return issue('UNKNOWN_COMPONENT', 'compile', `Unknown component <${name}>.`, {
    file: template.file, route, ...reference?.location, suggestion,
    edit: suggestion && reference?.selfClosing && !reference.location.origin ? { before: name, after: suggestion } : undefined,
    hint: suggestion ? `Did you mean <${suggestion}>?` : `Check the spelling or ${create}.`,
    related: suggestion ? [{ file: files.get(suggestion)!, message: `<${suggestion}> is defined here.` }] : undefined,
  })
}

// Only the kind of operation matters. Keys, literals and initial values
// never enter the bundle or its cache key.
function collectFeature(features: Set<ClientFeature>, tag: string, key: string, value?: string, inputType?: string) {
  if (key === 'data-value') features.add('value')
  if (key === 'data-show') {
    features.add('show')
    if (value === undefined || /[=<>]/.test(value)) features.add('compare')
  }
  if (key === 'data-on-click') {
    if (value === undefined) {
      features.add('step')
      features.add('toggle')
      features.add('assign')
    } else {
      const equal = value.indexOf('=')
      if (equal < 0) features.add('step')
      else if (value.slice(equal + 1).trimStart().startsWith('!')) features.add('toggle')
      else features.add('assign')
    }
  }
  if (key === 'data-model') {
    if (tag === 'select') {
      features.add('modelSelect')
      return
    }
    const type = inputType?.toLowerCase()
    if (type === undefined || type === 'checkbox') features.add('modelCheckbox')
    if (type === undefined || type === 'radio') features.add('modelRadio')
    if (type === undefined || type === 'number' || type === 'range') features.add('modelNumber')
    if (type === undefined || !['checkbox', 'radio', 'number', 'range'].includes(type)) features.add('modelText')
  }
}

// Request loaders cannot run at build time. Cover every reachable binding,
// including dynamic actions, conditions and input types.
export function possibleFeatures(templates: Template[]) {
  const features = new Set<ClientFeature>()
  for (const template of templates) {
    for (const { tag, key, value, inputType } of stateBindings.get(template) ?? []) {
      collectFeature(features, tag, key, value, inputType)
      // A component may sit inside a form provided by its caller.
      if (key === 'data-model') features.add('modelReset')
    }
  }
  return features
}

const showHint = 'Use one local key, !open, or a comparison such as drops < 0 or status === "ready".'

function htmlError(file: string, input: string, error: { startOffset: number; code: string }, generated = false) {
  const { startOffset, code } = error
  const point = positions(input)
  const origin = generated || file.endsWith('.md') ? 'generated' : 'source'
  const phase = generated ? 'validate' : 'parse'
  if (code === 'duplicate-attribute') {
    const name = input.slice(0, startOffset).match(/[^\s<>/=]+$/)?.[0] ?? ''
    return issue('DUPLICATE_ATTRIBUTE', phase, `duplicate attribute "${name}" (duplicate-attribute)`, {
      ...span(file, point(startOffset - name.length), name.length), origin,
      hint: 'Keep one attribute with this name. Merge its values if needed.',
    })
  }
  return issue('HTML_PARSE_ERROR', phase, `HTML syntax error: ${code.replaceAll('-', ' ')}`, {
    ...span(file, point(startOffset)), origin,
    hint: code === 'eof-in-tag' ? 'Finish the opening tag. Check the quotes around its attributes and the final >.'
      : 'Check the surrounding HTML for missing quotes and mismatched tags.',
  })
}

type CompileOptions = {
  kind?: 'page' | 'component' | 'layout'
  layouts?: ReadonlySet<string>
  preserve?: (attribute: string) => boolean
}

/** Read HTML tokens before browser tree repair so PascalCase and self-closing components survive. */
export function compile(source: string, file: string, { kind, layouts, preserve }: CompileOptions = {}): Template {
  const point = positions(source)
  const bindings: StateBinding[] = []
  function expression(raw: string, start: number): Expression {
    const path = raw.trim()
    // Whitespace in decoded attributes may have normalized CRLF to LF.
    let first = start
    while (first < source.length && /\s/.test(source[first])) first++
    const at = point(first)
    if (!path.split('.').every((key) => identifier.test(key) && !forbidden.has(key))) {
      throw issue('INVALID_EXPRESSION', 'compile', `expected a property path, got "${path}"`, {
        ...span(file, at, path.split(/\r?\n/)[0].length),
        hint: 'Use a name or dotted path like post.title. Compute expressions in the page loader.',
      })
    }
    return source.startsWith(path, first) ? { path, ...at } : { path, ...at, decoded: true }
  }
  function parts(input: string, start: number, attributeEnd?: number): Text {
    if (!input.includes('{{')) return [input]
    const out: Text = []
    let offset = 0
    // parse5 decodes entities and normalizes newlines inside attributes.
    // Look up each delimiter in the original spelling, not the decoded prefix.
    let cursor = start
    const locate = (index: number) => {
      if (attributeEnd === undefined) return start + index
      const found = source.indexOf('{{', cursor)
      if (found < 0 || found >= attributeEnd) return start + index
      cursor = found + 2
      return found
    }
    for (const match of input.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
      if (match.index > offset) out.push(input.slice(offset, match.index))
      out.push(expression(match[1], locate(match.index) + 2))
      offset = match.index + match[0].length
    }
    const tail = input.slice(offset)
    const open = tail.indexOf('{{')
    if (open !== -1) throw issue('UNTERMINATED_INTERPOLATION', 'parse', 'unterminated interpolation', {
      ...span(file, point(locate(offset + open)), 2), hint: 'Close this interpolation with }}.',
    })
    if (tail) out.push(tail)
    return out
  }
  const body: Part[] = []
  const stack: Array<{ node: Element; start: number; openEnd?: number; fill?: boolean }> = []
  const components = new Set<string>()
  const slots = new Set<string>()
  let layoutRoot: Element | undefined
  let hasDefaultSlot = false
  let part = 0
  // Check explicit document boundaries before the browser can repair misplaced tags.
  function documentPart(name: string, at: ReturnType<typeof span>) {
    if (layoutRoot && documentTags.includes(name))
      throw issue('LAYOUT_SHELL', 'compile', `layout <${layoutRoot.tag}> already supplies the document shell`, {
        ...at, hint: 'Remove the extra document tags from the page.',
      })
    if (kind === 'component' && documentTags.includes(name))
      throw issue('COMPONENT_SHELL', 'compile', `unexpected <${name}> in a component`, {
        ...at, hint: 'Move the document shell to src/layouts/ and keep only the reusable markup here.',
      })
    if (kind !== 'layout') return
    const parent = stack.at(-1)?.node.tag
    if (parent && parent !== 'html' && !documentTags.includes(name)) return
    const expected = documentTags[part]
    const expectedParent = part < 2 ? undefined : 'html'
    if (name !== expected || parent !== expectedParent) {
      const hint = expected ? '<' + expected + '>' : 'one document'
      throw issue('INVALID_LAYOUT', 'compile', `unexpected <${name}> in layout. Expected ${hint}`, {
        ...at, hint: 'Use one <!doctype html>, <html>, <head> and <body> in that order.',
      })
    }
    part++
  }
  let interactive = false
  let markdown: Point | undefined
  let offset = 0
  const children = () => stack.at(-1)?.node.children ?? body
  // Keep contiguous static subtrees as original HTML. The renderer can copy
  // them without traversing each tag or allocating an attributes object.
  const close = (node: Element, start: number, openEnd = offset, closeStart = offset) => {
    if (node.tag === 'script') {
      const body = source.slice(openEnd, closeStart)
      if (node.json && body.trim())
        throw issue('JSON_SCRIPT_BODY', 'compile', 'A data-json script must have an empty body.', {
          ...span(file, point(openEnd + body.search(/\S/))), hint: jsonHint,
        })
      if (jsonScript(node) && /^\s*\{\{[\s\S]*\}\}\s*$/.test(body))
        throw issue('JSON_SCRIPT_INTERPOLATION', 'compile', 'Script bodies do not interpolate property paths.', {
          ...span(file, point(openEnd + body.indexOf('{{')), 2), hint: jsonHint,
        })
    }
    if (node.component || node.tag === 'slot' || node.each || node.when || node.text || node.markdown || node.json) return
    if (node.tag === 'code' && node.attrs.some(a => a.name === 'data-syntax')) return
    const plain = node.children.every(c => typeof c === 'string')
    if (!plain && (!preserve || !node.children.every(c => typeof c === 'string' || ('tag' in c && c.literalStart)))) return
    if (node.attrs.some(a => a.value.some(v => typeof v !== 'string'))) return
    // A trace needs to see these nodes, but must preserve the original bytes
    // of otherwise static tags, including whitespace and boolean attributes.
    if (!plain || (preserve && node.attrs.some(a => a.location))) {
      node.literalStart = source.slice(start, openEnd)
      node.end = source.slice(closeStart, offset)
      return
    }
    const siblings = children()
    siblings[siblings.length - 1] = source.slice(start, offset)
  }
  const before = (token: Token.Token) => {
    const { startOffset, endOffset } = token.location!
    const text = source.slice(offset, startOffset)
    if (text) {
      if (kind === 'layout' && (!stack.length || stack.at(-1)?.node.tag === 'html') && text.trim())
        throw issue('INVALID_LAYOUT', 'compile', 'layout content belongs inside <head> or <body>', {
          ...span(file, point(offset + text.search(/\S/))), hint: 'Move this content inside the document body or head.',
        })
      if (rawTags.has(stack.at(-1)?.node.tag ?? '')) children().push(text)
      else for (const value of parts(text, offset)) children().push(value)
    }
    offset = endOffset
  }
  const literal = (token: Token.Token) => {
    before(token)
    children().push(source.slice(token.location!.startOffset, offset))
  }
  const tokenizer = new Tokenizer(
    { sourceCodeLocationInfo: true },
    {
      onCharacter() {},
      onNullCharacter() {},
      onWhitespaceCharacter() {},
      onComment: literal,
      onDoctype(token) {
        const at = span(file, point(token.location!.startOffset), token.location!.endOffset - token.location!.startOffset)
        documentPart('!doctype', at)
        if (kind === 'layout' && token.name !== 'html')
          throw issue('INVALID_LAYOUT', 'compile', 'expected <!doctype html> in layout', {
            ...at, hint: 'Start the layout with <!doctype html>.',
          })
        literal(token)
      },
      onParseError(error) {
        throw htmlError(file, source, error)
      },
      onStartTag(token) {
        before(token)
        const { tagName: name, selfClosing } = token
        const { startOffset, attrs } = token.location!
        const position = point(startOffset + 1)
        const at = span(file, position, name.length)
        const tag = source.slice(startOffset + 1, startOffset + 1 + name.length)
        const component = /^[A-Z][A-Za-z0-9_]*$/.test(tag)
        documentPart(component ? tag : name, at)
        if (component) components.add(tag)
        const element: Element = {
          tag,
          ...position,
          component,
          end: selfClosing || (!component && voidTags.has(name)) ? '' : `</${tag}>`,
          attrs: [],
          children: [],
        }
        const valueStart = (key: string) => {
          const attr = attrs![key]
          const start = attr.startOffset + key.length
          const prefix = source.slice(start, attr.endOffset).match(/^\s*=\s*['"]?/)
          return prefix ? start + prefix[0].length : attr.startOffset
        }
        const parent = stack.at(-1)?.node
        const fill = parent?.component && tag === 'template' && token.attrs.find((a) => a.name === 'slot')
        if (fill) {
          const place = point(valueStart('slot'))
          const where = span(file, place, fill.value.length)
          if (selfClosing || token.attrs.length !== 1 || !slotName.test(fill.value))
            throw issue('INVALID_SLOT', 'compile', 'invalid named slot', {
              ...where, hint: 'Use <template slot="name">…</template> for a named slot.',
            })
          const fills = (parent.fills ??= [])
          const previous = fills.find((f) => f.name === fill.value)
          if (previous)
            throw issue('DUPLICATE_SLOT', 'compile', `duplicate slot "${fill.value}" for <${parent.tag}>`, {
              ...where, hint: 'Combine the content in a single template for this slot.',
              related: [{ file, line: previous.line, column: previous.column, message: 'First slot here.' }],
            })
          fills.push({ name: fill.value, ...place, children: element.children })
          stack.push({ node: element, start: startOffset, fill: true })
          return
        }
        if (tag === 'slot' && kind !== 'page') {
          const outlet = token.attrs.find((a) => a.name === 'name')
          if ((outlet && !slotName.test(outlet.value)) || token.attrs.some((a) => a.name === 'data-bind-name'))
            throw issue('INVALID_SLOT', 'compile', 'use a literal name on <slot>', {
              ...at, hint: 'Use <slot name="heading" /> and fill it with <template slot="heading">.',
            })
          if (outlet) {
            element.outlet = outlet.value
            slots.add(outlet.value)
          } else if (kind === 'layout') {
            if (hasDefaultSlot || !stack.some(({ node }) => node.tag === 'body'))
              throw issue('LAYOUT_SLOT', 'compile', 'a layout needs exactly one default <slot /> in <body>', {
                ...at, hint: 'Keep one unnamed slot in the body. Give other slots a name.',
              })
            hasDefaultSlot = true
          }
        }
        for (const attr of token.attrs) {
          const { name: key, value } = attr
          const { startOffset: start, endOffset: end } = attrs![key]
          const startOfValue = valueStart(key)
          if (key === 'data-each') {
            const match = /^(\S+)\s+of\s+(\S+)$/.exec(value.trim())
            if (!match || !identifier.test(match[1]) || forbidden.has(match[1]))
              throw issue('INVALID_EACH', 'compile', 'expected data-each="item of items"', {
                ...span(file, point(startOfValue), value.length), hint: 'Choose a local name, followed by of and the array path.',
              })
            const index = source.slice(startOfValue, end).lastIndexOf(match[2])
            element.each = { alias: match[1], ...expression(match[2], startOfValue + Math.max(0, index)) }
          } else if (key === 'data-if') element.when = expression(value, startOfValue)
          else if (key === 'data-json' && tag === 'script') element.json = expression(value, startOfValue)
          else if (key === 'data-markdown') {
            if (rawTags.has(name) || voidTags.has(name) || component || ['title', 'textarea', 'slot'].includes(name)
              || token.attrs.some(attr => attr.name === 'data-text'))
              throw issue('INVALID_MARKDOWN_TARGET', 'compile', 'Use data-markdown on a container without data-text.', {
                ...span(file, point(start), key.length), hint: 'Use an article, section or div for Markdown content.',
              })
            markdown ??= point(start)
            element.markdown = expression(value, startOfValue)
          } else if (key === 'data-text') {
            if (rawTags.has(name) || voidTags.has(name) || component)
              throw issue('INVALID_TEXT_TARGET', 'compile', `data-text is not supported on <${tag}>`, {
                ...span(file, point(start), key.length), hint: name === 'script' ? jsonHint : 'Use data-text on a regular element such as <span>.',
              })
            element.text = expression(value, startOfValue)
          } else {
            const bind = key.startsWith('data-bind-')
            const spelling = source.slice(start, start + key.length)
            const target = bind ? spelling.slice(10) : spelling
            if (bind && !/^[a-zA-Z_][\w:.-]*$/.test(target))
              throw issue('INVALID_BINDING', 'compile', `invalid binding target "${target}"`, {
                ...span(file, point(start), key.length), hint: 'Name the target attribute, for example data-bind-href="post.url".',
              })
            if (clientAttrs.has(target.toLowerCase())) {
              interactive = true
              const literal = !bind && !value.includes('{{')
              const binding: StateBinding = {
                tag: name, key: target.toLowerCase(), value: literal ? value : undefined,
                location: span(file, point(startOfValue), value.length || key.length),
              }
              if (binding.key === 'data-model') {
                const type = token.attrs.find(a => a.name === 'type')?.value ?? ''
                if (name !== 'input') binding.inputType = ''
                else if (!type.includes('{{') && !token.attrs.some(a => a.name === 'data-bind-type'))
                  binding.inputType = type
              }
              if (binding.key === 'data-show' && literal) {
                // parse5 decodes entities. Only offer edits for keys that
                // occur verbatim in the original UTF-16 source.
                const quoted = /["']/.test(source[startOfValue - 1])
                const raw = source.slice(startOfValue, quoted ? end - 1 : end)
                binding.location = span(file, point(startOfValue), raw.split(/\r?\n/)[0].length)
                try {
                  const { key } = readCondition(value)
                  const prefix = raw.match(/^\s*!?\s*/)![0].length
                  if (raw.startsWith(key, prefix))
                    binding.showKey = span(file, point(startOfValue + prefix), key.length)
                } catch (error) {
                  if (!(error instanceof StateError)) throw error
                  throw issue('INVALID_SHOW', 'compile', error.message, { ...binding.location, hint: showHint })
                }
              }
              bindings.push(binding)
            }
            element.attrs.push({
              name: target, bind,
              ...(preserve?.(target.toLowerCase()) && { location: {
                ...point(start),
                // Never offer a source replacement for decoded or multiline values.
                ...(/^[\w-]+$/.test(value) && source.startsWith(value, startOfValue) && { literalAt: point(startOfValue) }),
              } }),
              value: bind ? [expression(value, startOfValue)] : parts(value, startOfValue, end),
            })
          }
        }
        if (element.json && (!jsonScript(element) || token.attrs.some(a => !jsonAttributes.has(a.name))))
          throw issue('INVALID_JSON_SCRIPT', 'compile', 'data-json requires an inline script with a literal application/json or application/ld+json type.', {
            ...span(file, point(attrs!['data-json'].startOffset), 'data-json'.length), hint: jsonHint,
          })
        if (component && layouts?.has(tag)) {
          if (kind !== 'page' || stack.length || element.each || element.when)
            throw issue('LAYOUT_ROOT', 'compile', `layout <${tag}> must be the only page root, without data-each or data-if`, {
              ...at, hint: 'Wrap the page once. Move loops and conditions inside the layout.',
            })
          layoutRoot = element
        }
        if (kind === 'layout' && documentTags.includes(tag) && (element.when || element.each || element.text || selfClosing))
          throw issue('INVALID_LAYOUT', 'compile', `layout <${name}> must be an unconditional element with a closing tag`, {
            ...at, hint: `Write an explicit <${name}>…</${name}> pair and put directives on its children.`,
          })
        children().push(element)
        if (!element.end) {
          if (selfClosing && !component && name !== 'slot' && !voidTags.has(name)) element.end = '/'
          close(element, startOffset)
          return
        }
        stack.push({ node: element, start: startOffset, openEnd: offset })
        if (component) return
        if (name === 'script') tokenizer.state = TokenizerMode.SCRIPT_DATA
        else if (rawTags.has(name)) tokenizer.state = TokenizerMode.RAWTEXT
        else if (name === 'title' || name === 'textarea') tokenizer.state = TokenizerMode.RCDATA
      },
      onEndTag(token) {
        before(token)
        const top = stack.pop()
        if (!top || top.node.tag.toLowerCase() !== token.tagName) {
          const expected = top ? `expected </${top.node.tag}>, ` : ''
          const closeTag = `</${token.tagName}>`
          const where = span(file, point(token.location!.startOffset), closeTag.length)
          if (!top) throw issue('UNEXPECTED_CLOSING_TAG', 'parse', `unexpected ${closeTag}`, {
            ...where, hint: `Remove this closing tag or add its opening <${token.tagName}>.`,
          })
          const opening = top.node
          throw issue('MISMATCHED_TAG', 'parse', expected + 'unexpected ' + closeTag, {
            ...where, hint: stack.some(({ node }) => node.tag.toLowerCase() === token.tagName)
              ? `Insert ${opening.end} before ${closeTag}.` : `Close <${opening.tag}> with ${opening.end}.`,
            related: [{ file, line: opening.line, column: opening.column, message: `<${opening.tag}> opens here.` }],
          })
        }
        if (!top.fill) close(top.node, top.start, top.openEnd, token.location!.startOffset)
      },
      onEof(token) {
        before(token)
        const node = stack.at(-1)?.node
        if (node) throw issue('UNCLOSED_TAG', 'parse', `unclosed <${node.tag}>`, {
          ...tagSpan(file, node), hint: `Add ${node.end} after this element’s content.`,
        })
      },
    },
  )
  tokenizer.write(source, true)
  if (kind === 'layout' && part !== documentTags.length)
    throw issue('INVALID_LAYOUT', 'compile', `expected <${documentTags[part]}> in layout document`, {
      ...span(file, point(source.length)), hint: 'Use one <!doctype html>, <html>, <head> and <body> in that order.',
    })
  if (kind === 'layout' && !hasDefaultSlot)
    throw issue('LAYOUT_SLOT', 'compile', 'a layout needs exactly one default <slot /> in <body>', {
      file, hint: 'Add <slot /> inside <body> where the page content belongs.',
    })
  if (layoutRoot) {
    for (const node of body) {
      if (node === layoutRoot || (typeof node === 'string' && /^\s*(?:<!--[\s\S]*?-->\s*)*$/.test(node))) continue
      throw issue('LAYOUT_ROOT', 'compile', `layout <${layoutRoot.tag}> must be the only page root`, {
        ...tagSpan(file, layoutRoot), hint: 'Move sibling elements inside the layout.',
      })
    }
  }
  const template = { file, body, components: [...components], interactive, ...(markdown && { markdown }), ...(slots.size && { slots: [...slots] }) }
  if (bindings.length) stateBindings.set(template, bindings)
  return template
}

function propertyError(file: string, expr: Expression, obj: unknown, keys: string[], index: number, scope: Data) {
  const name = keys[index]
  const choices = obj && typeof obj === 'object' && !Array.isArray(obj) ? Object.keys(obj) : []
  const candidate = suggest(name, choices.filter((key) => identifier.test(key) && !forbidden.has(key)))
  let replacement = candidate && keys.with(index, candidate).join('.')
  // An array is frequently used in place of its current data-each item.
  if (!replacement && Array.isArray(obj)) {
    const aliases = Object.keys(scope).filter((key) => {
      const item = Object.getOwnPropertyDescriptor(scope, key)?.value
      return item != null && Object.hasOwn(item, name) && identifier.test(key) && obj.includes(item)
    })
    if (aliases.length === 1) replacement = [aliases[0], ...keys.slice(index)].join('.')
  }
  return issue('UNKNOWN_PROPERTY', 'render', `unknown property "${expr.path}"`, {
    ...span(file, expr, expr.path.length), suggestion: replacement,
    edit: replacement && !expr.decoded && !file.endsWith('.md') ? { before: expr.path, after: replacement } : undefined,
    hint: replacement ? `Did you mean "${replacement}"?`
      : Array.isArray(obj) ? `"${keys.slice(0, index).join('.')}" is an array. Read this property from the data-each item.`
      : keys[0] === 'props' ? 'Check the prop name and the attributes passed by the caller.'
      : 'Check the names returned by load() and any local data-each bindings.',
  })
}

type StateHint = string | (() => string | undefined)

// Inspect the nearest state only on a failed lookup. It never supplies a value
// to the renderer, and malformed JSON remains the validator's responsibility.
function hasStateKey(state: StateHint | undefined, key: string) {
  try {
    const json = typeof state === 'function' ? state() : state
    return !!json && Object.hasOwn(parseState(json), key)
  } catch {
    return false
  }
}

function lookup(data: Data, expr: Expression, file: string, state?: StateHint, optional = false): unknown {
  let obj: unknown = data
  const keys = expr.path.split('.')
  for (const [i, key] of keys.entries()) {
    if (obj == null || !Object.hasOwn(obj, key) || forbidden.has(key)) {
      if (optional && i === keys.length - 1 && obj != null) return undefined
      if (keys.length === 1 && hasStateKey(state, key))
        throw issue('UNKNOWN_PROPERTY', 'render', `unknown property "${expr.path}"`, {
          ...span(file, expr, expr.path.length),
          hint: `"${key}" belongs to the nearest data-state. Render bindings such as data-bind-* read loader data, props or loop items once. Use data-show for visibility or a module to update attributes in the browser.`,
        })
      throw propertyError(file, expr, obj, keys, i, data)
    }
    obj = (obj as Data)[key]
  }
  return obj
}

// Highlight plain, escaped text only. Keep authored markup intact.
function highlightLiteral(html: string, language: string) {
  if (!/[<&]/.test(html)) return highlight(html, language)
  let text = ''
  for (const node of parseFragment(html).childNodes) {
    if (!('value' in node)) return html
    text += node.value
  }
  return highlight(text, language)
}

export function highlight(text: string, language: string) {
  return tokenize(text, language).map(({ kind, text }) =>
    kind ? `<span class="tok-${kind}">${escape(text)}</span>` : escape(text),
  ).join('')
}

function attributeProblem(name: string, value: unknown, file: string, expr: Expression) {
  if (/^(on|style$|srcdoc$|srcset$|imagesrcset$|ping$)/.test(name))
    return issue('UNSAFE_ATTRIBUTE', 'render', `unsafe dynamic attribute "${name}"`, {
      ...span(file, expr, expr.path.length), hint: 'Use a literal attribute or move this behavior into a separate script.',
    })
  if (/^(href|xlink:href|src|action|formaction|poster|cite|data|background)$/.test(name)) {
    const url = String(value).replace(/[\x00-\x20]/g, '')
    if (/^[a-z][a-z\d+.\-]*:/i.test(url) && !/^(?:https?|mailto|tel):/i.test(url))
      return issue('UNSAFE_URL', 'render', `unsafe URL in ${name}`, {
        ...span(file, expr, expr.path.length), hint: 'Use a relative URL or an http, https, mailto or tel URL.',
      })
  }
}

function attributeValue(value: Text, data: Data, file: string, state?: StateHint) {
  const resolved = value.map((v) => (typeof v === 'string' ? v : lookup(data, v, file, state)))
  return resolved.length === 1 ? resolved[0] : resolved.join('')
}

interface Recovery {
  ids: Set<string>
  omit: (error: DiagnosticError) => void
}

function attributes(node: Element, data: Data, file: string, inherited?: string, recovery?: Recovery) {
  const values: Data = Object.create(null)
  const bound = new Set(node.attrs.filter((attr) => attr.bind).map((attr) => attr.name.toLowerCase()))
  let state = inherited
  // Only look ahead for a hint on failure. Successful renders must read
  // loader values in source order, even when data-state comes last.
  function stateForHint() {
    const local = !node.component && node.attrs.find(a =>
      a.name.toLowerCase() === 'data-state' && (a.bind || !bound.has('data-state')))
    if (!local || Object.hasOwn(values, local.name)) return state
    const raw = attributeValue(local.value, data, file, inherited)
    return raw == null ? inherited : typeof raw === 'string' ? raw : plainJSON(raw)
  }
  for (const { name, value, bind } of node.attrs) {
    const key = name.toLowerCase()
    if (!bind && bound.has(key)) continue
    const local = !node.component && key === 'data-state'
    let result = attributeValue(value, data, file, local ? inherited : stateForHint)
    const expr = value.find((part) => typeof part !== 'string')
    if (local && result != null) {
      state = expr ? stateJSON(result, file, expr, !bind) : String(result)
      result = state
    }
    if (!node.component && expr) {
      // Validate and emit the same string, even when a value has a custom toString().
      const output = result == null || typeof result === 'boolean' ? result : String(result)
      const problem = attributeProblem(key, output, file, expr)
      if (problem) {
        // Dropping a form action or a resource URL could redirect the request.
        if (!recovery || node.tag !== 'a' || key !== 'href') throw problem
        recovery.omit(problem)
        continue
      }
      if (recovery && key === 'id' && output != null) {
        const id = String(output)
        if (recovery.ids.has(id)) {
          recovery.omit(issue('DUPLICATE_ID', 'render', 'duplicate bound id', span(file, expr, expr.path.length)))
          continue
        }
        recovery.ids.add(id)
      }
      values[name] = output
    } else values[name] = result
  }
  return { props: values, state }
}

function attrString(attrs: Data): string {
  let out = ''
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null) continue
    if (booleanAttrs.has(name.toLowerCase()) && typeof value === 'boolean') {
      if (value) out += ` ${name}`
    } else out += ` ${name}="${escape(value)}"`
  }
  return out
}

// Copy plain values without invoking getters or toJSON. JSON.stringify alone
// silently drops fields, coerces non-finite numbers and runs user methods.
function plainJSON(value: unknown) {
  const active = new Set<object>()
  function copy(item: unknown): unknown {
    if (item === null || typeof item === 'string' || typeof item === 'boolean' || Number.isFinite(item)) return item
    if (!item || typeof item !== 'object' || active.has(item)) throw new TypeError()
    const array = Array.isArray(item)
    const proto = Object.getPrototypeOf(item)
    if (!array && proto !== Object.prototype && proto !== null) throw new TypeError()
    active.add(item)
    const keys = Reflect.ownKeys(item)
    const read = (key: string) => {
      const field = Object.getOwnPropertyDescriptor(item, key)
      if (!field?.enumerable || !('value' in field)) throw new TypeError()
      return copy(field.value)
    }
    if (array) {
      if (keys.length !== item.length + 1) throw new TypeError()
      const items = Array.from({ length: item.length }, (_, i) => read(String(i)))
      active.delete(item)
      return items
    }
    const result: Data = Object.create(null)
    for (const key of keys) {
      if (typeof key !== 'string') throw new TypeError()
      result[key] = read(key)
    }
    active.delete(item)
    return result
  }
  if (!value || typeof value !== 'object') throw new TypeError()
  return JSON.stringify(copy(value))
}

function stateJSON(value: unknown, file: string, expr: Expression, interpolated: boolean) {
  try {
    const json = typeof value === 'string' ? value : plainJSON(value)
    parseState(json)
    // Attribute escaping happens in attrString. Protect Vite placeholders too.
    return json.replaceAll('%', '\\u0025')
  } catch (error) {
    const message = error instanceof StateError ? error.message : 'Expected a plain object for data-state.'
    throw issue('INVALID_STATE', 'validate', message, {
      ...span(file, expr, expr.path.length),
      hint: interpolated
        ? 'Interpolating values inside JSON can break quoting. Pass the whole object with data-bind-data-state="initial".'
        : 'Bind a flat object of strings, booleans and finite numbers, or valid JSON for that object.',
    })
  }
}

function serializeScriptData(value: unknown, expr: Expression, file: string) {
  try {
    // JSON in script data is raw text. A literal '<' could end the script,
    // and Vite expands %NAME% in development HTML.
    return plainJSON(value).replaceAll('<', '\\u003c').replaceAll('&', '\\u0026').replaceAll('%', '\\u0025')
  } catch {
    throw issue('INVALID_JSON_VALUE', 'render', 'data-json expects a plain JSON object or array.', {
      ...span(file, expr, expr.path.length),
      hint: 'Pass data directly. Remove cycles, undefined, methods and non-finite numbers. Convert dates to strings.',
    })
  }
}

export type ClientTrace = Map<string, string[]>

export function render(
  template: Template,
  data: Data,
  components: Record<string, Template> = {},
  trace?: ClientTrace,
  onPreservedElement?: (node: TemplateElement) => void,
  onOmission?: (error: DiagnosticError) => void,
  localize?: (node: TemplateElement, file: string) => TemplateElement,
): string {
  const recovery = onOmission && { ids: new Set<string>(), omit: onOmission }
  type Slot = (name?: string, state?: string) => string | undefined
  function expand(t: Template, scope: Data, stack: string[], inherited?: string, slot?: Slot): string {
    // Record one path per source, only for components we actually expand.
    if (trace && t.interactive && !trace.has(t.file)) {
      trace.set(t.file, [template.file, ...stack.map((name) => components[name].file)])
    }
    function block(nodes: Part[], locals: Data, state?: string): string {
      let html = ''
      for (const node of nodes) {
        if (typeof node === 'string') html += node
        else if ('path' in node) html += escape(lookup(locals, node, t.file, state))
        else {
          if (node.each) {
            const { path, alias } = node.each
            const items = lookup(locals, node.each, t.file, state)
            if (!Array.isArray(items)) throw issue('EXPECTED_ARRAY', 'render', `"${path}" must be an array`, {
              ...span(t.file, node.each, path.length), hint: 'Pass an array to data-each or select an array property.',
            })
            for (const item of items) html += element(node, { ...locals, [alias]: item }, state)
          } else html += element(node, locals, state)
        }
      }
      return html
    }
    function element(node: Element, locals: Data, parent?: string): string {
      if (node.when && !lookup(locals, node.when, t.file, parent, true)) return ''
      if (node.tag === 'slot' && stack.length) return slot?.(node.outlet, parent) ?? block(node.children, locals, parent)
      if (onPreservedElement && node.attrs.some(a => a.location)) onPreservedElement(node)
      if (localize) node = localize(node, t.file)
      if (node.literalStart) {
        return node.literalStart + block(node.children, locals, parent) + node.end
      }
      const { props, state } = attributes(node, locals, t.file, parent, recovery)
      if (node.component) {
        if (!Object.hasOwn(components, node.tag)) {
          const suggestion = suggest(node.tag, Object.keys(components))
          throw issue('UNKNOWN_COMPONENT', 'render', `unknown component <${node.tag}>`, {
            ...tagSpan(t.file, node), suggestion,
            hint: suggestion ? `Did you mean <${suggestion}>?` : `Create it with "kiem make component ${node.tag}" or check the tag name.`,
          })
        }
        if (stack.includes(node.tag)) throw issue('COMPONENT_CYCLE', 'render', `component cycle via <${node.tag}>`, {
          ...tagSpan(t.file, node), hint: `Break the cycle ${[...stack, node.tag].join(' → ')}.`,
        })
        const target = components[node.tag]
        for (const fill of node.fills ?? []) {
          if (!target.slots?.includes(fill.name)) {
            const suggestion = suggest(fill.name, target.slots ?? [])
            throw issue('UNKNOWN_SLOT', 'render', `unknown slot "${fill.name}" on <${node.tag}> (${target.file})`, {
              ...span(t.file, fill, fill.name.length), suggestion,
              hint: suggestion ? `Did you mean "${suggestion}"?` : `Declare <slot name="${fill.name}" /> in ${target.file}.`,
              related: [{ file: target.file, message: `<${node.tag}> is defined here.` }],
            })
          }
        }
        // Project both default and named content in the caller's lexical scope.
        try {
          return expand(target, { props }, [...stack, node.tag], state, (name, inner) => {
            if (name) {
              const fill = node.fills?.find((f) => f.name === name)
              return fill && block(fill.children, locals, inner)
            }
            if (node.children.some((c) => typeof c !== 'string' || c.trim())) return block(node.children, locals, inner)
          })
        } catch (error) {
          if (error instanceof DiagnosticError) {
            const trace = (error.diagnostic.related ??= [])
            trace.push({ file: t.file, line: node.line, column: node.column, message: `Called <${node.tag}> here.` })
          }
          throw error
        }
      }
      if (node.json) {
        const value = lookup(locals, node.json, t.file, state)
        const json = serializeScriptData(value, node.json, t.file)
        return `<script${attrString(props)}>${json}</script>`
      }
      if (node.markdown) {
        const value = lookup(locals, node.markdown, t.file, state)
        if (!(value instanceof Markdown))
          throw issue('INVALID_MARKDOWN_CONTENT', 'render', 'data-markdown requires rendered Markdown from a static loader.', {
            ...span(t.file, node.markdown, node.markdown.path.length),
            hint: 'Run "kiem add markdown" and return markdown(source) from load({ markdown }). Use data-text for plain text.',
          })
        // Markdown fills a container even when the template uses <article ... />.
        return `<${node.tag}${attrString(props)}>${value.html}</${node.tag}>`
      }
      const syntax = node.tag === 'code' && props['data-syntax']
      if (typeof syntax === 'string' && syntax) {
        const language = syntax.split('.').at(-1)!.toLowerCase()
        props['data-syntax'] = language
        const content = node.text
          ? highlight(String(lookup(locals, node.text, t.file, state) ?? ''), language)
          : highlightLiteral(block(node.children, locals, state), language)
        return `<code${attrString(props)}>${content}</code>`
      }
      const start = `<${node.tag}${attrString(props)}`
      if (node.end === '/') return start + '/>'
      const content = node.text ? escape(lookup(locals, node.text, t.file, state)) : block(node.children, locals, state)
      return start + '>' + content + node.end
    }
    return block(t.body, scope, inherited)
  }
  return expand(template, data, [])
}

/** Validate the composed document and apply initial state and head metadata. */
export function validate(
  html: string, file: string, page?: { template: Template; components: Record<string, Template>; generator?: string; traceGenerator?: (report: GeneratorReport) => void },
  features?: Set<ClientFeature>,
  motionHref?: string,
): string {
  const doc = isDocument(html)
  const root = (doc ? parse : parseFragment)(html, {
    sourceCodeLocationInfo: true,
    onParseError(err) {
      throw htmlError(file, html, err, true)
    },
  })
  const ids = new Set<string>()
  const edits: { start: number; end: number; text: string }[] = []
  // Patch just the HTML defaults. These are also the baseline for detecting
  // user input before mount and for native form resets.
  const encoded = (value: string) => escape(value).replaceAll('%', '&#37;').replaceAll('\r', '&#13;')
  function initialAttribute(node: DOM.Element, key: string, value: string | boolean) {
    const location = node.sourceCodeLocation
    const attr = location?.attrs?.[key]
    if (!location?.startTag || (typeof value === 'boolean' ? !!attr === value
      : node.attrs.find(a => a.name === key)?.value === value)) return
    const start = attr?.startOffset ?? location.startTag.startOffset + 1 + node.tagName.length
    const text = value === false ? '' : (attr ? '' : ' ') + key + (value === true ? '' : `="${encoded(value)}"`)
    edits.push({ start, end: attr?.endOffset ?? start, text })
  }
  function textOf(node: DOM.Element) {
    return node.childNodes.map(n => 'value' in n ? n.value : '').join('')
  }
  function initialText(node: DOM.Element, value: string) {
    const location = node.sourceCodeLocation
    if (!location?.startTag || textOf(node) === value) return
    // The HTML parser discards one leading LF in these elements.
    const prefix = ['textarea', 'pre', 'listing'].includes(node.tagName) && value.startsWith('\n') ? '\n' : ''
    edits.push({ start: location.startTag.endOffset, end: location.endTag?.startOffset ?? location.endOffset,
      text: prefix + encoded(value) })
  }
  type Selection = { value: string; matched: boolean }
  function visit(parent: DOM.ParentNode, interactive?: string, state?: State, inForm = false, selection?: Selection) {
    for (const child of parent.childNodes) {
      if (!('tagName' in child)) continue
      const tag = child.tagName
      const attrs = new Map(child.attrs.map((a) => [a.name, a.value]))
      const generated = (key?: string) => {
        const attr = key && child.sourceCodeLocation?.attrs?.[key]
        const start = attr ? attr.startOffset : (child.sourceCodeLocation?.startOffset ?? 0) + 1
        return { ...span(file, positions(html)(start), key?.length ?? tag.length), origin: 'generated' as const }
      }
      const id = attrs.get('id')
      if (id !== undefined) {
        if (!id || /\s/.test(id)) throw issue('INVALID_ID', 'validate', `invalid id "${id}"`, {
          ...generated('id'), hint: 'Use a nonempty id without whitespace.',
        })
        if (ids.has(id)) throw issue('DUPLICATE_ID', 'validate', `duplicate id "${id}"`, {
          ...generated('id'), hint: 'Give each rendered element a unique id. Check repeated components and loops.',
        })
        ids.add(id)
      }
      const link = tag === 'a'
      // The HTML parser implicitly closes the first node in nested anchors/buttons.
      if (
        (link || tag === 'button') &&
        !child.sourceCodeLocation?.endTag &&
        child.namespaceURI === 'http://www.w3.org/1999/xhtml'
      )
        throw issue('UNCLOSED_CONTROL', 'validate', `unclosed or nested <${tag}>`, {
          ...generated(), hint: `Close the first <${tag}> before opening another one.`,
        })
      const control =
        link ||
        ['button', 'details', 'select', 'textarea', 'label', 'iframe'].includes(tag) ||
        (tag === 'input' && attrs.get('type') !== 'hidden')
      if (interactive && (control || attrs.has('tabindex')))
        throw issue('NESTED_CONTROL', 'validate', `<${tag}> cannot be inside <${interactive}>`, {
          ...generated(), hint: 'Move the inner interactive element next to its parent.',
        })
      let local = state
      let select = selection
      let text: string | undefined
      let attribute = 'data-state'
      try {
        if (attrs.has('data-state')) local = parseState(attrs.get('data-state')!)
        for (const [name, value] of attrs) {
          if (!clientAttrs.has(name) || name === 'data-state') continue
          attribute = name
          if (!local) throw new Error(`${name} requires data-state`)
          if (features) collectFeature(features, tag, name, value, tag === 'input' ? attrs.get('type') ?? '' : '')
          if (name === 'data-on-click') parseAction(local, value)
          else if (name === 'data-show') {
            const visible = parseShow(local, value)()
            const locations = child.sourceCodeLocation?.attrs
            const hidden = locations?.hidden
            const show = locations?.[name]
            if (!visible && !hidden && show)
              edits.push({ start: show.startOffset, end: show.startOffset, text: 'hidden ' })
            if (visible && hidden)
              edits.push({ start: hidden.startOffset, end: hidden.endOffset, text: '' })
          } else if (name === 'data-model') {
            const kind = assertModel(local, value, tag, attrs.get('type') ?? '', attrs.has('multiple'), attrs.has('value'))
            const initial = local[value]
            if (tag === 'select') select = { value: String(initial), matched: false }
            else if (tag === 'textarea') text = String(initial)
            else if (kind === 'checkbox') initialAttribute(child, 'checked', Boolean(initial))
            else if (kind === 'radio') initialAttribute(child, 'checked', attrs.get('value') === initial)
            else initialAttribute(child, 'value', String(initial))
            if (inForm || attrs.has('form')) features?.add('modelReset')
          } else {
            assertKey(local, value)
            if (
              name === 'data-value' &&
              (rawTags.has(tag) || voidTags.has(tag) || child.childNodes.some((c) => 'tagName' in c))
            )
              throw new Error('data-value requires a text-only element')
            text ??= String(local[value])
          }
        }
      } catch (error) {
        // A composed document may contain many instances of the same
        // component. Only link to a source attribute if the match is unique.
        const value = attrs.get(attribute)!
        const matches = page ? [page.template, ...Object.values(page.components)]
          .flatMap((t) => stateBindings.get(t) ?? [])
          .filter((b) => b.tag === tag && b.key === attribute && (b.value === value || b.value === undefined)) : []
        const binding = matches.length === 1 && matches[0].value !== undefined ? matches[0] : undefined
        const where = binding?.location ?? generated(attribute)
        const message = (error as Error).message
        if (attribute === 'data-state') throw issue('INVALID_STATE', 'validate', message, {
          ...where, hint: 'Use a JSON object with string, boolean or number values, for example data-state=\'{"count":0}\'.',
        })
        if (!local) throw issue('MISSING_STATE', 'validate', message, {
          ...where, hint: `Define data-state on this element or its parent before using ${attribute}.`,
        })
        if (error instanceof StateError && error.diagnostic.code === 'UNKNOWN_STATE_KEY') {
          const key = attribute === 'data-on-click' ? value.trim().match(/^[\w$]+/)![0]
            : attribute === 'data-show' ? readCondition(value).key : value
          const candidate = suggest(key, Object.keys(local))
          const suggestion = attribute === 'data-on-click' && candidate ? value.replace(key, () => candidate) : candidate
          const target = binding?.showKey
          throw issue('UNKNOWN_STATE_KEY', 'validate', message, {
            ...(target ?? where), suggestion,
            edit: target && !target.origin && candidate ? { before: key, after: candidate } : undefined,
            hint: suggestion ? `Did you mean "${suggestion}"?` : 'Declare this key in the nearest data-state object.',
          })
        }
        if (attribute === 'data-show') throw issue('INVALID_SHOW', 'validate', message, {
          ...where, hint: showHint,
        })
        if (attribute === 'data-on-click') throw issue('INVALID_ACTION', 'validate', message, {
          ...where, hint: 'Use a supported state update such as count++, count = 0 or open = !open.',
        })
        if (attribute === 'data-model') throw issue('INVALID_MODEL', 'validate', message, {
          ...where, hint: 'Match the data-state value type to the form control.',
        })
        throw issue('INVALID_STATE_BINDING', 'validate', message, {
          ...where, hint: `Use a state key in ${attribute} on a text-only element such as <span>.`,
        })
      }
      if (text !== undefined) initialText(child, text)
      if (tag === 'option' && select) {
        // An option without a value uses its ASCII-whitespace-collapsed text.
        const value = attrs.get('value') ?? (text ?? textOf(child)).replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, '')
        const match = !select.matched && value === select.value
        initialAttribute(child, 'selected', match)
        if (match) select.matched = true
      }
      visit(child, link || tag === 'button' ? tag : interactive, local, inForm || tag === 'form', select)
    }
  }
  visit(root)
  if (doc && (page?.generator || page?.traceGenerator || motionHref)) {
    const { offset, tag, report } = generatorDecision(root, page?.generator)
    page?.traceGenerator?.(report('rendered'))
    if (offset !== undefined && (tag || motionHref)) edits.push({ start: offset, end: offset,
      text: tag + (motionHref ? `<link rel="stylesheet" href="${escape(motionHref)}">` : '') })
  }
  // Patch only the relevant spans. Serializing the parsed tree would
  // rewrite author HTML, and tree repair can change the order of nodes.
  if (!edits.length) return html
  let start = 0
  let result = ''
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    result += html.slice(start, edit.start) + edit.text
    start = edit.end
  }
  return result + html.slice(start)
}
