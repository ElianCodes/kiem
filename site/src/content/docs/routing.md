# Routes & loaders

Turn files into URLs, generate one page per record and handle missing pages.

## [Map a filename to a URL](#files)

Use `.kiem` or `.html` in `src/pages`. A terminal `index` segment maps to the containing directory. The loader can end in `.page.ts`, `.page.js` or `.page.mjs`. Use one loader per page.

```text Examples
src/pages/index.kiem         /
src/pages/notes/index.kiem   /notes/
src/pages/notes/[slug].kiem  /notes/basil/
src/pages/404.kiem           /404.html
src/pages/500.kiem           /500.html
```

## [Keep drafts out of public routes](#drafts)

An underscore is part of a URL. For example, `src/pages/_blog/index.kiem` publishes `/_blog/`. An API such as `src/pages/api/_preview.ts` also registers a route with a server adapter. Discovery skips dot-prefixed entries. Static pages can also come from Markdown when enabled. Files in `public/` are copied as assets.

Keep unpublished work in a separate directory such as `drafts/` at the project root. If you use `paths()`, filter draft records before returning the list and before rendering links. A sitemap omission or a robots tag cannot prevent direct access.

Before deploying a migrated site, run `kiem routes`. Review each `UNDERSCORE_ROUTE` warning. The command shows one example per source file and leaves intentional URLs alone. Move draft templates, matching loaders, API handlers and private assets out of the published directories. Run `kiem routes` again, rebuild, restart preview and request the old URLs. Confirm they return 404. Remove stale files on the host as part of deployment.

## [Enumerate dynamic paths](#generate)

For a collection of notes or blog posts, generate one static URL per entry. Run `kiem make page 'notes/[slug]'`. For a static route, `paths()` returns one object per URL. Each value is one decoded string containing letters, numbers, underscores or hyphens. Kiem calls `load()` for each entry.

Since alpha.10, Kiem also accepts single spaces between words. For example, return `{ slug: 'sweet basil' }` for `/notes/sweet%20basil/`. Read the decoded value in `params.slug` and use the static loader's `path` for links. A request pattern now owns these URLs too. Check for overlapping redirect sources when upgrading.

Use `v1-2` as a slug and `v1.2` as the displayed version. Dots and encoded separators are invalid in named parameters. For deeper URLs, add a second route such as `notes/[slug]/[chapter].kiem`. Kiem does not support `[...slug]`.

```ts src/pages/notes/[slug].page.ts
const notes = [
  { slug: 'basil', title: 'Sow basil' },
  { slug: 'peas', title: 'Support climbing peas' },
]
export function paths() {
  return notes.map(({ slug }) => ({ slug }))
}
export function load({ params }: { params: { slug: string } }) {
  const note = notes.find((item) => item.slug === params.slug)
  if (!note) throw new Error('Missing note ' + params.slug)
  return { note }
}
```

### Overlap independent static loaders

The development checkout can render several static paths at once. For example, merge `"renderConcurrency": 4` into `kiem.config.json` if each page waits for a separate read. The default is `1`. Use an integer from `1` through `16`. Builds and checks wait for each batch to finish and process results in discovery order. The setting leaves `paths()`, dev traffic and request handlers alone.

Keep `1` if loaders rely on earlier writes, mutate shared data or need exclusive access. An upstream service may also limit requests per second. The setting only limits simultaneous page renders, and each loader can make several requests. A failed batch still finishes the loaders that started. Prefer independent reads and put ordered writes outside `load()`.

## [Read a record](#render)

A single template produces both pages. Run `kiem routes` to confirm the concrete URLs. Inspect `/notes/basil` to find its source file and loader.

```kiem src/pages/notes/[slug].kiem
<article>
  <h1>{{ note.title }}</h1>
  <a href="/">All notes</a>
</article>
```

## [Build a Markdown collection](#collection)

