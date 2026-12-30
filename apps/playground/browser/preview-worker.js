import { compileSnippet, problem, readFixture, renderSnippet } from './snippet.js'
import { parseFragment } from 'parse5'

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

// The host supplies its compiler catalog and matching Motion implementation.
// Every preview follows the same checks, independent of the bundle resolver.
export function createPreviewWorker(compilerFor, { emptyMotion, isMotionAttribute, planMotion }, legacyStateCompilers = []) {
  return ({ template, data, revision, motion, version }) => {
    let ast
    try {
      const compiler = compilerFor(version)
      if (!compiler) problem('BUILD_UNAVAILABLE', 'This compiler is unavailable.', 'Choose a retained release.')
      const values = readFixture(data)
      const enabled = motion === true
      ast = compileSnippet(compiler, template, { preserve: enabled ? isMotionAttribute : undefined })
      const trace = enabled ? planMotion([ast])?.('static') : undefined
      const html = renderSnippet(compiler, ast, values, {
        visit: trace?.visit, legacyState: legacyStateCompilers.includes(compiler),
      })
      previewPolicy(html)
      const sheet = trace?.finish()
      const { bytes, presets } = sheet?.report ?? emptyMotion()
      return {
        revision, html, ast, interactive: ast.interactive && /\sdata-state\s*=/i.test(html), diagnostics: [],
        ...(enabled && { motion: { css: sheet?.css ?? '', bytes, presets } }),
      }
    } catch (error) {
      const d = error.diagnostic ?? {
        code: 'PREVIEW_ERROR', message: error.message, phase: 'render', severity: 'error',
        hint: 'Check the structure of the data and template.',
      }
      if (d.line) d.origin ??= 'source'
      return { revision, ast, diagnostics: [d] }
    }
  }
}
