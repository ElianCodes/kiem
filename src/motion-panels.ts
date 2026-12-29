// All panels share one grid area. Its first row fills the viewport, and every
// additional sibling contributes one row of scroll distance. The children
// stay in DOM order even when their visual order runs right to left.
const horizontal = '[data-scroll="horizontal"]:has(> :nth-child(2)):not(:focus-within, :target, :has(:target, > [hidden]))'
const columns = '[data-scroll="reverse-columns"]:has(> [aria-hidden="true"]):not(:focus-within, :target, :has(:target))'

export const panelPresets = {
  'scroll:horizontal': `@media screen and (prefers-reduced-motion: no-preference) and (min-height: 14rem) {
  @supports (view-timeline: --kiem-horizontal block) and (animation-timeline: --kiem-horizontal) and (animation-range: contain) and (grid-row: 1 / span calc(sibling-count())) and (translate: calc(sibling-index() * 1px)) {
    ${horizontal} {
      display: grid;
      grid-template: 100dvh / minmax(0, 1fr);
      grid-auto-rows: min(80vw, 75svh);
      overflow: clip;
      view-timeline: --kiem-horizontal block;
      view-timeline-inset: 0;
    }
    ${horizontal} > * {
      grid-column: 1 / -1;
      grid-row: 1 / span calc(sibling-count());
      place-self: start center;
      position: sticky;
      top: 0;
      box-sizing: border-box;
      width: min(100%, var(--kiem-horizontal-width, min(80%, 75svh)));
      height: 100dvh;
      margin: 0;
      align-content: safe center;
      overflow: auto;
      --kiem-step: calc(100% + var(--kiem-horizontal-gap, 1rem));
      --kiem-start: calc((sibling-index() - 1) * var(--kiem-step));
      --kiem-end: calc((sibling-index() - sibling-count()) * var(--kiem-step));
      animation: kiem-scroll-horizontal auto linear both;
      animation-timeline: --kiem-horizontal;
      animation-range: contain;
    }
    ${horizontal}:dir(rtl) > * { --kiem-step: calc(-100% - var(--kiem-horizontal-gap, 1rem)); }
    @keyframes kiem-scroll-horizontal {
      from { translate: var(--kiem-start); }
      to { translate: var(--kiem-end); }
    }
  }
}`,

  // Only decorative columns reverse. Cap the offset at zero for short columns.
  'scroll:reverse-columns': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (view-timeline: --kiem-columns block) and (animation-timeline: --kiem-columns) and (animation-range: contain) {
    ${columns} {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      overflow: clip;
      view-timeline: --kiem-columns block;
      view-timeline-inset: 0;
    }
    ${columns} > [aria-hidden="true"] {
      animation: kiem-scroll-reverse-columns auto linear both;
      animation-timeline: --kiem-columns;
      animation-range: contain;
    }
    @keyframes kiem-scroll-reverse-columns {
      from { translate: 0 min(0px, 100dvh - 100%); }
      to { translate: 0 max(0px, 100% - 100dvh); }
    }
  }
}`,
} as const
