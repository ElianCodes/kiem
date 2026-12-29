// The same sheet works for any number of rows, including request-rendered lists.
// Resolve the sibling functions on each list item, never on a card inside it.
export const listPresets = {
  'scroll:stack': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (view-timeline: --kiem-stack block) and (animation-timeline: --kiem-stack)
    and (animation-range: exit-crossing 0% exit-crossing calc(100% * sibling-index() / sibling-count())) {
    @keyframes kiem-scroll-stack {
      to { scale: calc(1 - (1 - var(--kiem-stack-scale, .8)) * (sibling-count() - sibling-index()) / (sibling-count() - 1)); }
    }
    [data-scroll="stack"]:has(> li + li):not(:focus-within, :target, :has(:target, > :not(li), > [hidden])) {
      display: grid;
      grid-auto-rows: 1fr;
      row-gap: 8svh;
      view-timeline: --kiem-stack block;
      view-timeline-inset: var(--kiem-stack-top, 10svh) 0;
      & > li:last-child { position: relative; }
      & > li:not(:last-child) {
        position: sticky;
        top: calc(var(--kiem-stack-top, 10svh) + (sibling-index() - 1) * min(var(--kiem-stack-gap, 2.4svh), 16svh / sibling-count()));
        transform-origin: 50% 0;
        animation: kiem-scroll-stack auto linear forwards;
        animation-timeline: --kiem-stack;
        animation-range: exit-crossing calc((sibling-index() - 1) * 100% / sibling-count())
                         exit-crossing calc(sibling-index() * 100% / sibling-count());
      }
    }
  }
}`,

  'scroll:shadows': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (scroll-timeline: --kiem-edges block) and (animation-timeline: --kiem-edges) and (animation-range: 0px 18px) {
    @keyframes kiem-scroll-shadow { to { opacity: 1; } }
    [data-scroll="shadows"] {
      scroll-timeline: --kiem-edges block;
      &::before, &::after {
        content: "";
        display: block;
        position: sticky;
        z-index: 1;
        height: var(--kiem-shadow-size, 1.2rem);
        background: linear-gradient(var(--kiem-shadow-color, #0003), transparent);
        opacity: 0;
        pointer-events: none;
        animation: kiem-scroll-shadow auto linear both;
        animation-timeline: --kiem-edges;
      }
      &::before {
        top: 0;
        margin-bottom: calc(-1 * var(--kiem-shadow-size, 1.2rem));
        animation-range: 0px 18px;
      }
      &::after {
        bottom: 0;
        margin-top: calc(-1 * var(--kiem-shadow-size, 1.2rem));
        rotate: 180deg;
        animation-direction: reverse;
        animation-range: calc(100% - 18px) 100%;
      }
    }
  }
}`,
} as const
