// The lost header height becomes space below it, so folding the cover keeps
// the following content in place without adding a spacer or styling the body.
export const storyPresets = {
  'scroll:fold': `@media screen and (prefers-reduced-motion: no-preference) and (min-height: 14rem) {
  @supports (position: sticky) and (animation-timeline: scroll(root block)) and (animation-range: 0px 100svh) {
    @keyframes kiem-scroll-fold {
      from { height: 100svh; margin-bottom: 0; box-shadow: none; }
      to {
        height: var(--kiem-fold-height, 4rem);
        margin-bottom: var(--_kiem-fold-distance);
        box-shadow: var(--kiem-fold-shadow, 0 .25rem 1rem #0002);
      }
    }
    @keyframes kiem-scroll-fold-away { to { opacity: 0; } }
    header[data-scroll="fold"]:has(> nav:first-child):not(:has(
      > :not(nav, h1, hgroup, img[alt=""]), > :not(nav):focus-within, > :not(nav):target, > :not(nav) :target
    )) {
      --_kiem-fold-distance: calc(100svh - var(--kiem-fold-height, 4rem));
      position: sticky;
      top: 0;
      z-index: var(--kiem-fold-layer, 2);
      box-sizing: border-box;
      overflow: clip;
      animation: kiem-scroll-fold auto linear both;
      animation-timeline: scroll(root block);
      animation-range: 0px var(--_kiem-fold-distance);
      & > :is(h1, hgroup, img[alt=""]) {
        animation: kiem-scroll-fold-away auto linear both;
        animation-timeline: scroll(root block);
        animation-range: 0px calc(var(--_kiem-fold-distance) / 2);
      }
      & > img[alt=""] {
        animation-range: calc(var(--_kiem-fold-distance) / 2) var(--_kiem-fold-distance);
      }
    }
  }
}`,

  'scroll:milestone': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) and (animation-range: contain 10% contain 45%) {
    @keyframes kiem-scroll-milestone {
      from {
        background-color: var(--kiem-milestone-from, transparent);
        scale: var(--kiem-milestone-scale, .65);
      }
    }
    span[data-scroll="milestone"]:not(:target, :focus-within, :has(:target)) {
      display: inline-block;
      animation: kiem-scroll-milestone auto linear backwards;
      animation-timeline: view();
      animation-range: contain 10% contain 45%;
    }
  }
}`,
} as const
