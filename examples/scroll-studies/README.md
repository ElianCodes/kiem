# Scroll studies

Fifteen patterns from [Bramus’ Scroll-driven Animations](https://scroll-driven-animations.style/), explored through ten Kiem components and six original landscape prints. The [Motion RFC](../../docs/rfcs/native-motion.md) describes the experimental flag and browser fallbacks.

## Try it

Run these commands in the repository root after installing the dependencies.

```sh
npm run demo:scroll
node bin/kiem.mjs check --root examples/scroll-studies --static --links --max-js 0
node bin/kiem.mjs why /directory --root examples/scroll-studies --motion --source
```

Open `examples/scroll-studies/dist/Kiem-Scroll-Studies.html` in a browser. The cover folds into the header as you scroll. Choose **Index** to jump to a study and **View source** to compare its template and styling. Expand **How Kiem does it** for the generated CSS. The standalone file embeds every stylesheet and print. The external references require a connection.

For the individual routes, use `node bin/kiem.mjs dev --root examples/scroll-studies`. The loader uses the compiler in this checkout to display each component's presets. The export checks those snippets against the actual per-route CSS files. Run the export again after a regular build replaces `dist/`.

## What to try

| Route | Patterns from Bramus | What Kiem handles | Motion CSS |
| --- | --- | --- | ---: |
| `/opening` | [Reading line](https://scroll-driven-animations.style/demos/progress-bar/css/), [cover](https://scroll-driven-animations.style/demos/cover-to-fixed-header/css/), [header shadow](https://scroll-driven-animations.style/demos/shrinking-header-shadow/css/) | `progress` tracks reading while `fold` collapses the header to its navigation bar. | 2,148 B |
| `/reveal` | [Image reveal](https://scroll-driven-animations.style/demos/image-reveal/css/) | `data-scroll="curtain"` clips the print and keeps its caption visible. | 550 B |
| `/directory` | [Contact list](https://scroll-driven-animations.style/demos/contact-list/css/), [scroll shadows](https://scroll-driven-animations.style/demos/scroll-shadows/css/) | `shadows` follows the list while `fly-through` follows each row. | 1,650 B |
| `/carousel` | [Steps](https://scroll-driven-animations.style/demos/horizontal-carousel/css/), [markers](https://scroll-driven-animations.style/demos/carousel-with-markers/css/), [moving crop](https://scroll-driven-animations.style/demos/parallax-carousel/css/) | `carousel` tracks the slides and links. `parallax` pans each image. | 2,710 B |
| `/flow` | [Cover Flow](https://scroll-driven-animations.style/demos/cover-flow/css/) | `cover-flow` rotates the child inside each stable snap target. | 2,072 B |
| `/stack` | [Stacking cards](https://scroll-driven-animations.style/demos/stacking-cards/css/) | `stack` reads the index and count on the list items. | 1,298 B |
| `/strip` | [Horizontal section](https://scroll-driven-animations.style/demos/horizontal-section/css/) | `horizontal` measures each panel and the number of siblings. | 1,781 B |
| `/columns` | [Reverse columns](https://scroll-driven-animations.style/demos/reverse-scroll/css/) | `reverse-columns` moves the decorative copies. The center column keeps the original reading order. | 945 B |
| `/objects` | [3D shoe explorer](https://scroll-driven-animations.style/demos/3d-shoe-explorer/css/) | `turn` rotates the six-sided CSS box inside the horizontal scroller. | 578 B |
| `/timeline` | [Milestone timeline](https://scroll-driven-animations.style/demos/baseline-newly-available/css/) | `milestone` fills the dots. `fade-up` and `zoom-in` animate the entries and final print. | 1,570 B |

All routes are static and ship 0 B browser JS. The last column counts only Kiem's generated, uncompressed CSS per standalone route. The overview emits 15 of the 19 presets in one 15,104 B file (2,986 B gzipped) and links 34,616 B of CSS in total. The markup, source listings and images have separate costs.

## Try a seventh card

Run `npm run demo:motion` and open `examples/motion/dist/Kiem-Stack-Playground.html`. In **Data**, add `"Portus Ganda"` after `"Patershol"`. Compare **Motion CSS** before and after the edit. The same 1,298 B sheet handles both lengths. Remove `data-scroll="stack"` from the list to return to 0 B of generated CSS.

## Design notes

- The [first gallery](https://github.com/ElianCodes/ElianCodes-frontend/tree/d6e33a4e69780733166e0ac03d0586949e677ba4/public/demos/kiem-scroll) had 280 lines across the handwritten animation blocks, including the feature checks. All ten studies now put their motion in the template. The authored CSS still supplies the layout and artwork. See the [measurements](../../docs/rfcs/native-motion.md#cost-of-the-abstraction).
- Keep a direct `nav` first in the folding header and match `--kiem-fold-height` to it. Style each decorative milestone separately from its text.
- Keep the stack’s direct children as list items. Tune `--kiem-stack-gap`, `--kiem-stack-top` or `--kiem-stack-scale` as needed. The horizontal strip accepts the panels directly. Both effects require sibling functions and fall back to normal flow for focus, hidden children or missing support.
- Give the carousel’s first child one full-width slide per link in the following nav. Keep each parallax image in a clipped frame. A standalone parallax follows the block axis. Use `--kiem-cover-angle` to adjust the rotation on the separate Cover Flow track.
- The stack and horizontal strip use sibling counts. Remove unused children with `data-if` to keep those counts accurate. Keep each card short enough to read and hide only decorative copies in the column layout.
- Check keyboard navigation to plates 01 and 06, a partially scrolled list, and a narrow viewport. Reverse the scroll mid-stack and mid-strip. Check reduced motion and a browser without timelines. Partial feature support can produce different results across browsers. No polyfill runs.

Original examples by Bramus, [Apache License 2.0](BRAMUS-LICENSE.txt). These studies use new Kiem templates, artwork and layouts with reworked CSS. Bramus credits [CodyHouse](https://codyhouse.co/tutorials/how-stacking-cards) for the original stacking cards idea.
