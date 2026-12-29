import { galleryPresets } from './motion-gallery.js'
import { listPresets } from './motion-lists.js'
import { panelPresets } from './motion-panels.js'
import { storyPresets } from './motion-story.js'

// Each recipe is self-contained. Only constant selectors and values enter the CSS.
// Avoid invisible starting states. A short page may never scroll through the full
// entry range, and keyboard focus or a fragment link should skip the effect.
function scroll(name: string, from: string, range: string) {
  return `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) and (animation-range: ${range}) {
    @keyframes kiem-scroll-${name} {
      from { ${from} }
    }
    [data-scroll="${name}"]:not(:focus-within, :target, :has(:target)) {
      animation: kiem-scroll-${name} linear backwards;
      animation-duration: auto;
      animation-timeline: view();
      animation-range: ${range};
    }
  }
}`
}

export const presets = {
  // Include the scrollport in the fade distance so even a short line has time to rise.
  'scroll:fade-up': scroll('fade-up', 'opacity: .18; translate: 0 3rem;', 'entry 0% cover 32%'),
  'scroll:zoom-in': scroll('zoom-in', 'scale: .92;', 'entry 0% entry 65%'),

  // Only the generated line scales. Keep the host out of the way, and
  // leave the line empty if there is no scroll range.
  'scroll:progress': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: scroll(root block)) {
    @keyframes kiem-scroll-progress {
      to { scale: 1 1; }
    }
    [data-scroll="progress"]::before {
      content: "";
      position: fixed;
      inset: 0 0 auto;
      height: var(--kiem-progress-size, 4px);
      z-index: var(--kiem-progress-layer, 10);
      pointer-events: none;
      background: currentColor;
      transform-origin: left;
      scale: 0 1;
      animation: kiem-scroll-progress auto linear both;
      animation-timeline: scroll(root block);
    }
    [data-scroll="progress"]:dir(rtl)::before { transform-origin: right; }
  }
}`,

  'scroll:curtain': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) and (animation-range: entry 0% entry 90%) {
    @keyframes kiem-scroll-curtain {
      from { clip-path: inset(40% 16%); opacity: .6; }
      to { clip-path: inset(0); opacity: 1; }
    }
    img[data-scroll="curtain"]:not(:target, :focus-within, :any-link:focus-within img) {
      animation: kiem-scroll-curtain auto linear backwards;
      animation-timeline: view();
      animation-range: entry 0% entry 90%;
    }
  }
}`,

  'scroll:fly-through': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) and (animation-range: entry 0% exit 100%) {
    @keyframes kiem-scroll-fly-through {
      entry 0% { opacity: .5; translate: 0 55%; }
      entry 100%, exit 0% { opacity: 1; translate: 0 0; }
      exit 100% { opacity: .5; translate: 0 -55%; }
    }
    li[data-scroll="fly-through"]:not(:focus-within, :target, :has(:target)) {
      animation: kiem-scroll-fly-through auto linear;
      animation-timeline: view();
    }
  }
}`,

  ...listPresets,
  ...galleryPresets,
  ...panelPresets,
  ...storyPresets,

  'motion:expand': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports selector(::details-content) and (interpolate-size: allow-keywords) and (transition-behavior: allow-discrete) {
    details[data-motion="expand"]::details-content {
      interpolate-size: allow-keywords;
      overflow: clip;
      block-size: 0;
      transition: block-size 220ms ease, content-visibility 220ms allow-discrete;
    }
    details[data-motion="expand"][open]::details-content {
      block-size: auto;
    }
  }
}`,

  'motion:fade-up': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports selector(:popover-open) and (transition-behavior: allow-discrete) and (overlay: auto) {
    :is(dialog, [popover])[data-motion="fade-up"] {
      transition: opacity 180ms ease, translate 180ms ease,
                  display 180ms allow-discrete, overlay 180ms allow-discrete;
    }
    :is(dialog:not([popover], [open]), [popover]:not(:popover-open))[data-motion="fade-up"] {
      opacity: 0;
      translate: 0 .5rem;
    }
    @starting-style {
      :is(dialog[open], [popover]:popover-open)[data-motion="fade-up"] {
        opacity: 0;
        translate: 0 .5rem;
      }
    }
  }
}`,

  'place:bottom-start': `@supports (position-area: block-end span-inline-end) and (position-try-fallbacks: flip-block) {
  @position-try --kiem-place-center {
    position-area: none;
    inset: 0;
    margin: auto;
  }
  [popover][data-place="bottom-start"] {
    inset: auto;
    margin: .5rem 0;
    box-sizing: border-box;
    max-inline-size: calc(100vi - 1rem);
    max-block-size: calc(100vb - 1rem);
    overflow: auto;
    position-area: block-end span-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline, --kiem-place-center;
  }
}`,

  'reveal:fade-up': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (trigger-scope: --kiem-reveal) and (timeline-trigger: --kiem-reveal view()) and (animation-trigger: --kiem-reveal play-once) {
    @keyframes kiem-reveal-fade-up {
      from { opacity: .55; translate: 0 1rem; }
    }
    [data-reveal="fade-up"] {
      trigger-scope: --kiem-reveal;
      timeline-trigger: --kiem-reveal view();
      animation: kiem-reveal-fade-up 350ms ease-out backwards;
      animation-trigger: --kiem-reveal play-once;
    }
    [data-reveal="fade-up"]:is(:focus-within, :target, :has(:target)) {
      animation-duration: 0s;
      animation-fill-mode: none;
    }
  }
}`,
} as const