Starting with alpha.10, run `kiem add blog --dry-run` and `kiem add blog`. Add `src/content/blog/first-talk.md` with an opening H1 and a date in frontmatter or in `first-talk.json`. The index and article templates receive `posts` and `post` automatically. Run `kiem add docs` for ordered reference pages, previous and next links, and heading outlines. Bind local JSON under `data` in the config for a simple portfolio. See [content publishing](https://github.com/Kiemlabs/kiem/blob/main/docs/content-publishing.md) for all settings and template bindings.

The [blog example](https://github.com/Kiemlabs/kiem/tree/main/examples/blog) keeps draft posts out of the list, article routes and tag archives. It uses ordinary TypeScript in the project. Kiem has no collection API to import.

Run these commands from a built framework checkout. Open the homepage and follow both tags to see how one post can appear in several archives.

```shell Terminal
node examples/blog/feed.mjs
npm run kiem -- check --root examples/blog --static --links --max-js 0
npm run kiem -- dev --root examples/blog
```

Pair `src/content/Basil.md` with `Basil.json`. Set `"draft": true` in the JSON file to remove the article from all three views. An empty collection still renders a homepage. Keep unpublished files outside `src/pages` and `public`. Only serve the built output publicly.

The shared [posts module](https://github.com/Kiemlabs/kiem/blob/main/examples/blog/src/posts.ts) reads trusted Markdown and metadata with eager Vite globs. It validates the metadata and selects published records before any loader runs. The homepage lists those records. The article loader uses the same records to generate URLs and look up a post by slug. Only the detail page renders Markdown.

```ts src/pages/blog/[slug].page.ts
import { posts, bySlug, card } from '../../posts'
import type { LoadContext } from 'kiem/types'

export function paths() {
  return posts.map(({ slug }) => ({ slug }))
}

export function load({ params, markdown }: LoadContext) {
  const post = bySlug.get(params.slug)
  if (!post) throw Error('Missing published post ' + params.slug)
  if (!markdown) throw Error('Enable Markdown in kiem.config.json')
  return { image: card(post.slug), post, body: markdown(post.content) }
}
```

Enable Markdown in the project and [render the fragment](/docs/styling/#fragments) in the article template. Changing a shared import invalidates the dependent loaders in dev. Rebuild and redeploy to update a static host. If your articles already use frontmatter, parse it in the posts module and map the fields to the example's entry type.

For optional Open Graph social cards, run `npm ci --prefix examples/images` and enable `examples/blog/src/cards.json` in the checkout. Run `node examples/run.mjs blog check --links` and `node examples/run.mjs blog build`. The project writes a default 1200×630 PNG and one per published slug. Set the site origin for absolute image links. Update the font revision when changing local fonts. No image library is required for the default blog.

## [Publish translations of a blog or docs site](#languages)

This feature needs a development checkout after alpha.11. Keep an existing English article at `src/content/blog/sowing.md` and add a Dutch edition at `src/content/blog/sowing.nl.md`. Both files represent the same article. Only configured suffixes count. Preview which filenames would change before enabling this convention.

```shell Terminal
npm run kiem -- i18n init --locales en,nl,fr
npm run kiem -- i18n init --locales en,nl,fr --write
```

The first locale is the default. Keep your existing blog or docs settings and edit the new section. For example, the following configuration publishes English without a prefix and uses a different collection URL in Dutch.

```json kiem.config.json
{
  "site": "https://example.org",
  "blog": { "rss": true },
  "i18n": {
    "default": "en",
    "locales": ["en", "nl", "fr"],
    "prefix": "except-default",
    "bases": { "blog": { "nl": "/artikels" } },
    "shared": ["date", "author"]
  }
}
```

Give the Dutch file its own title, body and optional slug. With `slug: basilicum-zaaien`, its URL is `/nl/artikels/basilicum-zaaien/`. Only the selected fields can come from the published default. Withdrawing the English post means the Dutch file needs its own date. Each edition decides whether it is a draft. No French file means no French URL for this article.

Add a language switch to the detail template. Kiem supplies published destinations in configured order, sets the language and direction and emits canonical and reciprocal alternate links when the site has an origin. This needs no client script.

```html src/pages/blog/[slug].kiem
<nav aria-label="Languages">
  <a data-each="language of translations"
     data-bind-href="language.href"
     data-bind-hreflang="language.locale"
     data-bind-aria-current="language.current">{{ language.name }}</a>
</nav>
```

For docs, use `bases.docs` with the same locale keys. A relative Markdown link such as `[Routes](./routes.md#files)` resolves to the current edition and checks its heading. Pin `docs.version` for one version per build and inspect the published route with `kiem inspect /docs/start/ --locale nl --docs-version v1`.

On main after alpha.12, use `"titles": { "blog": { "nl": "Nieuws" }, "docs": { "nl": "Handleiding" } }` inside `i18n` to [translate a collection title](https://github.com/Kiemlabs/kiem/blob/main/docs/localized-content.md#translate-the-collection-title). The same titles appear in the Dutch RSS feed and docs text index. Keep individual article and topic titles in Markdown.

### Translate short labels

Mark a text-only element with `<span data-i18n="nav.home">Home</span>`. Run `kiem i18n extract` to preview additions. Use `kiem i18n extract --write` to add missing keys. Enter translations in `src/locales/nl.json` and review each label with `kiem i18n review --locale nl --key nav.home --write`. Translation strings render as escaped text. A missing label keeps its original language and text.

Use `kiem i18n status --json` to see unavailable pages and the source ranges for missing, stale or unreviewed labels. `kiem check --i18n` makes message warnings fail a check. It never requires a missing article to be published.


## [Publish a static RSS feed](#rss)

Starting with alpha.10, set `"site": "https://example.org"` and `"blog": { "rss": "/blog.xml" }`. The preset uses the same published records for HTML and RSS. It regenerates the feed on dev requests and during a build. Keep the existing URL or set `guid` on migrated entries. An existing public file with the same name is a conflict.

The [blog example](#collection) generates RSS from the same published posts as the archive. From the framework checkout, run the trusted project script before each build.

```sh
node examples/blog/feed.mjs
npm run kiem -- build --root examples/blog
npm run kiem -- preview --root examples/blog
```

Open `/blog.xml` in preview. The shared layout links to it with `rel="alternate"` and `type="application/rss+xml"`. The static file is served as `application/xml`. The script refuses to overwrite a custom or edited `public/blog.xml`.

Run the script before starting dev and repeat it after adding, changing or deleting posts. Kiem does not watch or regenerate this feed for you. Keep the original site origin and article paths to preserve URL-based GUIDs. Set `publishedAt` to a timestamp like `2026-03-01T10:00:00+02:00` for exact ordering. A date alone means midnight UTC.

## [Handle missing pages](#missing)

Create a static `404.kiem` page to emit `404.html`. The dev server and Node preview return it with HTTP status 404 for unmatched page URLs. On a static host, select this file as the error document.

```kiem src/pages/404.kiem
<h1>We could not find this note.</h1>
<a href="/">Browse the garden</a>
```

See [Error pages](/docs/error-pages/) for a complete 404 template, host configuration and tests. When a request route matches but a record is missing, [return a 404 response from the loader](/docs/error-pages/#response).

Starting with **Kiem 0.0.1-alpha.4**, [create a static 500 page](/docs/error-pages/#server-error) for uncaught errors on a request page.
