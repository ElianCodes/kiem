import type { presets } from './motion-presets.js'

// Shared by the editor and kiem why. Keep the suggested values in sync with the compiler.
export const motionDescriptions = {
  'scroll:fade-up': 'Fade and rise as you scroll. The view() timeline reverses when you scroll back.',
  'scroll:zoom-in': 'Grow from 92% as you scroll. The view() timeline reverses when you scroll back.',
  'scroll:progress': 'Draw a reading line across the top of the page with scroll(root block). Use a decorative div or span.',
  'scroll:curtain': 'Uncover an image from the center with clip-path as it enters the viewport.',
  'scroll:fly-through': 'Move a list item in at the bottom and out at the top with entry and exit keyframes.',
  'scroll:fold': 'Fold a page header down to its direct nav as the document scrolls. A title and decorative cover image fade away.',
  'scroll:milestone': 'Fill and grow a decorative span as it passes through the scrollport. Keep the label separate.',
  'scroll:stack': 'Stack list items as you scroll. Each li gets its own part of the list’s exit range from sibling-index() and sibling-count().',
  'scroll:shadows': 'Fade shadows at the edges of a vertical scroller to show where more content is available.',
  'scroll:cover-flow': 'Snap each slot to the center of a horizontal scroller and rotate the child inside it.',
  'scroll:carousel': 'Snap slides in the first child. A following nav with one link per slide tracks the current position.',
  'scroll:parallax': 'Pan an image in a clipped frame as it crosses the scroll container.',
  'scroll:turn': 'Rotate a 3D object as it passes through a horizontal scroller.',
  'scroll:horizontal': 'Move a row of panels sideways as you scroll down the page.',
  'scroll:reverse-columns': 'Move decorative, aria-hidden columns against the reading direction of the central column.',
  'reveal:fade-up': 'Play once on entry, even if you stop scrolling. Uses experimental animation-trigger.',
  'motion:expand': 'Animate a disclosure to its natural height with ::details-content.',
  'motion:fade-up': 'Fade a dialog or popover in and out with @starting-style and discrete transitions.',
  'place:bottom-start': 'Anchor a popover to its button with position-area and try other sides on overflow.',
} as const satisfies Record<keyof typeof presets, string>

// Keep completions, spelling suggestions and diagnostics on the same set of hosts.
type ScrollPreset = keyof typeof presets & `scroll:${string}`
const panels = ['section', 'div', 'article', 'aside']
const targets: Partial<Record<ScrollPreset, string[]>> = {
  'scroll:progress': ['div', 'span'],
  'scroll:curtain': ['img'],
  'scroll:fly-through': ['li'],
  'scroll:fold': ['header'],
  'scroll:milestone': ['span'],
  'scroll:stack': ['ol', 'ul'],
  'scroll:shadows': ['ol', 'ul', 'div', 'section', 'aside', 'article', 'nav'],
  'scroll:cover-flow': ['ul', 'ol', 'div'],
  'scroll:carousel': panels,
  'scroll:parallax': ['img'],
  'scroll:turn': ['div', 'figure', 'article'],
  'scroll:horizontal': panels,
  'scroll:reverse-columns': panels,
}

export function scrollTargets(value: string) {
  return targets[`scroll:${value}` as ScrollPreset]
}

export function acceptsMotionPreset(kind: string, value: string, tag: string, popover: boolean) {
  if (kind === 'scroll') return scrollTargets(value)?.includes(tag) ?? true
  if (kind === 'place') return popover
  if (kind !== 'motion') return true
  return value === 'expand' ? tag === 'details' : tag === 'dialog' || popover
}
