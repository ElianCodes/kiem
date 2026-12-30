# Portfolio publishing rehearsal

[Issue #194](https://github.com/Kiemlabs/kiem/issues/194) tests the
[portfolio acceptance criteria](https://github.com/Kiemlabs/kiem/blob/f24074a0be02ed9b4a8649d0d61bcce04e172e31/docs/rfcs/content-publishing.md#portfolio-and-blog)
against [the pinned portfolio sources](https://github.com/ElianCodes/ElianCodes-frontend/tree/c9ca191afcd4d559d7899f839622b4a7e91ae948).
The local candidate publishes the articles, tag archives, RSS, Markdown and a
tour overview with **zero project loaders or build scripts**. Full migration
still needs a comparison with the previous feed and rendered anchors, plus
decisions about metadata, image generation and site-specific exports.

The original content stayed outside this repository. Run the redistributable
checks from the framework checkout with Node after installing dependencies.

```sh
npm run build:framework
node --test test/portfolio-rehearsal.test.mjs test/site-publishing.test.mjs
```

## What the project supplies

The trial used the templates from `kiem add blog`, one hand-written
`index.kiem` for the tour and this configuration. The two redirects use the
Node executor. All pages render at build time. An object store serving only
`dist/client` needs equivalent redirect rules at the host.

```json
{
  "site": "https://www.elian.codes",
  "node": true,
  "trailingSlash": "never",
  "blog": {
    "source": "src/data/blog",
    "dateField": "pubDate",
    "tags": {
      "aliases": { "reactnative": "react native", "webdevelopment": "web development" },
      "indexFrom": 2
    },
    "markdown": true,
    "rss": "/blog.xml",
    "socialImage": "/v1/generate/og/{slug}.png"
  },
  "redirects": [
    { "from": "/blog/tags/reactnative", "to": "/blog/tags/react%20native", "status": 301 },
    { "from": "/blog/tags/webdevelopment", "to": "/blog/tags/web%20development", "status": 301 }
  ],
  "data": {
    "talks": "src/data/talks.yaml",
    "tour": { "source": "src/data/tour.yaml", "references": { "talkId": "talks" } }
  }
}
```

Two one-time conversions preceded the build.

- Kiem rejected legacy dates with `BLOG_DATE`. For 61 articles the import
  interpreted timestamps without a zone as UTC and wrote ISO timestamps.
  The nine existing ISO timestamps stayed intact. Confirm the assumed zone
  against the old feed before switching subscriptions.
- A temporary importer normalized past talk titles and aliases, rejected
  ambiguous matches and wrote stable IDs. It retained four bookable talks
  and created 18 archive-only records. Eleven stops referenced bookable
  talks, including one through an alias. New entries use IDs directly.
  The site decides which kinds of appearance count and which talks to offer.

## Files and rendered HTML

| Surface | Local result | Remaining comparison |
| --- | --- | --- |
| Articles | 70 expected canonical URLs and visible titles. One H1 per page, including 61 posts with an opening H1 in Markdown. The one same-document Markdown fragment link resolves to its H2. | Confirm old inbound fragments. All 368 non-title headings have IDs unique within their article. This count cannot prove historical spelling. |
| Archives | All 84 labels and member sets match the source rules. All 49 singletons have noindex and are absent from the sitemap. The sitemap contains 107 locations. | Compare deployed cache and redirect behavior. |
| RSS | Parsed `/blog.xml` as XML. All 70 titles, UTC publication instants and URL-based GUIDs match the source-derived expectations. | Capture original GUIDs from the previous feed and compare directly. Use explicit `guid` for exceptions. Legacy channel metadata, categories and author fields exceed the default feed. |
| Markdown | Parsed 70 public `/blog/<slug>.md` files separately. Each starts with the visible title and has one top-level H1 outside code fences. | The previous export included an author, date, tag, description and URL preamble. Its formatting differs from the default export. |
| Metadata | Parsed 70 BlogPosting objects, checking headline, author, publication date, URL and image. Every OG URL points at the expected path. | Legacy plain-title formatting changes 50 headlines. Breadcrumbs, publisher, modification dates and other richer schema fields need further work. The PNG files were placeholders. Branded card rendering still belongs to the project. |

The talk overview rendered 57 stops, 48 linked appearances and four bookable
talks across 22 catalog entries. In a separate build, adding one appearance
to an existing talk, one panel without a talk and one archived talk with a
stop yielded 60 stops, 50 links in each direction and 23 catalog entries.
The bookable count stayed at four. All five partial dates, including the
three originals, kept their supplied precision. Dedicated talk pages,
speaker-kit copy and custom geographic statistics were outside this trial.

### What the original sources can verify

A separate check ran the original `postUrl`, `tagUrl` and `getTagIndex`
helpers against the parsed inputs in a scratch directory. The Astro
collection import was disabled. The check supplied lowercased file stems
as IDs, including two stems with uppercase letters. All 70 article
canonicals and URL-based GUIDs matched the resulting absolute URLs.
All 84 archive canonicals, labels and member sets matched the tag helpers.

The shallow checkout had no previous HTML or XML build. Its pinned Astro
7.5.2, `@astrojs/rss` 4.0.20 and `@astrojs/markdown-satteri` 0.5.0 were
absent from the offline package cache. Its Node requirement is at least
26.13.1. The source checks therefore leave the historical Astro IDs, RSS
GUIDs and generated heading fragments unverified. Compare a previous build
of the same revision before switching traffic.

## Serving and withdrawal

The emitted Node entry ran on a loopback HTTP listener. GET bodies matched
the files for all 298 tested paths, covering 156 HTML pages, 70 Markdown
exports, 70 placeholder PNGs, RSS and sitemap. HEAD returned the matching
status and media type with no body. Both legacy tag aliases returned a single
301 to an encoded URL that returned 200. A separate local build applied all
four blog rules from the original `public/_redirects`, adding the former
article slug and `/rss.xml` to the two tag aliases. For GET and HEAD all
four returned 301 with exactly the original destination and a 200 on the
next request. The RSS destination returned XML. No public host was changed
or tested.

| Articles with the React Native tag | Archive status | In sitemap | Article cards | RSS items |
| --- | --- | --- | --- | --- |
| 2 | 200, indexable | Yes | 2 | 70 |
| 1 | 200, noindex | No | 1 | 69 |
| 0 | 404 | No | 0 | 68 |

At zero members the build correctly rejected the orphan redirect with
`REDIRECT_MISSING_TARGET`. Removing its rule in the same edit made both
URLs return 404. Searches of emitted HTML, Markdown and XML found no stale
article URLs or tag links. The trial removed each project-owned PNG from
`public` alongside the article. Kiem does not own those source files.

A separate link check included the referenced demos and images and an
`/events` overview. Of 779 references, one legacy bracketed bare URL was
malformed. The diagnostic included the original Markdown line and column.
Changing it to a Markdown autolink in the scratch copy gave a clean
`kiem check --links --max-js 0` with 778 references. This checks local
destinations and URL syntax, without probing remote sites.

## Installed upgrade and build cost

On Linux with Node 24.24.0, an isolated project used the installed alpha.9
framework, Node and Markdown packages plus `yaml@2.9.1`. An offline npm
install upgraded those three packages to locally packed alpha.10 candidates
with lifecycle scripts disabled. The plain homepage built on both versions.
After the trial, restoring the original source, configuration, manifest and
lockfile and running `npm ci --offline --ignore-scripts` reproduced the
alpha.9 homepage SHA-256. The trial used no published alpha.10 artifacts.

Each measurement started a fresh CLI process on the same project. Times
include startup and a full build. The edit appended one short paragraph
to an article. Sizes are uncompressed bytes under `dist/client`, including
the placeholder images and excluding the separate link-check fixtures.

| Build | Elapsed | Client files | HTML | Markdown | Direct client JS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Repeat | 3.847 s | 1,200,400 | 798,264 | 354,507 | 0 |
| One edit | 2.067 s | 1,200,485 | 798,309 | 354,547 | 0 |
| Restore | 2.530 s | 1,200,400 | 798,264 | 354,507 | 0 |

The repeat and restored client trees matched the initial build byte for
byte. These are individual observations on a shared machine. They do not
measure incremental development latency or compare performance with Astro.
