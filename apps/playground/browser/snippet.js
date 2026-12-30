// A single-file compiler boundary shared by the browser and the Docs Worker.
// Hosts choose the compiler and resource policy. No input selects executable code.
export function problem(code, message, hint, file = 'index.kiem', location) {
  throw { diagnostic: { code, phase: 'validate', file, ...location, message, hint, severity: 'error' } }
}

// JSON.parse messages differ across engines. Only infer a position when one is available.
function jsonLocation(data, message) {
  const pair = /line (\d+) column (\d+)/i.exec(message)
  if (pair) return { line: Number(pair[1]), column: Number(pair[2]) }
  const offset = /at position (\d+)/i.exec(message)?.[1]
  if (!offset && !/unexpected end of JSON/i.test(message)) return
  const lines = data.slice(0, offset === undefined ? data.length : Number(offset)).split(/\r\n?|\n/)
  return { line: lines.length, column: lines.at(-1).length + 1 }
}

const encoder = new TextEncoder()
export function size(value, escape = false) {
  const text = String(value ?? '')
  let bytes = encoder.encode(text).byteLength
  if (escape) {
    for (const token of text.match(/[&<>"]/g) ?? []) bytes += token === '"' ? 5 : token === '&' ? 4 : 3
  }
  return bytes
}

// The compiler encodes these characters in script data as six ASCII bytes.
export function scriptDataText(value) {
  return JSON.stringify(value ?? null).replace(/[<&%]/g, '000000')
}

// Only a whole binding can supply a state object. The compiler joins mixed
// values as strings and protects every percent in a dynamic state attribute.
// Charge one part at a time so a long interpolation cannot allocate the full output.
export function* attributeText(attr, resolve, legacyState = false) {
  const state = !legacyState && attr.name.toLowerCase() === 'data-state'
    && attr.value.some(part => typeof part !== 'string')
  for (const part of attr.value) {
    const value = typeof part === 'string' ? part : resolve(part)
    const text = state && attr.value.length === 1 && value && typeof value === 'object'
      ? JSON.stringify(value) : String(value ?? '')
    yield state ? text.replaceAll('%', '\\u0025') : text
  }
}

// Keep shared examples bounded even when a short loop nests another loop.
// Only plain JSON data is accepted. No project imports, handlers or loaders.
function previewBudget(plan, data, legacyState) {
  let remaining = 12000
  let bytes = 1000000
  function charge(value, escape = false) {
    bytes -= size(value, escape)
    if (bytes < 0) problem('PREVIEW_LIMIT', 'This example is too large to preview.', 'Reduce the data or nesting of the loops.')
  }
  function lookup(scope, path) {
    return path.split('.').reduce((value, key) => value != null && Object.hasOwn(value, key) ? value[key] : undefined, scope)
  }
  function visit(nodes, scope, depth) {
    for (const node of nodes) {
      if (--remaining < 0 || depth > 80)
        problem('PREVIEW_LIMIT', 'This example is too large to preview.', 'Reduce the data or nesting of the loops.')
      if (typeof node === 'string') { charge(node); continue }
      if (node.path) { charge(lookup(scope, node.path), true); continue }
      const walk = local => {
        if (--remaining < 0)
          problem('PREVIEW_LIMIT', 'Too many repetitions.', 'Try a smaller list.')
        charge(node.literalStart ?? '<' + node.tag + '>')
        charge(node.json ? '</script>' : node.end)
        if (node.text) charge(lookup(local, node.text.path), true)
        if (node.json) charge(scriptDataText(lookup(local, node.json.path)))
        // Preserved Motion tags already include their exact attribute bytes.
        if (!node.literalStart) for (const attr of node.attrs) {
          charge(' ' + attr.name + '=""')
          for (const text of attributeText(attr, part => lookup(local, part.path), legacyState)) charge(text, true)
        }
        visit(node.children, local, depth + 1)
      }
      const list = node.each && lookup(scope, node.each.path)
      if (Array.isArray(list)) for (const item of list) walk({ ...scope, [node.each.alias]: item })
      else walk(scope)
    }
  }
  visit(plan.body, data, 0)
}

function previewSize(html) {
  if (html.length > 1000000 || size(html) > 1000000) problem('PREVIEW_LIMIT', 'Output exceeds the preview limit.', 'Reduce this example.')
}

export function readFixture(data) {
  let values
  try { values = JSON.parse(data) } catch (error) {
    problem('INVALID_JSON', 'Invalid JSON.', 'Check quotes, commas and braces in the Data tab.', 'data.json', jsonLocation(data, error.message))
  }
  if (!values || typeof values !== 'object' || Array.isArray(values))
    problem('INVALID_DATA', 'Data must be a JSON object.', 'Try { "title": "Welcome" }.', 'data.json')
  return values
}

export function compileSnippet(compiler, template, { preserve } = {}) {
  return compiler.compile(template, 'index.kiem', { kind: 'page', preserve })
}

export function renderSnippet(compiler, ast, values, {
  visit, budget = previewBudget, checkSize = previewSize, onRender, legacyState = false,
} = {}) {
  budget(ast, values, legacyState)
  const html = compiler.render(ast, values, {}, undefined, visit)
  checkSize(html)
  onRender?.()
  const validated = compiler.validate(html, 'index.kiem', { template: ast, components: {} })
  checkSize(validated)
  return validated
}
