import {
  Tokenizer,
  TokenizerMode,
  parse,
  parseFragment,
  type DefaultTreeAdapterTypes as DOM,
  type Token,
} from 'parse5'
import { parseAction, parseState, assertKey, assertModel, type State } from './client.js'

type Data = Record<string, unknown>
type Expression = { path: string; line?: number }
type Text = Array<string | Expression>
type Attribute = { name: string; value: Text; bind: boolean }
type Element = {
  tag: string
  line: number
  component: boolean
  end: string
  attrs: Attribute[]
  children: Part[]
  each?: { alias: string; path: string }
  when?: string
  text?: string
}
type Part = string | Expression | Element

/** A tree of data, never executable code. Safe to persist in a server build. */
export interface Template {
  file: string
  components: string[]
  interactive: boolean
  body: Part[]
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

function pathOf(source: string, at: string): string {
  const path = source.trim()
  if (!path.split('.').every((key) => identifier.test(key) && !forbidden.has(key))) {
    throw new Error(`${at}: expected a property path, got "${source}"`)
  }
  return path
}

function parts(source: string, at: string): Text {
  if (!source.includes('{{')) return [source]
  const out: Text = []
  let offset = 0
  for (const match of source.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
    if (match.index > offset) out.push(source.slice(offset, match.index))
    out.push({ path: pathOf(match[1], at) })
    offset = match.index + match[0].length
  }
  const tail = source.slice(offset)
  if (tail.includes('{{')) throw new Error(`${at}: unterminated interpolation`)
  if (tail) out.push(tail)
  return out
}

/** Read HTML tokens before browser tree repair so PascalCase and self-closing components survive. */
export function compile(source: string, file: string): Template {
  const body: Part[] = []
  const stack: Array<{ node: Element; start: number }> = []
  const components = new Set<string>()
  let interactive = false
  let offset = 0
  const children = () => stack.at(-1)?.node.children ?? body
  // Keep contiguous static subtrees as original HTML. The renderer can copy
  // them without traversing each tag or allocating an attributes object.
  const close = (node: Element, start: number) => {
    if (node.component || node.tag === 'slot' || node.each || node.when || node.text) return
    if (!node.children.every((c) => typeof c === 'string')) return
    if (node.attrs.some((a) => a.value.some((v) => typeof v !== 'string'))) return
    const siblings = children()
    siblings[siblings.length - 1] = source.slice(start, offset)
  }
  const before = (token: Token.Token) => {
    const { startOffset, endOffset, startLine } = token.location!
    const text = source.slice(offset, startOffset)
    if (text) {
      if (rawTags.has(stack.at(-1)?.node.tag ?? '')) children().push(text)
      else {
        const values = parts(text, `${file}:${startLine}`)
        for (const value of values) {
          if (typeof value !== 'string') value.line = startLine
          children().push(value)
        }
      }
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
      onDoctype: literal,
      onParseError(error) {
        throw new Error(`${file}:${error.startLine}: ${error.code}`)
      },
      onStartTag(token) {
        before(token)
        const { tagName: name, selfClosing } = token
        const { startOffset, startLine: line, attrs } = token.location!
        const at = `${file}:${line}`
        const tag = source.slice(startOffset + 1, startOffset + 1 + name.length)
        const component = /^[A-Z][A-Za-z0-9_]*$/.test(tag)
        if (component) components.add(tag)
        const element: Element = {
          tag,
          line,
          component,
          end: selfClosing || (!component && voidTags.has(name)) ? '' : `</${tag}>`,
          attrs: [],
          children: [],
        }
        for (const attr of token.attrs) {
          const { name: key, value } = attr
          if (key === 'data-each') {
            const match = /^(\S+)\s+of\s+(\S+)$/.exec(value.trim())
            if (!match || !identifier.test(match[1]) || forbidden.has(match[1]))
              throw new Error(`${at}: expected data-each="item of items"`)
            element.each = { alias: match[1], path: pathOf(match[2], at) }
          } else if (key === 'data-if') element.when = pathOf(value, at)
          else if (key === 'data-text') {
            if (rawTags.has(name) || voidTags.has(name) || component)
              throw new Error(`${at}: data-text is not supported on <${tag}>`)
            element.text = pathOf(value, at)
          } else {
            const bind = key.startsWith('data-bind-')
            const start = attrs![key].startOffset
            const spelling = source.slice(start, start + key.length)
            const target = bind ? spelling.slice(10) : spelling
            if (bind && !/^[a-zA-Z_][\w:.-]*$/.test(target))
              throw new Error(`${at}: invalid binding target "${target}"`)
            if (clientAttrs.has(target.toLowerCase())) interactive = true
            element.attrs.push({
              name: target,
              bind,
              value: bind ? [{ path: pathOf(value, at) }] : parts(value, at),
            })
          }
        }
        children().push(element)
        if (!element.end) {
          if (selfClosing && !component && name !== 'slot' && !voidTags.has(name)) element.end = '/'
          close(element, startOffset)
          return
        }
        stack.push({ node: element, start: startOffset })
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
          throw new Error(`${file}:${token.location!.startLine}: ${expected}unexpected </${token.tagName}>`)
        }
        close(top.node, top.start)
      },
      onEof(token) {
        before(token)
        const node = stack.at(-1)?.node
        if (node) throw new Error(`${file}:${node.line}: unclosed <${node.tag}>`)
      },
    },
  )
  tokenizer.write(source, true)
  return { file, body, components: [...components], interactive }
}

