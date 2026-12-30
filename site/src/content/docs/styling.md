# CSS, assets & Markdown

Link stylesheets and images, try experimental Motion, generate Tailwind utilities or add a Markdown page.

## [Link public files](#public)

Place the stylesheet at `public/style.css`. Use a root-relative path so nested pages still find it. Files in `public` keep their filenames. The `/_kiem/` directory belongs to Kiem.

```kiem Inside the document head
<link rel="stylesheet" href="/style.css">
<link rel="icon" href="/mark.svg" type="image/svg+xml">
```

Files under the top-level `public/.well-known/` directory are public too. Keep credentials outside it. Other dot-prefixed entries, including hidden descendants, are skipped. Preview and the Node adapter serve `.md` as `text/markdown` and `/.well-known/api-catalog` as `application/linkset+json`. Set equivalent headers on a static host if needed.

> Run `kiem why / --css` to see direct links, inline style sizes and the generated Tailwind stylesheet.

## [Serve responsive images](#images)

Use literal HTML for local files in `public`. The browser chooses a candidate from the layout width and device pixel ratio. Keep a working fallback and set dimensions to reserve space.

```kiem A photo up to 800 CSS pixels wide
<picture>
  <source type="image/webp" srcset="/hill-400.webp 400w, /hill-800.webp 800w"
    sizes="(max-width: 800px) 100vw, 800px">
  <img src="/hill.jpg" width="800" height="450" alt="Sunset above the green hills"
    style="width: 100%; max-width: 800px; height: auto">
</picture>
```

