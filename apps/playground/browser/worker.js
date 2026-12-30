import { compile, render, validate } from 'kiem/template'
import { parseFragment } from 'parse5'
import { emptyMotion, isMotionAttribute, planMotion } from '../../../lib/motion.js'

function problem(code, message, hint, file = 'index.kiem', location) {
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

// Keep shared examples bounded even when a short loop nests another loop.
// Only plain JSON data is accepted. No project imports, handlers or loaders.
function limit(plan, data) {
  let remaining = 12000
  let bytes = 1000000
  function lookup(scope, path) {
    return path.split('.').reduce((value, key) => value != null && Object.hasOwn(value, key) ? value[key] : undefined, scope)
  }
  function visit(nodes, scope, depth) {
    for (const node of nodes) {
      if (--remaining < 0 || depth > 80 || bytes < 0)
        problem('PREVIEW_LIMIT', 'This example is too large to preview.', 'Reduce the data or nesting of the loops.')
      if (typeof node === 'string') { bytes -= node.length; continue }
      if (node.path) { bytes -= String(lookup(scope, node.path) ?? '').length; continue }
      const walk = local => {
        if (--remaining < 0 || bytes < 0)
          problem('PREVIEW_LIMIT', 'Too many repetitions.', 'Try a smaller list.')
        if (node.text) bytes -= String(lookup(local, node.text.path) ?? '').length
        for (const attr of node.attrs) for (const part of attr.value)
          bytes -= typeof part === 'string' ? part.length : String(lookup(local, part.path) ?? '').length
        visit(node.children, local, depth + 1)
      }
      const list = node.each && lookup(scope, node.each.path)
      if (Array.isArray(list)) for (const item of list) walk({ ...scope, [node.each.alias]: item })
      else walk(scope)
    }
  }
  visit(plan.body, data, 0)
}

function checkSize(html) {
  if (html.length > 1000000) problem('PREVIEW_LIMIT', 'Output exceeds the preview limit.', 'Reduce this example.')
}

function previewPolicy(html) {
  function check(node) {
    const name = node.tagName
    if (['base', 'script', 'iframe', 'object', 'embed', 'frame', 'link', 'applet'].includes(name) ||
      (name === 'meta' && node.attrs.some(a => a.name === 'http-equiv')) ||
      node.attrs?.some(a => /^on/i.test(a.name) || a.name === 'srcdoc' ||
        (['href', 'action', 'formaction'].includes(a.name) && !a.value.startsWith('#'))))
      problem('PREVIEW_RESTRICTED', 'The preview cannot run scripts or navigate away.', 'Use Kiem state for interaction, local CSS and fragment links.')
    node.childNodes?.forEach(check)
    if (node.content) check(node.content)
  }
  check(parseFragment(html))
}

self.onmessage = ({ data: { template, data, revision, motion } }) => {
  let ast
  try {
    let values
    try { values = JSON.parse(data) } catch (error) {
      problem('INVALID_JSON', error.message, 'Check quotes, commas and braces in the Data tab.', 'data.json', jsonLocation(data, error.message))
    }
    if (!values || typeof values !== 'object' || Array.isArray(values))
      problem('INVALID_DATA', 'Data must be a JSON object.', 'Try { "title": "Welcome" }.', 'data.json')
    const enabled = motion === true
    ast = compile(template, 'index.kiem', { kind: 'page', preserve: enabled ? isMotionAttribute : undefined })
    limit(ast, values)
    const trace = enabled ? planMotion([ast])?.('static') : undefined
    let html = render(ast, values, {}, undefined, trace?.visit)
    checkSize(html)
    html = validate(html, 'index.kiem', { template: ast, components: {} })
    checkSize(html)
    previewPolicy(html)
    const sheet = trace?.finish()
    const { bytes, presets } = sheet?.report ?? emptyMotion()
    self.postMessage({
      revision, html, ast, interactive: ast.interactive && /\sdata-state\s*=/i.test(html), diagnostics: [],
      ...(enabled && { motion: { css: sheet?.css ?? '', bytes, presets } }),
    })
  } catch (error) {
    const d = error.diagnostic ?? {
      code: 'PREVIEW_ERROR', message: error.message, phase: 'render', severity: 'error',
      hint: 'Check the structure of the data and template.',
    }
    if (d.line) d.origin ??= 'source'
    self.postMessage({ revision, ast, diagnostics: [d] })
  }
}