function lookup(data: Data, path: string, at: string, optional = false): unknown {
  let obj: unknown = data
  const keys = path.split('.')
  for (const [i, key] of keys.entries()) {
    if (obj == null || !Object.hasOwn(obj, key) || forbidden.has(key)) {
      if (optional && i === keys.length - 1 && obj != null) return undefined
      throw new Error(`${at}: unknown property "${path}"`)
    }
    obj = (obj as Data)[key]
  }
  return obj
}

function escape(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function safeAttribute(name: string, value: unknown, at: string) {
  if (/^(on|style$|srcdoc$|srcset$|imagesrcset$|ping$)/.test(name))
    throw new Error(`${at}: unsafe dynamic attribute "${name}"`)
  if (/^(href|xlink:href|src|action|formaction|poster|cite|data|background)$/.test(name)) {
    const url = String(value).replace(/[\x00-\x20]/g, '')
    if (/^[a-z][a-z\d+.\-]*:/i.test(url) && !/^(?:https?|mailto|tel):/i.test(url))
      throw new Error(`${at}: unsafe URL in ${name}`)
  }
}

function attributes(node: Element, data: Data, at: string) {
  const values: Data = Object.create(null)
  const bound = new Set(node.attrs.filter((attr) => attr.bind).map((attr) => attr.name.toLowerCase()))
  for (const { name, value, bind } of node.attrs) {
    const key = name.toLowerCase()
    if (!bind && bound.has(key)) continue
    const resolved = value.map((v) => (typeof v === 'string' ? v : lookup(data, v.path, at)))
    const result = resolved.length === 1 ? resolved[0] : resolved.join('')
    if (!node.component && value.some((part) => typeof part !== 'string')) safeAttribute(key, result, at)
    values[name] = result
  }
  return values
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

export type ClientTrace = Map<string, string[]>

export function render(
  template: Template,
  data: Data,
  components: Record<string, Template> = {},
  trace?: ClientTrace,
): string {
  function expand(t: Template, scope: Data, stack: string[], slot?: () => string): string {
    // Record one path per source, only for components we actually expand.
    if (trace && t.interactive && !trace.has(t.file)) {
      trace.set(t.file, [template.file, ...stack.map((name) => components[name].file)])
    }
    function block(nodes: Part[], locals: Data): string {
      let html = ''
      for (const node of nodes) {
        if (typeof node === 'string') html += node
        else if ('path' in node) html += escape(lookup(locals, node.path, `${t.file}:${node.line}`))
        else {
          const at = `${t.file}:${node.line}`
          if (node.each) {
            const { path, alias } = node.each
            const items = lookup(locals, path, at)
            if (!Array.isArray(items)) throw new Error(`${at}: "${path}" must be an array`)
            for (const item of items) html += element(node, { ...locals, [alias]: item }, at)
          } else html += element(node, locals, at)
        }
      }
      return html
    }
    function element(node: Element, locals: Data, at: string): string {
      if (node.when && !lookup(locals, node.when, at, true)) return ''
      if (node.tag === 'slot' && stack.length) return slot ? slot() : block(node.children, locals)
      const props = attributes(node, locals, at)
      if (node.component) {
        if (!Object.hasOwn(components, node.tag)) throw new Error(`${at}: unknown component <${node.tag}>`)
        if (stack.includes(node.tag)) throw new Error(`${at}: component cycle via <${node.tag}>`)
        const children = node.children.length ? () => block(node.children, locals) : undefined
        return expand(components[node.tag], { props }, [...stack, node.tag], children)
      }
      const start = `<${node.tag}${attrString(props)}`
      if (node.end === '/') return start + '/>'
      const content = node.text ? escape(lookup(locals, node.text, at)) : block(node.children, locals)
      return start + '>' + content + node.end
    }
    return block(t.body, scope)
  }
  return expand(template, data, [])
}

/** Check the composed document, including nested components, after rendering. */
export function validate(html: string, file: string): void {
  const doc = /^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\b|<html\b)/i.test(html)
  const root = (doc ? parse : parseFragment)(html, {
    sourceCodeLocationInfo: true,
    onParseError(err) {
      throw new Error(`${file}:${err.startLine}: ${err.code}`)
    },
  })
  const ids = new Set<string>()
  function visit(parent: DOM.ParentNode, interactive?: string, state?: State) {
    for (const child of parent.childNodes) {
      if (!('tagName' in child)) continue
      const tag = child.tagName
      const attrs = new Map(child.attrs.map((a) => [a.name, a.value]))
      const at = `${file}:${child.sourceCodeLocation?.startLine ?? 1}`
      const id = attrs.get('id')
      if (id !== undefined) {
        if (!id || /\s/.test(id)) throw new Error(`${at}: invalid id "${id}"`)
        if (ids.has(id)) throw new Error(`${at}: duplicate id "${id}"`)
        ids.add(id)
      }
      const link = tag === 'a'
      // The HTML parser implicitly closes the first node in nested anchors/buttons.
      if (
        (link || tag === 'button') &&
        !child.sourceCodeLocation?.endTag &&
        child.namespaceURI === 'http://www.w3.org/1999/xhtml'
      )
        throw new Error(`${at}: unclosed or nested <${tag}>`)
      const control =
        link ||
        ['button', 'details', 'select', 'textarea', 'label', 'iframe'].includes(tag) ||
        (tag === 'input' && attrs.get('type') !== 'hidden')
      if (interactive && (control || attrs.has('tabindex')))
        throw new Error(`${at}: <${tag}> cannot be inside <${interactive}>`)
      let local = state
      try {
        if (attrs.has('data-state')) local = parseState(attrs.get('data-state')!)
        for (const [name, value] of attrs) {
          if (!clientAttrs.has(name) || name === 'data-state') continue
          if (!local) throw new Error(`${name} requires data-state`)
          if (name === 'data-on-click') parseAction(local, value)
          else if (name === 'data-model') assertModel(local, value, tag, attrs.get('type') ?? '')
          else {
            assertKey(local, value)
            if (
              name === 'data-value' &&
              (rawTags.has(tag) || voidTags.has(tag) || child.childNodes.some((c) => 'tagName' in c))
            )
              throw new Error('data-value requires a text-only element')
          }
        }
      } catch (error) {
        throw new Error(`${at}: ${(error as Error).message}`)
      }
      visit(child, link || tag === 'button' ? tag : interactive, local)
    }
  }
  visit(root)
}
