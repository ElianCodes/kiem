import { issue, suggest } from './diagnostic.js'
import { acceptsMotionPreset, motionDescriptions, scrollTargets } from './motion-descriptions.js'
import { presets } from './motion-presets.js'
import { carouselParallax } from './motion-gallery.js'
import type { Template, TemplateElement } from './template.js'

type Preset = keyof typeof presets
type Declaration = { preset: Preset; file: string; line: number; column: number; origin?: 'generated' }
export type MotionReport = {
  source?: string
  presets: { included: number; available: number }
  css?: string
  bytes: number
  uses: (Declaration & { count: number })[]
}
type Sheet = { css: string; report: MotionReport & { source: string } }
const available = Object.keys(presets).length

export function emptyMotion(): MotionReport {
  return { bytes: 0, presets: { included: 0, available }, uses: [] }
}

export const motionAttributes = Object.freeze(['data-scroll', 'data-reveal', 'data-motion', 'data-place'])

export function isMotionAttribute(name: string) {
  return motionAttributes.includes(name)
}

export interface MotionTrace {
  visit?: (node: TemplateElement) => void
  finish: () => Sheet | undefined
}

function declarations(node: TemplateElement, file: string) {
  const found: Declaration[] = []
  const tag = node.tag.toLowerCase()
  const popover = node.attrs.filter(a => a.name.toLowerCase() === 'popover')
  const literalPopover = popover.length === 1 && !popover[0].bind && popover[0].value.every(v => typeof v === 'string')
  for (const attr of node.attrs) {
    const name = attr.name.toLowerCase()
    if (!isMotionAttribute(name)) continue
    const { line, column } = attr.location ?? node
    const location = { file, line, column, ...(file.endsWith('.md') && { origin: 'generated' as const }) }
    function invalid(message: string, hint: string): never {
      throw issue('INVALID_MOTION', 'compile', message, { ...location, hint })
    }
    if (node.component || tag === 'slot')
      invalid(`${name} needs an HTML element.`, name === 'data-scroll' && node.component
        ? `Wrap this instance in <div data-scroll="fade-up"><${node.tag} /></div> or put the attribute inside the component.`
        : 'Place the attribute on the element inside the component or slot.')
    const kind = name.slice(5)
    const choices = Object.keys(presets).filter(k => k.startsWith(kind + ':')).map(k => k.split(':')[1])
    const valid = choices.filter(value => acceptsMotionPreset(kind, value, tag, literalPopover))
    if (attr.bind || attr.value.some(v => typeof v !== 'string'))
      invalid(`${name} needs a literal preset.`, valid.length ? `Use ${name}="${valid[0]}" and data-if to select markup.`
        : 'Choose a literal preset and place it on a compatible element.')
    const value = attr.value.join('')
    if (!choices.includes(value)) {
      const match = suggest(value, valid)
      const at = attr.location?.literalAt
      throw issue('INVALID_MOTION', 'compile', `Unknown preset for ${name}.`, {
        ...location, suggestion: match,
        hint: match ? `Did you mean ${name}="${match}"?` : valid.length ? `Choose ${valid.join(' or ')}.`
          : `Move ${name} to a compatible element or remove it.`,
        ...(match && at && !location.origin && {
          ...at, endColumn: at.column + value.length, edit: { before: value, after: match },
        }),
      })
    }
    const preset = `${kind}:${value}` as Preset
    const hosts = kind === 'scroll' && scrollTargets(value)
    if (hosts && !hosts.includes(tag)) {
      if (value === 'progress') invalid('Progress needs a div or span.', 'Use <div data-scroll="progress" aria-hidden="true"></div> near the top of the body.')
      if (value === 'curtain') invalid('Curtain needs an image.', 'Put data-scroll="curtain" on the img to keep the caption readable.')
      if (value === 'fly-through') invalid('Fly-through needs a list item.', 'Put data-scroll="fly-through" on each li inside the scrollable list.')
      if (value === 'stack') invalid('Stack needs a list.', 'Put data-scroll="stack" on the ol or ul around the repeated li elements.')
      const tags = hosts.map(tag => `<${tag}>`).join(' or ')
      invalid(`${name}="${value}" needs ${tags}.`, motionDescriptions[preset])
    }
    if (preset === 'motion:expand' && tag !== 'details')
      invalid('Expand needs <details>.', 'Use <details data-motion="expand"> with a <summary>.')
    if (preset === 'motion:fade-up' && tag !== 'dialog' && !literalPopover)
      invalid('Fade-up needs a dialog or popover.', 'Use data-scroll="fade-up" to follow scrolling or data-reveal="fade-up" to play once on entry.')
    if (kind === 'place' && !literalPopover)
      invalid('Placement needs a popover.', 'Use a panel with a literal popover attribute and a button with popovertarget pointing to its id.')
    if (kind !== 'place' && found.some(use => !use.preset.startsWith('place:')))
      invalid('Two effects would compete on this element.', 'Keep one effect or put the second on a wrapper.')
    found.push({ preset, ...location })
  }
  return found
}

