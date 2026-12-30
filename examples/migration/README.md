# Migrate one article and its homepage

Start with two URLs whose behavior you know. This example keeps the article
static and adds one optional preference to the homepage. It works without a
CSS framework or server adapter.

## Choose a starting point

- **New project, minimal starter.** Run `npm create kiem notebook`, choose
  `minimal`, install dependencies and open `notebook`. Copy the example's
  `src`, `public` and `kiem.config.json` into that fresh project, replacing its
  sample homepage. Keep your generated `package.json` and lockfile.
- **Demo starter.** Follow [the schedule guide](https://kiem.build/guide/#start)
  for a counter and a list. A generated project has its own files and scripts.
- **Existing project.** Copy the layout first. Use a disposable branch and
  preserve your current pages, assets, configuration and canonical origin.
  [Add one page](https://kiem.build/docs/cli/#extend) and compare the output
  before moving the rest of the site.
- **Unexpected result.** Find the [binding](https://kiem.build/docs/diagnostics/#scope),
  then check [the route](https://kiem.build/docs/troubleshooting/#paths).
  A failed check can point at generated HTML. Inspect the built page at that line.

In the generated project, run these commands from its root.

```sh
npm run kiem -- routes
npm run kiem -- check --links --static
npm run kiem -- check /notes --max-js 0
npm run kiem -- why / --js
npm run build
npm run preview
```

**Framework checkout.** Run `npm ci` and `npm run build` at the repository root.
Use the local CLI with `--root examples/migration` instead of project scripts.

```sh
node bin/kiem.mjs check --root examples/migration --links --static
node bin/kiem.mjs check /notes --root examples/migration --max-js 0
node bin/kiem.mjs why / --js --root examples/migration
node bin/kiem.mjs build --root examples/migration
node bin/kiem.mjs preview --root examples/migration
```

## From an Astro project

| Starting point | Kiem files and checks |
| --- | --- |
| File routes and dynamic paths | [Route discovery](https://kiem.build/docs/routing/#files) uses `src/pages`. Use a matching loader and `paths()` for generated URLs. An underscore remains public. Keep drafts outside route and public directories ([#58](https://github.com/Kiemlabs/kiem/issues/58)). |
| Components, layouts and head slots | Use flat PascalCase filenames in `src/components` and `src/layouts`. Names share one namespace. [Notebook.kiem](src/layouts/Notebook.kiem) owns the document. Each page fills a named head slot. |
| Frontmatter and shared lists | Move computed values into sibling `.page.ts` loaders. Share typed values in [site.ts](src/site.ts) or use the [collection recipe](https://kiem.build/docs/routing/#collection) for lists and detail pages. |
| Tailwind | Use `kiem add tailwind` and keep complete class names in scanned files. Select a complete class from your loader. |
| Markdown outside routes | Enable Markdown and [render a fragment](https://kiem.build/docs/styling/#fragments). A fragment can stay private to its consuming templates. |
| Assets and images | Keep existing URLs in `public`. Check [responsive image candidates](https://kiem.build/docs/styling/#images) and inspect real browser selections. Source-only files need a deliberate copy or encoder. |
| Canonical URLs and indexing | Replace `https://example.org` in the project config. Inspect each canonical link, robots directive and sitemap URL separately. A `noindex` page is still public. Bind a boolean for conditional output. The string `"false"` is truthy ([#57](https://github.com/Kiemlabs/kiem/issues/57), [#48](https://github.com/Kiemlabs/kiem/issues/48)). |

## Try the site in a browser

Check [Baseline](https://web.dev/baseline) and your visitor requirements when
choosing an enhancement. Use preview for the network comparison. Dev adds
its own client.

1. Disable JavaScript. Follow the skip link to the main landmark, then reload
   and tab to the menu. Use Enter or Space on the [native disclosure](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/details).
   The browser supplies the toggle and keyboard interaction. The links are
   present in the HTML, with one `aria-current="page"` computed by the loader.
   Keep the focus outline. For custom behavior see [local state](https://kiem.build/docs/state/#disclosure).
2. Inspect `/` and `/notes/` in Elements and view source. Compare titles,
   descriptions, canonical URLs and the article’s intentional `noindex`.
   Inspect the generated `sitemap.xml`. Remove the flag in `src/site.ts` when
   you are ready to index the article. Rebuild and compare again.
3. At two widths inspect the [picture](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/picture)
   element's child `img.currentSrc` and the Network panel. The browser selects one
   decorative illustration with empty alt text. The linked notebook icon
   has an accessible name. The fallback image has dimensions. CSS uses a
   [container query](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries)
   to place the illustration beside the text when it fits. The default stack
   remains readable without that feature. There is no animation.
4. Enable JavaScript on the homepage. [The module](public/preference.js)
   reveals a labelled form and lets you change line length. Enter 15 and
   submit. Native validation keeps the field editable. Try 45, then reload.
   Block [local storage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)
   and try another width. The change still works until you leave. Without
   the module the default CSS width applies and no inactive form appears.
   For a server submission see the [native form and validation recipe](https://kiem.build/docs/forms/#form).
5. Compare `kiem why / --js` with the direct module response in Network.
   The report counts uncompressed direct JS per page. The article loads
   no script. To keep both pages at zero, remove the homepage script tag
   and the optional form, then rerun the checks.
