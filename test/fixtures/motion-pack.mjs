// Test host only. Run in a fresh process so these additions cannot leak into
// another site. The fixed recipe is trusted and independent of project input.
import { presets } from '../../lib/motion-presets.js'
import { motionDescriptions } from '../../lib/motion-descriptions.js'

const key = 'scroll:drift'
const description = 'Slide gently into place as the element enters the viewport.'
const css = `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) and (animation-range: entry 0% entry 80%) {
    @keyframes kiem-scroll-drift {
      from { translate: 0 .75rem; }
    }
    [data-scroll="drift"]:not(:focus-within, :target, :has(:target)) {
      animation: kiem-scroll-drift auto linear backwards;
      animation-timeline: view();
      animation-range: entry 0% entry 80%;
    }
  }
}`

// The compiler counts presets and the editor indexes descriptions at import.
// Load both after composing the catalog. No pack loader ships with Kiem.
if (Object.hasOwn(presets, key) || Object.hasOwn(motionDescriptions, key))
  throw new Error('Duplicate preset ' + key)
presets[key] = css
motionDescriptions[key] = description

if (process.argv[2] === 'tools') {
  const { completions, hover } = await import('../../lib/editor-features.js')
  const template = '<p data-scroll="drift">Read this</p>'
  const offset = template.indexOf('drift') + 2
  const suggestions = completions(template, offset, new Map(), true).map(item => item.label)
  const tip = hover(template, offset, new Map(), true)
  // The host extends the local compiler's catalog, independently of the
  // Playground bundle's immutable releases. Run the same preview handler.
  const { createPreviewWorker } = await import('../../apps/playground/browser/preview-worker.js')
  const compiler = await import('../../lib/template.js')
  const motion = await import('../../lib/motion.js')
  const render = createPreviewWorker(version => version === 'pack' ? compiler : null, motion)
  const input = { template, data: '{}', version: 'pack', revision: 1 }
  const preview = render({ ...input, motion: true })
  const disabled = render({ ...input, motion: false })
  const missing = render({ ...input, version: 'unavailable', motion: true })
  console.log(JSON.stringify({ suggestions, tip, description, preview, disabled, missing }))
} else {
  const { main } = await import('../../lib/cli.js')
  await main(process.argv.slice(2))
}
