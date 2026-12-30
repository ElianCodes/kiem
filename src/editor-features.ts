import { bindingType, fieldsFor, rootFields, type ContentTemplate } from './content-bindings.js'
import { assertModel, parseState, type State } from './client.js'
import { acceptsMotionPreset, motionDescriptions } from './motion-descriptions.js'

type Components = ReadonlyMap<string, string>
type Item = { label: string; kind: number; detail: string; insertText?: string; insertTextFormat?: number }
type Tag = { name: string; attrs: Map<string, string>; eachAt?: number; stateAt?: number }
type Cursor = {
  kind: 'open' | 'close' | 'attr' | 'value' | 'text'
  stack: Tag[]
  name: string
  prefix: string
  quote?: string
}

const voids = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
const tags = ('html head title meta link style script body header nav main section article aside footer address '
  + 'div span h1 h2 h3 h4 h5 h6 p a strong em small br hr ul ol li dl dt dd figure figcaption picture source img '
  + 'video audio pre code blockquote time table thead tbody tr th td form fieldset legend label input textarea '
  + 'select option button output details summary dialog template slot').split(' ')
const attributes = new Map([
  ['a', 'href target rel download'], ['img', 'src alt width height loading'], ['form', 'method action'],
  ['button', 'type name value disabled'], ['input', 'type name value placeholder checked required disabled'],
  ['textarea', 'name placeholder rows required disabled'], ['label', 'for'], ['select', 'name multiple required disabled'],
  ['option', 'value selected disabled'], ['script', 'src type defer'], ['link', 'rel href'],
  ['template', 'slot'], ['slot', 'name'],
])
const directives = new Map([
  ['data-each', 'Repeat this element for each item in an array. Use `data-each="post of posts"` and `{{ post.title }}` inside.'],
  ['data-if', 'Render this element only when the property is truthy. Kiem checks it before reading other bindings.'],
  ['data-markdown', 'Render trusted Markdown from a static loader. Enable Markdown and return markdown(source) from load({ markdown }).'],
  ['data-json', 'Serialize a plain object or array in an inline application/json or application/ld+json script.'],
  ['data-text', 'Replace the contents of this element with escaped text from a property path.'],
  ['data-bind-', 'Bind a property path to an attribute or component prop. For example, `data-bind-href="post.url"`.'],
  ['data-state', 'Start a local browser scope with a JSON object of strings, numbers and booleans.'],
  ['data-value', 'Show a state key as live text in a text-only element.'],
  ['data-show', 'Show an element when a local key is truthy (`open`), falsy (`!open`), or matches a comparison such as `count >= 2` or `name !== ""`. Compare one key with a JSON literal of the same type.'],
  ['data-model', 'Sync a form control with a local state key of the matching type.'],
  ['data-on-click', 'Update local state on click. Use one action such as `count++` or `open = !open`.'],
  ['data-syntax', 'Highlight code at render time. Choose a language such as kiem, ts or html.'],
])

