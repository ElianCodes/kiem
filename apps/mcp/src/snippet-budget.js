import { problem } from '../../playground/browser/snippet.js'

const encoder = new TextEncoder()
export const size = value => encoder.encode(value).byteLength
const reduce = 'Reduce the fixture or nesting, or run kiem check locally.'

function exceeded(message, file) {
  problem('SNIPPET_LIMIT', message, reduce, file)
}

// Inspect JSON iteratively before stringifying an object supplied by the SDK.
// Body limits alone allow thousands of levels of nesting. No getters or
// functions are present in JSON received over the wire.
export function checkFixture(data) {
  const pending = [[data, 0]]
  let remaining = 1024
  while (pending.length) {
    const [item, depth] = pending.pop()
    if (--remaining < 0 || depth > 16)
      exceeded('Use up to 1,024 JSON values and 16 levels of nesting.', 'data.json')
    if (typeof item === 'number' && !Number.isFinite(item))
      problem('INVALID_DATA', 'The fixture contains a non-finite number.', 'Use finite JSON numbers.', 'data.json')
    if (item && typeof item === 'object') {
      const values = Object.values(item)
      if (values.length > 256) exceeded('Use at most 256 items in each list or object.', 'data.json')
      for (const value of values) pending.push([value, depth + 1])
    }
  }
}

export function checkInput(template, fixture) {
  if (size(template) + size(fixture) > 8192) exceeded('The template and fixture exceed 8 KiB.')
  // Bound work before tokenization, including static subtrees that collapse
  // into a single string in the compiler's render plan.
  if (template.split('<').length > 257 || template.split('{{').length > 257)
    exceeded('Use at most 256 markup delimiters and 256 interpolations.')
}

const maxOutput = 48 * 1024
export function checkSize(html) {
  if (size(html) > maxOutput) exceeded('Rendered markup exceeds 48 KiB.')
}

// Charge *before* render. Include tags, escaped attributes, data-text,
// UTF-8 bytes, repeated literals, data-json and copies of the loop scope.
// Over-count skipped branches and omitted attributes instead of guessing
// at values or allowing an underestimated plan through.
export function renderBudget(ast, data) {
  let remaining = 4096
  let bytes = maxOutput
  let tags = 1024
  function spend(amount = 1) {
    if ((remaining -= amount) < 0) exceeded('The render plan exceeds the work limit.')
  }
  function charge(value, escape = false) {
    const text = String(value ?? '')
    bytes -= size(text)
    if (escape) {
      for (const token of text.match(/[&<>"]/g) ?? []) bytes -= token === '"' ? 5 : token === '&' ? 4 : 3
    } else tags -= text.split('<').length - 1
    if (bytes < 0 || tags < 0) exceeded('The render plan exceeds 48 KiB or 1,024 markup delimiters.')
  }
  function lookup(scope, expr) {
    let value = scope
    for (const key of expr.path.split('.')) {
      spend()
      value = value != null && Object.hasOwn(value, key) ? value[key] : undefined
    }
    return value
  }
  function visit(nodes, scope, depth) {
    if (depth > 24) exceeded('Use at most 24 nested dynamic elements.')
    for (const node of nodes) {
      spend()
      if (typeof node === 'string') { charge(node); continue }
      if ('path' in node) { charge(lookup(scope, node), true); continue }
      if (!node.each) { element(node, scope, depth); continue }
      const list = lookup(scope, node.each)
      // The real renderer will diagnose a missing or non-array binding.
      if (!Array.isArray(list)) continue
      const cost = Object.keys(scope).length + 1
      for (const value of list) {
        spend(cost)
        element(node, { ...scope, [node.each.alias]: value }, depth)
      }
    }
  }
  function element(node, scope, depth) {
    spend()
    if (node.when) lookup(scope, node.when)
    charge(node.literalStart ?? '<' + node.tag + '>')
    charge(node.json ? '</script>' : node.end)
    for (const attr of node.attrs) {
      spend()
      if (node.tag === 'code' && attr.name.toLowerCase() === 'data-syntax')
        problem('LOCAL_ONLY', 'Syntax highlighting requires a local check.', reduce)
      charge(' ' + attr.name + '=""')
      for (const part of attr.value) {
        spend()
        charge(typeof part === 'string' ? part : lookup(scope, part), true)
      }
    }
    if (node.text) charge(lookup(scope, node.text), true)
    if (node.json) {
      const serialized = JSON.stringify(lookup(scope, node.json) ?? null)
      // The serializer replaces these three characters with six-byte escapes.
      charge(serialized.replace(/[<&%]/g, '000000'))
    }
    visit(node.children, scope, depth + 1)
  }
  visit(ast.body, data, 0)
}
