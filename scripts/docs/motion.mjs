import { encodeShare } from '../../apps/playground/browser/share.js'
import { motionDescriptions } from '../../lib/motion-descriptions.js'
import { motionCSS, isMotionAttribute, planMotion } from '../../lib/motion.js'
import { compile, render, validate } from '../../lib/template.js'
import { motionExamples, printsOnPage } from './motion-examples.mjs'
import pkg from '../../package.json' with { type: 'json' }

// Measure the actual example in each link, including conditional branches and
// loops. Neither the compiler nor the share encoder is needed in the browser.
export function motionCatalog() {
  const keys = Object.keys(motionDescriptions)
  const total = new TextEncoder().encode(motionCSS(keys.map(preset => ({ preset })))).byteLength
  const rows = keys.map(key => {
    const [kind, value] = key.split(':')
    const draft = motionExamples[key]
    const file = 'index.kiem'
    const ast = compile(draft.template, file, { kind: 'page', preserve: isMotionAttribute })
    const trace = planMotion([ast])?.('static')
    const html = render(ast, JSON.parse(draft.data), {}, undefined, trace?.visit)
    validate(html, file, { template: ast, components: {} })
    const sheet = trace?.finish()
    if (sheet?.report.presets.included !== 1 || sheet.report.uses[0].preset !== key || ast.interactive)
      throw Error('Expected only ' + key + ' and no scripts in its Motion example')
    const bytes = sheet.report.bytes
    return {
      id: kind + '-' + value, attribute: 'data-' + kind + '="' + value + '"',
      description: motionDescriptions[key], template: draft.template,
      css: sheet.css, size: bytes.toLocaleString('en') + ' B', saved: (total - bytes).toLocaleString('en') + ' B',
      editor: 'https://play.kiem.build/' + encodeShare({ ...draft, motion: true }),
    }
  })
  return {
    prints: printsOnPage, preview: pkg.version === '0.0.1-alpha.6', rows, count: keys.length,
    total: total.toLocaleString('en') + ' B', fade: rows.find(row => row.id === 'scroll-fade-up'),
  }
}
