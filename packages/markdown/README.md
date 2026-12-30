# @kiemlabs/markdown

Render trusted Markdown in Kiem. Run `kiem add markdown` to install the matching
version of `@kiemlabs/markdown` as a development dependency. Existing projects
with `"markdown": true` keep that flag.

Write a page in `src/pages/notes.md`, or import a document in a static loader.
For example, save a biography in `src/content/intro.md` and use it in
`src/pages/index.page.ts`.

```ts
import intro from '../content/intro.md'

export function load() {
  return { intro }
}
```

```html
<article data-markdown="intro" />
```

The full fragment preserves its heading. If your template renders its own
title, use `{{ intro.title }}` and `data-markdown="intro.body"`. The title
comes from metadata or the opening H1. Declare metadata in YAML frontmatter
or a matching `intro.json`. A field can have only one owner. Relative assets
inside `public/` resolve from the document, even on nested pages.

For TypeScript, add `/// <reference types="kiem/documents" />` to a project
declaration file when the framework is installed under its `kiem` alias.
Document imports are build-only. Keep raw source and private metadata out of
the template. The existing `?raw` imports and the renderer remain available
for trusted static loaders.

```ts
export function load({ markdown }) {
  return { post: markdown('**Next train** at 10:30') }
}
```

```html
<article data-markdown="post" />
```

Raw HTML is preserved. Use only trusted author content. Request-time loaders
do not receive the renderer. The internal content hook can change during alpha.

To remove the integration, convert Markdown routes and fragments to regular
templates first. Remove the flag and dependency, then run `kiem check`.