// Walk only as far as the cursor's tag. Unlike a compiler, the editor needs
// to keep the current scope even with an unfinished name, quote or closing tag.
function locate(text: string, offset: number): Cursor | undefined {
  if (offset < 0 || offset > text.length) return
  const stack: Tag[] = []
  const markup = /<!--[\s\S]*?(?:-->|$)|<![^>]*>?|<(\/?)([a-z][\w:.-]*)?/gi
  const attr = /\s+|\/?>|([^\s"'=<>/]+)(?:(\s*=\s*)(?:"([^"]*)"?|'([^']*)'?|([^\s"'<>]*)))?|./y
  for (;;) {
    const from = markup.lastIndex
    const token = markup.exec(text)
    if (!token || token.index >= offset)
      return { kind: 'text', stack, name: '', prefix: text.slice(from, offset) }
    if (token[0].startsWith('<!')) {
      if (offset < markup.lastIndex || (offset === markup.lastIndex && !token[0].endsWith('>'))) return
      continue
    }
    const closing = !!token[1]
    const name = token[2] ?? ''
    if (offset <= markup.lastIndex)
      return { kind: closing ? 'close' : 'open', stack, name, prefix: text.slice(token.index + 1 + token[1].length, offset) }
    if (!name) continue
    const attrs = new Map<string, string>()
    let active: Cursor | undefined
    let eachAt: number | undefined
    let stateAt: number | undefined
    let closed = false
    attr.lastIndex = markup.lastIndex
    while (attr.lastIndex < text.length && text[attr.lastIndex] !== '<') {
      const part = attr.exec(text)!
      if (part[0] === '>' || part[0] === '/>') { closed = true; break }
      if (!part[1]) continue
      const key = part[1].toLowerCase()
      const value = part[3] ?? part[4] ?? part[5] ?? ''
      const valueStart = part.index + key.length + (part[2]?.length ?? 0) + Number(part[5] === undefined)
      if (offset >= part.index && offset <= part.index + key.length) {
        active = { kind: 'attr', stack, name: key, prefix: text.slice(part.index, offset) }
      } else {
        attrs.set(key, value)
        if (key === 'data-each') eachAt = valueStart
        if (key === 'data-state') stateAt = valueStart
        if (part[2] && offset >= valueStart && offset <= valueStart + value.length)
          active = { kind: 'value', stack, name: key, prefix: text.slice(valueStart, offset), quote: text[valueStart - 1] }
      }
    }
    const end = markup.lastIndex = attr.lastIndex
    if (offset < end || (offset === end && !closed)) {
      if (closing) return
      stack.push({ name, attrs, eachAt, stateAt })
      if (active) return active
      if (/\s/.test(text[offset - 1])) return { kind: 'attr', stack, name: '', prefix: '' }
      return
    }
    if (closing) {
      const index = stack.findLastIndex(t => t.name === name)
      if (index >= 0) stack.length = index
    } else if (!voids.has(name) && text[end - 2] !== '/') {
      stack.push({ name, attrs, eachAt, stateAt })
      if (/^(script|style|iframe|xmp|noembed|noframes|noscript)$/.test(name)) {
        const close = new RegExp('</' + name + '\\s*>', 'ig')
        close.lastIndex = end
        const match = close.exec(text)
        if (!match || match.index >= offset) return
        markup.lastIndex = match.index
      }
    }
  }
}

function description(name: string) {
  return directives.get(name.startsWith('data-bind-') ? 'data-bind-' : name)
}

const motionPresets = Object.entries(motionDescriptions).map(([key, detail]) => {
  const [kind, value] = key.split(':')
  return { kind, name: 'data-' + kind, value, detail }
})
const motionNames = new Set(motionPresets.map(preset => preset.name))

function motionOptions({ name, attrs }: Tag, editing?: string) {
  if (/^[A-Z]/.test(name) || ['slot', 'template', 'head', 'title', 'meta', 'link', 'script', 'style', 'source'].includes(name))
    return []
  const popover = attrs.has('popover') && !attrs.has('data-bind-popover') && !attrs.get('popover')?.includes('{{')
  // Placement and an animation can share an element. While completing a
  // preset value, ignore its own attribute when checking for another effect.
  const animated = [...motionNames].some(key => key !== 'data-place' &&
    ((key !== editing && attrs.has(key)) || attrs.has('data-bind-' + key)))
  return motionPresets.filter(preset => {
    if (preset.kind === 'place' ? attrs.has('data-bind-data-place') : animated) return false
    return acceptsMotionPreset(preset.kind, preset.value, name, popover)
  })
}

function attributeItems(tag: Tag, motion: boolean): Item[] {
  const { name, attrs } = tag
  const component = /^[A-Z]/.test(name)
  const html = ('id class title hidden role aria-label ' + (attributes.get(name) ?? '')).trim().split(' ')
  const keys = ['data-each', 'data-if', 'data-bind-']
  if (component) keys.push('data-bind-item')
  else {
    if (!voids.has(name) && !['script', 'style'].includes(name)) {
      if (!attrs.has('data-markdown')) keys.push('data-text')
      if (!attrs.has('data-text') && !['slot', 'title', 'textarea'].includes(name)) keys.push('data-markdown')
      keys.push('data-value')
    }
    if (['input', 'textarea', 'select'].includes(name)) keys.push('data-model')
    if (name === 'code') keys.push('data-syntax')
    if (name === 'script' && /^application\/(?:ld\+)?json$/i.test(attrs.get('type')?.trim() ?? '')
      && !attrs.has('src') && !attrs.has('data-bind-src') && !attrs.has('data-bind-type')) keys.push('data-json')
    keys.push('data-state', 'data-show', 'data-on-click', ...html.map(k => 'data-bind-' + k))
  }
  const items = [...keys, ...html].filter(key => !attrs.has(key)).map(label => ({
    label, kind: 10, detail: description(label) ?? (component ? 'Component prop' : 'HTML attribute'),
  }))
  if (motion) {
    const presets = motionOptions(tag)
    for (const label of new Set(presets.map(p => p.name))) {
      if (attrs.has(label)) continue
      const values = presets.filter(p => p.name === label).map(p => p.value)
      items.push({ label, kind: 10, detail: 'Experimental Motion · ' + values.join(' or ') })
    }
  }
  return items
}