// Resolve literal presets before loaders run. Use node identity to distinguish
// even identical elements in branches, named slots and shared components.
export function planMotion(templates: Template[], sourceFor: (css: string) => string = () => 'inline <style>') {
  const nodes = new Map<TemplateElement, Declaration[]>()
  function scan(parts: Template['body'], file: string) {
    for (const node of parts) {
      if (typeof node === 'string' || !('tag' in node)) continue
      const uses = node.attrs.some(a => a.location) ? declarations(node, file) : []
      if (uses.length) nodes.set(node, uses)
      scan(node.children, file)
      for (const fill of node.fills ?? []) scan(fill.children, file)
    }
  }
  for (const template of templates) scan(template.body, template.file)
  if (!nodes.size) return

  // Each static path gets its own counters. Request pages link the union of
  // reachable declarations without executing a loader or shipping this compiler.
  return (mode: 'static' | 'request'): MotionTrace => {
    let sheet: Sheet | undefined
    const hits = new Map<Declaration, number>()
    function visit(node: TemplateElement) {
      for (const use of nodes.get(node) ?? []) hits.set(use, (hits.get(use) ?? 0) + 1)
    }
    if (mode === 'request') for (const node of nodes.keys()) visit(node)
    return {
      visit: mode === 'static' ? visit : undefined,
      finish(): Sheet | undefined {
        if (!hits.size || sheet) return sheet
        const uses = Array.from(hits, ([use, count]) => ({ ...use, count }))
        const css = motionCSS(uses)
        const included = new Set(uses.map(use => use.preset)).size
        const bytes = new TextEncoder().encode(css).byteLength
        sheet = { css, report: { source: sourceFor(css), bytes, presets: { included, available }, uses } }
        return sheet
      },
    }
  }
}

export function motionCSS(uses: MotionReport['uses']) {
  if (!uses.length) return ''
  const keys = [...new Set(uses.map(use => use.preset))].sort()
  const rules: string[] = keys.map(key => presets[key])
  if (keys.includes('scroll:carousel') && keys.includes('scroll:parallax')) rules.push(carouselParallax)
  return '@layer kiem-motion {\n' + rules.join('\n\n') + '\n}\n'
}

export function describeMotion({ motion, mode, file, loader }: {
  motion?: MotionReport; mode: string; file: string; loader?: string
}) {
  if (file === loader) return ['API endpoint. No page template to animate.']
  if (!motion) return ['Motion is off. Run "kiem add motion" to enable experimental.motion.']
  const { included, available } = motion.presets
  if (!included) return [
    `No Kiem motion CSS generated. 0 of ${available} presets · 0 B added JS`,
    'Try <figure data-scroll="fade-up">…</figure> below the fold.',
  ]
  const request = mode === 'request'
  const lines = [
    `Motion CSS · ${request ? 'up to ' : ''}${motion.bytes} B · ${included} of ${available} presets · 0 B added JS`,
    `${motion.source}`,
    request ? 'Possible declarations only. Responses with no effects skip this stylesheet.' : 'Rendered elements by source location.',
  ]
  for (const key of new Set(motion.uses.map(use => use.preset))) {
    const usages = motion.uses.filter(use => use.preset === key)
    const count = usages.reduce((total, use) => total + use.count, 0)
    const [kind, value] = key.split(':')
    lines.push(`${count} × data-${kind}="${value}" · ${motionDescriptions[key]}`)
    for (const use of usages) lines.push(`  ${use.file}:${use.line}:${use.column}${use.origin ? ' (generated HTML)' : ''}`)
  }
  if (motion.uses.some(use => !use.preset.startsWith('place:')))
    lines.push('With reduced motion or without browser support, the content stays in its final state.')
  return lines
}
