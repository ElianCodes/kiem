# @kiemlabs/markdown

Render trusted Markdown in Kiem. Use the same alpha version as the framework.
Install `@kiemlabs/markdown` as a development dependency, then run
`kiem add markdown`. Existing projects with `"markdown": true` keep that flag.

Write a page in `src/pages/notes.md`, or return a fragment from a static loader.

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