const stateAttributes = new Set(['data-value', 'data-model', 'data-show', 'data-on-click'])
const quoteEntity = /&(?:quot|#0*34|#x0*22);/gi

function localState(stack: Tag[]) {
  const scope = stack.findLast(t => t.attrs.has('data-state') || t.attrs.has('data-bind-data-state'))
  const raw = scope?.attrs.get('data-state')
  if (!raw || scope?.stateAt === undefined || scope.attrs.has('data-bind-data-state') || raw.includes('{{')) return
  const literal = raw.replace(quoteEntity, '"')
  try {
    return { state: parseState(literal), at: scope.stateAt, literal, raw }
  } catch { return } // The nearest state may still be under construction.
}

// Comparisons require one literal of the key's own type. Keep suggestions
// useful while typing a partial operator, before the condition can be parsed.
const equality = ['===', '!==']
const numeric = [...equality, '<', '<=', '>', '>=']
function operators(value: State[string]) {
  return typeof value === 'number' ? numeric : equality
}

function showItems(state: State, prefix: string, quote?: string): Item[] {
  const match = /^\s*([a-zA-Z_$][\w$]*)(\s*)([<>=!]*)(\s*)(\w*)$/.exec(prefix)
  if (!match || !Object.hasOwn(state, match[1])) return []
  const [, key, space, op, gap, partial] = match
  const value = state[key]
  const choices = operators(value)
  if ((space || op) && !gap && !partial)
    return choices.filter(label => label.startsWith(op)).map(label => ({
      label, kind: 24, detail: 'Compare ' + key + ' with a JSON ' + typeof value,
    }))
  if (!gap || !choices.includes(op)) return []
  const values = typeof value === 'boolean' ? ['true', 'false'] : typeof value === 'number' ? ['0'] : ['""']
  return values.filter(label => label.startsWith(partial)).map(label => ({
    label, kind: 12, detail: 'JSON ' + typeof value,
    ...(label === '""' && quote === '"' && { insertText: '&quot;&quot;' }),
  }))
}

function bindingItems({ kind, stack, name, prefix, quote }: Cursor, model?: ContentTemplate): Item[] {
  const expr = prefix.match(/\{\{\s*([\w$.]*)$/)
  const current = stack.at(-1)
  if (!expr && kind === 'value' && current && stateAttributes.has(name)) {
    const local = localState(stack)
    if (!local) return []
    const { state } = local
    const typed = name === 'data-show' ? prefix.replace(/^\s*!?\s*/, '') : prefix.trimStart()
    if (!/^[\w$]*$/.test(typed)) return name === 'data-show' ? showItems(state, prefix, quote) : []
    const { attrs } = current
    return Object.keys(state).filter(key => {
      if (!key.startsWith(typed)) return false
      if (name === 'data-model') {
        try {
          assertModel(state, key, current.name, attrs.get('type') ?? '', attrs.has('multiple'), attrs.has('value'))
        } catch { return false }
      }
      return true
    }).map(label => ({ label, kind: 6, detail: 'Local data-state key (' + typeof state[label] + ')' }))
  }
  if (!expr && !(name.startsWith('data-bind-') || name === 'data-if' || name === 'data-text' || name === 'data-markdown' || name === 'data-json' || name === 'data-each')) return []
  const typed = expr?.[1] ?? (name === 'data-each' ? prefix.match(/^\s*[\w$]+\s+of\s+([\w$.]*)$/)?.[1] : prefix.trimStart())
  if (typed === undefined) return []
  const names = new Map([['props', 'Properties passed into a component or layout']])
  const scope = model && { ...rootFields(model) }
  const describe = (type: string) => type + ' · ' + model!.owner + ' · static · ' + model!.source
  if (scope) for (const [name, type] of Object.entries(scope)) names.set(name, describe(type))
  for (const tag of stack) {
    if (tag === current && name === 'data-each') continue
    const loop = tag.attrs.get('data-each')?.match(/^\s*([a-zA-Z_$][\w$]*)\s+of\s+([\w$.]+)\s*$/)
    if (loop) {
      names.set(loop[1], 'Current data-each item from ' + loop[2])
      if (scope) scope[loop[1]] = bindingType(scope, [...loop[2].split('.'), '[]']) ?? 'unknown'
    }
  }
  if (scope && typed.includes('.')) {
    const path = typed.split('.')
    const prefix = path.pop()!
    const fields = fieldsFor(bindingType(scope, path) ?? '')
    return Object.entries(fields ?? {}).filter(([key]) => key.startsWith(prefix))
      .map(([label, type]) => ({ label, detail: describe(type), kind: 5 }))
  }
  return [...names].filter(([key]) => key.startsWith(typed)).map(([label, detail]) => ({ label, detail, kind: 6 }))
}

function category(path: string) {
  return path.includes('/layouts/') ? 'Kiem layout' : 'Kiem component'
}

export function completions(text: string, offset: number, components: Components, motion = false, model?: ContentTemplate): Item[] {
  const cursor = locate(text, offset)
  if (!cursor) return []
  const { kind, stack, prefix } = cursor
  if (motion && kind === 'value') {
    if (cursor.name.startsWith('data-bind-') && motionNames.has(cursor.name.slice(10))) return []
    if (motionNames.has(cursor.name))
      return motionOptions(stack.at(-1)!, cursor.name)
        .filter(p => p.name === cursor.name && p.value.startsWith(prefix))
        .map(p => ({ label: p.value, kind: 12, detail: p.detail }))
  }
  if (kind === 'value' || kind === 'text') return bindingItems(cursor, model)
  if (kind === 'attr') return attributeItems(stack.at(-1)!, motion).filter(item => item.label.startsWith(prefix.toLowerCase()))
  const names = kind === 'close' && stack.length ? [stack.at(-1)!.name] : [...components.keys(), ...tags]
  return names.filter(name => name.startsWith(prefix)).map(label => {
    const path = components.get(label)
    return path ? { label, kind: 7, detail: category(path) + ' · ' + path } : { label, kind: 10, detail: 'HTML element' }
  })
}

// Scan complete JSON strings so a key-like substring inside a value can never
// become a definition. JSON.parse uses the last occurrence of a repeated key.
function declaration(local: NonNullable<ReturnType<typeof localState>>, key: string) {
  let target
  for (const token of local.literal.matchAll(/"(?:\\.|[^"\\])*"/g)) {
    const end = token.index + token[0].length
    if (/^\s*:/.test(local.literal.slice(end)) && JSON.parse(token[0]) === key)
      target = { start: token.index + 1, end: end - 1 }
  }
  if (!target) return
  // Translate decoded JSON quote positions back to UTF-16 document offsets.
  const source = (index: number) => {
    let offset = index
    if (local.raw !== local.literal) {
      for (const token of local.raw.matchAll(quoteEntity)) {
        if (token.index >= offset) break
        offset += token[0].length - 1
      }
    }
    return local.at + offset
  }
  return { start: source(target.start), end: source(target.end) }
}

export function stateReference(text: string, offset: number) {
  const cursor = locate(text, offset)
  if (cursor?.kind !== 'value' || !stateAttributes.has(cursor.name)) return
  const { stack, prefix, name } = cursor
  const value = stack.at(-1)!.attrs.get(name)!
  const match = /^\s*(!?)\s*([a-zA-Z_$][\w$]*)/.exec(value)
  if (!match || (match[1] && name !== 'data-show')) return
  const key = match[2]
  const start = offset - prefix.length + match[0].length - key.length
  const end = start + key.length
  if (offset < start || offset > end || (offset === end && /[<>=!]/.test(text[offset]))) return
  const local = localState(stack)
  if (!local || !Object.hasOwn(local.state, key)) return
  const initial = local.state[key]
  let title = '`' + key + '`\n\nLocal data-state key (' + typeof initial + ')'
  if (name === 'data-show')
    title += '. Use `' + key + '` or `!' + key + '`, or compare with a JSON ' + typeof initial
      + ' using ' + operators(initial).map(op => '`' + op + '`').join(', ') + '.'
  return { key, start, end, title, declaration: declaration(local, key) }
}

export function hover(text: string, offset: number, components: Components, motion = false): string | undefined {
  const cursor = locate(text, offset)
  if (!cursor) return
  const { kind, name } = cursor
  if (motion && (kind === 'attr' || kind === 'value') && motionNames.has(name)) {
    const tag = cursor.stack.at(-1)!
    const presets = motionOptions(tag, name).filter(p => p.name === name && (kind === 'attr' || p.value === tag.attrs.get(name)))
    if (!presets.length) return
    return presets.map(p => '`' + name + '="' + p.value + '"` ' + p.detail).join('\n\n')
  }
  if (kind === 'open' || kind === 'close') {
    const path = components.get(name)
    if (path) return '**' + category(path) + ' `<' + name + '>`**\n\n`' + path + '`'
    if (name === 'slot') return '`<slot />` renders the caller’s content. Add `name="heading"` for a named slot.'
  } else if (kind === 'attr') {
    const help = description(name)
    if (help) return '`' + name + '`\n\n' + help
    if (name === 'slot') return 'Supply a named slot with `<template slot="heading">…</template>`.'
  } else {
    if (name === 'data-show') {
      const ref = stateReference(text, offset)
      if (ref) return ref.title
      const value = cursor.stack.at(-1)!.attrs.get(name)!
      const negation = /^\s*!/.exec(value)
      if (negation && cursor.prefix.length === negation[0].length - 1)
        return '`!` shows the element when the local state key is falsy.'
      const comparison = /^\s*([a-zA-Z_$][\w$]*)\s*([<>=!]+)/.exec(value)
      if (!comparison) return
      const [, key, op] = comparison
      const local = localState(cursor.stack)
      if (cursor.prefix.length < comparison[0].length - op.length || cursor.prefix.length > comparison[0].length
        || !local || !Object.hasOwn(local.state, key) || !operators(local.state[key]).includes(op)) return
      return '`' + op + '` compares `' + key + '` with a JSON ' + typeof local.state[key] + ' literal.'
    }
    const word = (cursor.prefix.match(/[\w$]*$/)?.[0] ?? '') + text.slice(offset).match(/^[\w$]*/)![0]
    const item = bindingItems(cursor).find(i => i.label === word)
    if (item) return '`' + word + '`\n\n' + item.detail
  }
}

export function definition(text: string, offset: number, components: Components): string | undefined {
  const cursor = locate(text, offset)
  if (cursor?.kind === 'open' || cursor?.kind === 'close') return components.get(cursor.name)
}

export interface BindingReference {
  start: number
  end: number
  label: string
  declaration?: { start: number; end: number; name: string; collection: string }
  path: string[]
}

// The collection expression is evaluated outside its own loop. Walk outwards
// so "post of post.children" uses the parent post when resolving children.
export function bindingReference(text: string, offset: number): BindingReference | undefined {
  const cursor = locate(text, offset)
  if (!cursor || (cursor.kind !== 'text' && cursor.kind !== 'value')) return
  const { stack, prefix, name } = cursor
  const left = prefix.match(/[\w$.]*$/)![0]
  const right = text.slice(offset).match(/^[\w$.]*/)![0]
  const path = left + right
  if (!/^[a-zA-Z_$][\w$]*(?:\.[\w$]+)*$/.test(path)) return
  const before = prefix.slice(0, prefix.length - left.length)
  const expression = /\{\{\s*$/.test(before)
  const each = !expression && name === 'data-each'
  if (each) {
    if (!/^\s*(?:[\w$]+\s+of\s+)?$/.test(before)) return
    if (!before.trim() && !/^\s+of\s+/.test(text.slice(offset + right.length))) return
  } else if (!expression && !(name.startsWith('data-bind-') || name === 'data-if' || name === 'data-text' || name === 'data-markdown' || name === 'data-json')) return

  const start = offset - left.length + left.lastIndexOf('.') + 1
  const end = offset + right.split('.')[0].length
  const label = text.slice(start, end)
  const ref: BindingReference = { start, end, label, path: path.split('.').slice(0, left.split('.').length) }
  for (let i = stack.length - 1; i >= 0; i--) {
    const tag = stack[i]
    if (tag.eachAt === undefined) continue
    const loop = tag.attrs.get('data-each')?.match(/^(\s*)([a-zA-Z_$][\w$]*)\s+of\s+([\w$.]+)\s*$/)
    if (!loop || (each && i === stack.length - 1 && before.trim())) continue
    const [, space, variable, collection] = loop
    if (variable !== ref.path[0]) continue
    const at = tag.eachAt + space.length
    ref.declaration ??= { name: variable, collection, start: at, end: at + variable.length }
    ref.path = [...collection.split('.'), '[]', ...ref.path.slice(1)]
  }
  return ref
}
