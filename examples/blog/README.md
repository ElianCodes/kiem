# A static blog from local Markdown

For automatic preparation use the [example runner](../README.md) from the repository root.
Run `node examples/run.mjs blog dev` after installing the dependencies below.
The commands below show the manual alternative.

From the repository root, install the dependencies and build Kiem once.
The example uses plain TypeScript and Vite imports. It needs no collection
package or server adapter.

```sh
npm ci
npm run build
node examples/blog/feed.mjs
npm run kiem -- check --root examples/blog --static --links --max-js 0
npm run kiem -- build --root examples/blog
npm run kiem -- dev --root examples/blog
```

Open the homepage, an article and a tag archive. Change the title in
`src/content/Basil.json` and refresh each page on the same dev server.
Edit the body in `Basil.md`. Only the article renders the body.

## Add a post

Create `src/content/Chives.json` first, then write `Chives.md` alongside it.
The filename becomes the lowercase URL segment `chives`. Keep the case of
the paired filenames identical. A JSON file alone never publishes anything.

```json
{
  "title": "Grow chives",
  "date": "2026-03-08",
  "tags": ["Herbs", "Kitchen Garden"],
  "draft": true
}
```

Change `draft` to `false` to publish. Removing the Markdown file removes the
article and any now-empty tags on the next build. Check the homepage,
`/blog/chives/`, `/blog/tags/herbs/` and `/sitemap.xml`. For a static deployment
replace the old output, including removed pages. Set your own site URL in
`kiem.config.json` before publishing.

## How it works

- [posts.ts](src/posts.ts) eagerly imports trusted local content and metadata.
  Vite tracks both globs, so edits invalidate loaders that import this module.
  Keep author files outside public directories and expose only the built site.
  The dev server is for trusted users. Markdown can contain raw HTML.
- [collection.ts](src/collection.ts) checks dates, titles, flags, slugs and tags
  even for drafts. It selects published records before building the slug map
  and tag groups. Dates sort newest first with slug as a tie breaker.
  Each tag appears once per article and keeps its first published position.
  The project maps KitchenGarden and Kitchen Garden to the same archive.
- [The homepage](src/pages/index.page.ts), [article loader](src/pages/blog/[slug].page.ts)
  and [archive loader](src/pages/blog/tags/[tag].page.ts) consume the same selection.
  With no published articles, both dynamic loaders return empty path lists.
  The homepage still renders an empty state.

If you already use frontmatter, keep your parser in posts.ts instead of
loading JSON files. Map its output to `Entry` with the original source path,
body and an explicit YYYY-MM-DD date. Resolve timezone and legacy date formats
there. Extra fields such as description stay on the post.

Run `node --test test/collection.test.mjs` to exercise the lifecycle.

## RSS

Run `node examples/blog/feed.mjs` before dev and before each check or build.
Repeat it after changing posts while dev is running, then refresh `/blog.xml`.
The script runs trusted project code through Vite. It writes the same published
records to `public/blog.xml`. It refuses to overwrite a hand-written or edited feed.
The shared layout includes a discovery link.

Set `site` to the original public origin to keep article GUIDs stable.
Customize the channel title and description in [feed.mjs](feed.mjs).
Use an ISO `publishedAt` with a timezone for exact ordering, or expect midnight UTC
on the display date. Optional author values should use the RSS email format.
Run `node --test test/feed.test.mjs` for preview and rebuild checks.

## Optional social cards

From the repository root run `npm ci --prefix examples/images`. Set `enabled`
to true in `examples/blog/src/cards.json`. Set your public origin in
kiem.config.json. Use the runner so preparation happens before each operation.

```sh
node examples/run.mjs blog check --static --links --max-js 0
node examples/run.mjs blog build
node --test examples/images/cards.test.mjs
```

The example writes a 1200×630 PNG to `public/v1/generate/og/default.png`
and a sibling PNG for each published slug. Reserve the slug `default`.
The URL stays stable when a title changes. Purge stale CDN entries or use
appropriate cache lifetimes. A host or social network can still cache an older
image at the same URL. Open the built page and request its absolute og:image
locally using the preview origin to verify that the response is a PNG.

[The writer](../images/cards.mjs) accepts a local renderer and a revision.
It hashes the card data, helper source, library versions and revision.
The sample uses the local Sans font. Pin fonts in CI and change fontRevision
when the installed fonts change. For a custom renderer, include its code,
fonts and referenced assets in your revision. Keep keys deterministic.
The default install and browser bundle do not load Sharp.

The manifest in .kiem/cards.json identifies files the writer can replace.
It preserves edited or unrelated files. Run one writer at a time. If the
manifest is lost, inspect existing PNGs and move only known generated files
aside before rebuilding. To disable, set enabled to false and prepare once
with the image dependencies still installed. Review public files before
deploying and replace removed paths on the host. A manual copy of a previous
site's public files will not regenerate cards for future posts.

For example, copying `public/v1/generate/og/default.png` preserves that one
URL. With cards enabled, publishing `Chives.md` creates
`/v1/generate/og/chives.png`. Editing the title refreshes the bytes at the
same URL. Withdrawing the article removes the generated PNG. Give each path
one owner and keep hand-authored cards separate from the generated set.

**Alpha.10 decision** — Keep the renderer and font policy in the example.
Use the [shared preparation experiment](../run.mjs) from
[#75](https://github.com/Kiemlabs/kiem/issues/75) to follow the same published
records in dev, check and build. The writer validates dimensions, checks for
edits after rendering and refuses to replace an author's file. A missing
same-origin card fails `check --links`. The tests cover the served image
type and bytes separately.