Give a linked image an accessible name and use `alt=""` for decoration. Keep the hero in initial HTML. Reserve `fetchpriority="high"` for a confirmed critical image and use `loading="lazy"` further down. Check `currentSrc` at several viewport widths. Run [local link checks](/docs/cli/#links) to find missing candidates.

The [optional example](https://github.com/Kiemlabs/kiem/tree/main/examples/images) generates WebP files and literal markup using Sharp. Install it separately with `npm ci --prefix examples/images`, then run `node examples/images/prepare.mjs` before building the example. Kiem does not resize images automatically. Keep `srcset` literal. Binding an arbitrary string with `data-bind-srcset` is rejected.

## [Try a scroll-driven animation](#motion)

[Open the prints in the playground](https://play.kiem.build/#motion). Scroll slowly until the second print starts to rise. Stop halfway. The print stops too. Scroll back up and the effect reverses. Change `fade-up` to `zoom-in`, then open **Motion CSS** to see what changed.

Motion is experimental and off by default. This example turns it on for you. Switch **Settings → Motion** off to compare. **Copy link** remembers that choice along with your template, data and CSS.

To try it locally, [enable Motion](/docs/cli/#motion) with `npm run kiem -- add motion` in a project using `0.0.1-alpha.7` or later. Put this paragraph inside the homepage’s `main`. The margin gives even a short page room to scroll.

```kiem src/pages/index.kiem · inside main
<p data-scroll="fade-up" style="margin-block: 100svh">
  Meet me by the river in Ghent.
</p>
```

Run `npm run dev` and scroll the page. Only `data-scroll="fade-up"` controls the effect. The browser tracks the paragraph as it enters the viewport using a CSS `view()` timeline. With `prefers-reduced-motion: reduce` or without support for this timeline the paragraph stays in place. Remove the extra margin when your page is long enough.

## [Choose a Motion preset](#presets)

Each link opens a [Motion example](/motion/). Put the attribute on an HTML element inside your template. Use a literal value. To choose between effects with data, put `data-if` on separate elements. A component call, a slot outlet, a bound preset or two animations on one element produce `INVALID_MOTION`.

**Follow the document or an element**

- [`data-scroll="fade-up"`](/motion/#scroll-fade-up) lifts an element by 3rem and fades it in from 18% opacity. The fade covers the first 32% of its journey through the scroll container. Leave room to scroll past the element so it can reach full opacity.
- [`data-scroll="zoom-in"`](/motion/#scroll-zoom-in) scales an element from 92% to full size.
- [`data-scroll="progress"`](/motion/#scroll-progress) draws a reading line in the current text color. Use an empty `div` or `span` with `aria-hidden="true"` near the start of the body.
- [`data-scroll="fold"`](/motion/#scroll-fold) shrinks a `header` to its first child, a `nav`. Other direct children can be an `h1`, an `hgroup` or an `img` with empty alt text. Match `--kiem-fold-height` to the navigation height.
- [`data-scroll="milestone"`](/motion/#scroll-milestone) fills a decorative `span` as it passes. Set the dot’s size, shape and final color in CSS. Keep its label separate.

**Scroll through a list**

- [`data-scroll="stack"`](/motion/#scroll-stack) sticks and scales the cards in an `ol` or `ul`. Use at least two direct `li` children. [Add a seventh stop in Data](https://play.kiem.build/#stack) without changing the CSS.
- [`data-scroll="fly-through"`](/motion/#scroll-fly-through) moves an `li` as it enters and leaves a list.
- [`data-scroll="shadows"`](/motion/#scroll-shadows) marks edges with more content. Give the `ol`, `ul`, `div`, `section`, `aside`, `article` or `nav` a maximum height and `overflow-y: auto`.

**Display images and panels**

For `carousel`, `horizontal` and `reverse-columns`, use a `section`, `div`, `article` or `aside` as the wrapper.

- [`data-scroll="curtain"`](/motion/#scroll-curtain) uncovers an `img` from the center. Keep the caption outside the image.
- [`data-scroll="parallax"`](/motion/#scroll-parallax) pans an `img` inside a clipped frame. Inside a carousel it follows the slides sideways.
- [`data-scroll="carousel"`](/motion/#scroll-carousel) snaps slides inside the wrapper’s first child. A `nav` immediately after it can track progress with one link per slide.
- [`data-scroll="cover-flow"`](/motion/#scroll-cover-flow) rotates covers into view. Give each direct child of the `ul`, `ol` or `div` one element to rotate.
- [`data-scroll="turn"`](/motion/#scroll-turn) rotates a `div`, `figure` or `article` in a horizontal scroller.
- [`data-scroll="horizontal"`](/motion/#scroll-horizontal) moves panels sideways as the page scrolls down. Use at least two direct children, one per panel.
- [`data-scroll="reverse-columns"`](/motion/#scroll-reverse-columns) reverses the travel of direct children with `aria-hidden="true"`. Use decorative copies only. Keep the original content accessible.

**Play once or respond to a control**

- [`data-reveal="fade-up"`](/motion/#reveal-fade-up) plays once when an element enters view, even if you stop scrolling. It requires CSS animation triggers.
- [`data-motion="expand"`](/motion/#motion-expand) animates a `details` element to its natural height. Give it a `summary`.
- [`data-motion="fade-up"`](/motion/#motion-fade-up) animates a `dialog` or an element with a literal `popover` attribute. Provide controls to open and close it.
- [`data-place="bottom-start"`](/motion/#place-bottom-start) positions a `popover` beside its button. Match the button’s `popovertarget` to the panel’s `id`. Placement can accompany one animation and stays active with reduced motion.

Keep the underlying content and controls usable without animation. For example, stacking and horizontal travel need CSS sibling functions. Without them, the elements stay in document order. Focus inside either group also restores that layout. Use `data-if` to omit items, since CSS counts hidden siblings too.

## [Inspect the generated Motion CSS](#motion-css)

Run `npm run kiem -- why / --motion --source` to trace the homepage’s rules to their template locations. Motion adds no browser JavaScript. You supply the design and layout. The generated CSS lives in `@layer kiem-motion`, so your unlayered styles can override it.

- **Static pages** get one rule set per preset that actually rendered. A hundred cards with the same effect share its CSS. Remove its last use and the rule disappears. Pages with the same combination share one stylesheet.
- **Request pages** get one prebuilt stylesheet containing every preset the route can use. The reported bytes are an upper bound. A response with no effects skips the link. A response with any effect links the whole sheet.

Kiem finds presets in templates and standalone Markdown pages. For HTML inserted with `data-markdown`, put the attribute on the surrounding template element.

## [Add Tailwind CSS](#tailwind)

Run `kiem add tailwind`. Kiem scans the source tree, compiles Tailwind v4 with Oxide and links the same stylesheet from static and request pages. Write complete utility names so the scanner can find them.

A build emits `/_kiem/tailwind-<hash>.css`. The hash changes when the compiled CSS changes. Use `kiem why / --css` to see the generated URL and byte count. Remove any hand-written link to `/_kiem/tailwind.css`. Only the dev server uses that stable URL, recompiling on demand and sending `Cache-Control: no-store`.

For an optional theme, add this file.

```css src/styles/tailwind.css
@theme {
  --color-leaf: #2a6847;
}
```

> Use `class="text-leaf"` in your markup. Kiem supplies the Tailwind import.

## [Write a Markdown page](#markdown)

Run `kiem add markdown`. Every `.md` file under `src/pages` becomes a route. The example below builds to `/notes/`. Use trusted content. Markdown supports raw HTML and renders inside a `<main>` element.

```text src/pages/notes.md
# Notes

Plant **basil** after the last frost.

[Back home](/)
```

> Use a `.kiem` page for bindings. Double braces in Markdown stay literal.

## [Render Markdown inside a Kiem page](#fragments)

The guide and these reference articles use the same Markdown adapter. A static loader can render a trusted local file inside a component, layout or page. Enable Markdown with `npm run kiem -- add markdown`. Keep the source outside `src/pages` when you only need a fragment.

```text src/content/intro.md
## Garden notes

Plant **basil** after the last frost.
```

Starting with alpha.10, import the document directly. Add `/// <reference types="kiem/documents" />` to a project declaration file with the starter's package alias. On alpha.9, import `../content/intro.md?raw` as text and call `markdown(intro)` inside a static loader.

```ts src/pages/garden.page.ts
import intro from '../content/intro.md'

export function load() {
  return { intro }
}
```

Use `data-markdown` to fill the article. In a `.kiem` template, the shorthand below produces the same HTML as `<article data-markdown="intro"></article>`. Kiem adds the closing tag after the rendered Markdown.

```kiem src/pages/garden.kiem
<main>
  <h1>Growing herbs</h1>
  <article data-markdown="intro" />
</main>
```

Visit `/garden/` and check the route with `npm run kiem -- check /garden --static --max-js 0`.

> Render trusted author files only. Markdown permits raw HTML. Use `data-text` for visitor input. Fragments keep `{{ bindings }}` literal and never execute MDX or template code.

## [Show a code example](#fences)

In a Markdown file, put the language and optional caption on the opening fence. This example shows a literal binding with highlighting at build time.

```text src/content/intro.md
~~~kiem src/pages/garden.kiem
<h1>{{ title }}</h1>
~~~
```

Use `markdown.blocks(source)` in a static loader to build an outline from top-level headings. Each block exposes `type` and `raw`. A heading also has `depth` and `text`. A heading inside a code fence stays inside a single code block.
