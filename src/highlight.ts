// A display lexer for examples, independent of validation and rendering.
// Tokens always contain the original spelling, including whitespace and entities.
type Kind = '' | 'comment' | 'keyword' | 'tag' | 'attr' | 'string' | 'number' | 'type'
  | 'function' | 'binding' | 'operator' | 'flag' | 'command'
type Token = { kind: Kind; text: string }
type Emit = (kind: Kind, text: string) => void

// Keep the HTML spelling of operators such as &lt;=. A string on the right
// is one opaque JSON literal, even if it contains markup or {{ braces }}.
const showPattern = /^(\s*)(?:(!)(\s*))?([a-zA-Z_$][\w$]*)(\s*)(?:(===|!==|(?:[<>]|&(?:[lg]t|[LG]T|#0*6[02]|#[xX]0*3[cCeE]);)=?)(\s*)([\s\S]*))?$/
const numberLiteral = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/

function condition(text: string, emit: Emit) {
  const quote = /^['"]/.test(text) ? text[0] : ''
  const end = quote && text.length > 1 && text.endsWith(quote) ? quote : ''
  const match = showPattern.exec(text.slice(quote.length, text.length - end.length))
  if (!match) return false
  const [, leading, negate, space, key, before, op, after, rhs] = match
  emit('string', quote)
  emit('', leading)
  if (negate) {
    emit('operator', negate)
    emit('', space)
  }
  emit('binding', key)
  emit('', before)
  if (op) {
    emit('operator', op)
    emit('', after)
    const value = rhs.trimEnd()
    const kind = numberLiteral.test(value) ? 'number'
      : /^(true|false)$/.test(value) ? 'keyword'
      : /^["&]/.test(value) ? 'string' : ''
    emit(kind, value)
    emit('', rhs.slice(value.length))
  }
  emit('string', end)
  return true
}

function attributeText(text: string, emit: Emit) {
  for (const part of text.split(/(\{\{[^{}]*\}\})/))
    emit(part.startsWith('{{') && part.endsWith('}}') ? 'binding' : 'string', part)
}

function directive(name: string, text: string, emit: Emit) {
  if (name === 'data-show') return condition(text, emit)
  if (name === 'data-each') {
    const loop = /^(["'])(\s*)([a-zA-Z_$][\w$]*)(\s+)of(\s+)([\w$.]+)(\s*)\1$/.exec(text)
    if (!loop) return false
    const [, quote, start, alias, before, after, path, end] = loop
    emit('string', quote + start)
    emit('binding', alias)
    emit('', before)
    emit('keyword', 'of')
    emit('', after)
    emit('binding', path)
    emit('string', end + quote)
    return true
  }
  if (name !== 'data-state') return false

  // Keep the original delimiters. A quoted JSON value may itself contain
  // bindings, numbers or words that would otherwise look like booleans.
  const state = /\\?&(?:quot|QUOT|#0*34|#[xX]0*22);|\\.|"|\b(?:true|false)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  let start = 0
  let quoted = false
  for (const { 0: part, index } of text.matchAll(state)) {
    if (part.startsWith('\\') || part === '"' && text.startsWith('"')) continue
    if (part === '"' || part.startsWith('&')) {
      quoted = !quoted
      if (quoted) {
        attributeText(text.slice(start, index), emit)
        start = index
      } else {
        const end = index + part.length
        if (/^\s*:/.test(text.slice(end))) emit('attr', text.slice(start, end))
        else attributeText(text.slice(start, end), emit)
        start = end
      }
    } else if (!quoted) {
      attributeText(text.slice(start, index), emit)
      emit(numberLiteral.test(part) ? 'number' : 'keyword', part)
      start = index + part.length
    }
  }
  attributeText(text.slice(start), emit)
  return true
}

function markup(source: string, emit: Emit) {
  // Sticky expressions allow a different grammar inside tags. Both include a
  // fallback so partial examples (even a lone '<') can never stall the scanner.
  const content = /<!--[\s\S]*?(?:-->|$)|<!doctype\b[^>]*>?|<\/?[a-z][\w:.-]*|\{\{[^{}]*\}\}|[^<{]+|[<{]/iy
  const tag = /\s+|\/?>|=|"[^"]*"?|'[^']*'?|\{\{[^{}]*\}\}|[^\s"'=<>/]+|./y
  let inside = false
  let value = false
  let attribute = ''
  for (let i = 0; i < source.length;) {
    const pattern = inside ? tag : content
    pattern.lastIndex = i
    const text = pattern.exec(source)![0]
    i += text.length
    if (!inside) {
      if (text.startsWith('<!--')) emit('comment', text)
      else if (text.startsWith('<!')) emit('keyword', text)
      else if (text.startsWith('<') && text.length > 1) {
        const offset = text[1] === '/' ? 2 : 1
        emit('operator', text.slice(0, offset))
        emit('tag', text.slice(offset))
        inside = true
      } else emit(text.startsWith('{{') ? 'binding' : '', text)
    } else if (text === '>' || text === '/>') {
      emit('operator', text)
      inside = value = false
      attribute = ''
    } else if (text === '=') {
      emit('operator', text)
      value = true
    } else if (/^\s/.test(text)) emit('', text)
    else if (value) {
      if (!directive(attribute, text, emit)) attributeText(text, emit)
      value = false
      attribute = ''
    } else {
      attribute = text
      emit('attr', text)
    }
  }
}

const words = new Set(('as async await break case catch class const continue default delete do else enum export extends '
  + 'false finally for from function if implements import in instanceof interface let new null of readonly return satisfies '
  + 'switch this throw true try type typeof undefined var while yield').split(' '))
const commands = new Set('npm npx pnpm yarn bun bunx node deno cd curl kiem'.split(' '))
const subcommands = new Set('add build check ci create dev doctor inspect install make preview routes run task test why'.split(' '))

// Strings and comments are opaque. Missing closing delimiters consume the rest
// of the example rather than interpreting their contents as executable code.
const script = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|\x60(?:\\[\s\S]|[^\x60\\])*\x60?|[a-z_$][\w$]*|\d+(?:\.\d+)?(?:e[+-]?\d+)?|[=!?&|+*<>%-]+/gi
const shell = /#[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"?|'[^']*'?|[^\s"'|;&=]+|[|;&=]+/g
const css = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|@[\w-]+|#[\w-]+|-?\d+(?:\.\d+)?[a-z%]*|\.?[-a-z_][\w-]*/gi

function classify(text: string, next: string, language: string): Kind {
  if (/^["'\x60]/.test(text)) return language === 'json' && next === ':' ? 'attr' : 'string'
  if (language === 'shell') {
    if (text.startsWith('#')) return 'comment'
    if (text.startsWith('-')) return 'flag'
    if (commands.has(text)) return 'command'
    if (subcommands.has(text) || /^(true|false)$/.test(text)) return 'keyword'
    if (/^\d+(?:k?i?b|mib|mb)?$/i.test(text)) return 'number'
    return /^[|;&=]/.test(text) ? 'operator' : ''
  }
  if (text.startsWith('/')) return 'comment'
  if (language === 'css') {
    if (text.startsWith('@')) return 'keyword'
    if (/^(?:-?\d|#[0-9a-f]{3,8}$)/i.test(text)) return 'number'
    if (next === '(') return 'function'
    if (next === ':' || text.startsWith('--')) return 'attr'
    return next === '{' || /^[.#]/.test(text) ? 'tag' : ''
  }
  if (/^\d/.test(text)) return 'number'
  if (words.has(text)) return 'keyword'
  if (/^[A-Z]|^(?:string|number|boolean|unknown|any|void|never|object)$/.test(text)) return 'type'
  if (/^[a-z_$]/i.test(text)) return next === '(' ? 'function' : next === ':' ? 'attr' : ''
  return 'operator'
}

/** Split a code example into display tokens. Concatenating their text preserves the exact input. */
export function tokenize(source: string, language: string): Token[] {
  const tokens: Token[] = []
  const emit: Emit = (kind, text) => {
    if (!text) return
    const last = tokens.at(-1)
    if (!kind && last?.kind === '') last.text += text
    else tokens.push({ kind, text })
  }
  if (language === 'kiem' || language === 'html') markup(source, emit)
  else {
    const pattern = language === 'shell' ? shell : language === 'css' ? css
      : ['js', 'ts', 'json'].includes(language) ? script : undefined
    let offset = 0
    if (pattern) for (const match of source.matchAll(pattern)) {
      emit('', source.slice(offset, match.index))
      offset = match.index + match[0].length
      let next = offset
      while (next < source.length && /\s/.test(source[next])) next++
      emit(classify(match[0], source[next], language), match[0])
    }
    emit('', source.slice(offset))
  }
  return tokens
}
