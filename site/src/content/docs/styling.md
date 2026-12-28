# CSS, assets & Markdown

Use ordinary stylesheets, generate utilities with Tailwind or add a Markdown page.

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

## [Add Tailwind CSS](#tailwind)

Run `kiem add tailwind`. Kiem scans the source tree, compiles Tailwind v4 with Oxide and inserts a link to `/_kiem/tailwind.css`. Write complete utility names so the scanner can find them. A custom theme is optional.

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

Import the file as text. The adapter returns a rendered value that Kiem can insert into the page.

```ts src/pages/garden.page.ts
import type { MarkdownRenderer } from 'kiem/types'
import intro from '../content/intro.md?raw'

export function load({ markdown }: { markdown: MarkdownRenderer }) {
  return { intro: markdown(intro) }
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
