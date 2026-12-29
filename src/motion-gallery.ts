// The slot measures progress and receives fragment links. Its child turns,
// leaving the snap position independent of the child's transformed bounds.
export const galleryPresets = {
  'scroll:cover-flow': `@media screen {
  [data-scroll="cover-flow"] {
    --_kiem-slot: clamp(43%, 30rem, 75%);
    display: flex;
    padding-inline: 0;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scroll-snap-type: inline mandatory;
    isolation: isolate;
  }
  [data-scroll="cover-flow"] > * {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    flex: 0 0 var(--_kiem-slot);
    min-width: 0;
    scroll-snap-align: center;
  }
  [data-scroll="cover-flow"] > :first-child { margin-inline-start: calc((100% - var(--_kiem-slot)) / 2); }
  [data-scroll="cover-flow"] > :last-child { margin-inline-end: calc((100% - var(--_kiem-slot)) / 2); }
  [data-scroll="cover-flow"] > * > :only-child {
    box-sizing: border-box;
    width: 94%;
    margin: 0;
  }
  [data-scroll="cover-flow"] > * > img:only-child { height: auto; }
}
@media screen and (prefers-reduced-motion: no-preference) {
  @supports (view-timeline: --kiem-cover inline) and (view-timeline-inset: 20%) and (animation-timeline: --kiem-cover) {
    [data-scroll="cover-flow"] {
      --_kiem-slot: var(--kiem-cover-size, clamp(28%, 20rem, 49%));
      scroll-behavior: smooth;
    }
    [data-scroll="cover-flow"] > * {
      view-timeline: --kiem-cover inline;
      view-timeline-inset: calc((100% - var(--_kiem-slot)) / 2);
    }
    [data-scroll="cover-flow"] > * > :only-child {
      width: 150%;
      animation: kiem-scroll-cover-flow auto linear both;
      animation-timeline: --kiem-cover;
    }
    [data-scroll="cover-flow"] > * > :only-child:is(:focus-within, :target, :has(:target)) {
      animation: none;
      z-index: 11;
    }
    @keyframes kiem-scroll-cover-flow {
      from {
        z-index: 1;
        transform: perspective(65rem) rotateY(calc(-1 * var(--kiem-cover-angle, 55deg))) scale(.8);
      }
      50% { z-index: 10; transform: perspective(65rem) rotateY(0deg) scale(1); }
      to {
        z-index: 1;
        transform: perspective(65rem) rotateY(var(--kiem-cover-angle, 55deg)) scale(.8);
      }
    }
  }
}`,

  // One full-width slide per stop. A sibling nav with one link per slide
  // can follow the same timeline without measuring slides in JavaScript.
  'scroll:carousel': `@media screen {
  [data-scroll="carousel"] > :first-child {
    display: flex;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scroll-snap-type: inline mandatory;
    & > * {
      box-sizing: border-box;
      flex: 0 0 100%;
      min-width: 0;
      margin: 0;
      scroll-snap-align: center;
    }
  }
}
@media screen and (prefers-reduced-motion: no-preference) {
  [data-scroll="carousel"] > :first-child { scroll-behavior: smooth; }
  @supports (timeline-scope: --kiem-slides) and (scroll-timeline: --kiem-slides inline) and (animation-timeline: --kiem-slides) {
    [data-scroll="carousel"]:has(> :first-child + nav) {
      timeline-scope: --kiem-slides;
      & > :first-child { scroll-timeline: --kiem-slides inline; }
      & > nav {
        position: relative;
        &::before {
          content: "";
          position: absolute;
          inset: auto 0 0;
          height: var(--kiem-carousel-line, 3px);
          background: currentColor;
          pointer-events: none;
          transform-origin: left;
          animation: kiem-scroll-track auto linear both;
          animation-timeline: --kiem-slides;
        }
        &:dir(rtl)::before { transform-origin: right; }
      }
    }
    @keyframes kiem-scroll-track { from { scale: 0 1; } to { scale: 1 1; } }
    @supports (animation-range: 0% calc(100% * sibling-index() / sibling-count())) {
      [data-scroll="carousel"] > :first-child + nav > a:not(:only-child) {
        --_kiem-step: calc(100% / (sibling-count() - 1));
        --_kiem-center: calc((sibling-index() - 1) * var(--_kiem-step));
        animation: kiem-scroll-current auto linear;
        animation-timeline: --kiem-slides;
        animation-range: calc(var(--_kiem-center) - var(--_kiem-step) / 2)
                         calc(var(--_kiem-center) + var(--_kiem-step) / 2);
      }
      @keyframes kiem-scroll-current {
        from, to { background-color: var(--kiem-carousel-active, color-mix(in srgb, currentColor 12%, transparent)); }
      }
    }
  }
}`,

  'scroll:parallax': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view(block)) {
    @keyframes kiem-scroll-parallax {
      from, to { scale: 1.17; }
      from { translate: var(--kiem-parallax-from, 0 -8%); }
      to { translate: var(--kiem-parallax-to, 0 8%); }
    }
    img[data-scroll="parallax"]:not(:target, :focus-within, :any-link:focus-within img) {
      animation: kiem-scroll-parallax auto linear both;
      animation-timeline: view(var(--kiem-parallax-axis, block));
    }
  }
}`,

  'scroll:turn': `@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view(inline)) {
    @keyframes kiem-scroll-turn {
      from { transform: rotateX(var(--kiem-turn-tilt, 0deg)) rotateY(calc(var(--kiem-turn-angle, 0deg) + 180deg)); }
      to { transform: rotateX(var(--kiem-turn-tilt, 0deg)) rotateY(calc(var(--kiem-turn-angle, 0deg) - 180deg)); }
    }
    [data-scroll="turn"]:not(:focus-within, :target, :has(:target)) {
      animation: kiem-scroll-turn auto linear both;
      animation-timeline: view(inline);
    }
  }
}`,
} as const

// Within a carousel, the crop should follow the slide rather than page scroll.
// This rule ships only when both presets are present.
export const carouselParallax = `[data-scroll="carousel"] > :first-child {
  --kiem-parallax-axis: inline;
  --kiem-parallax-from: -8% 0;
  --kiem-parallax-to: 8% 0;
}`
