# Portfolio publishing rehearsal

[Issue #194](https://github.com/Kiemlabs/kiem/issues/194) tests the
[portfolio acceptance criteria](https://github.com/Kiemlabs/kiem/blob/f24074a0be02ed9b4a8649d0d61bcce04e172e31/docs/rfcs/content-publishing.md#portfolio-and-blog)
against [the pinned portfolio sources](https://github.com/ElianCodes/ElianCodes-frontend/tree/c9ca191afcd4d559d7899f839622b4a7e91ae948).
The candidate preserves the historical article, feed and archive contract
across 156 static pages with zero direct browser JavaScript. Articles,
exports and the tour use **zero project loaders or build scripts**. Preparing
the original branded cards adds one optional build step with the existing
renderer, fonts and portrait. The production portfolio did not change.

The original content stayed outside this repository. Run the redistributable
checks from the framework checkout with Node after installing dependencies.

```sh
npm run build:framework
node --test test/portfolio*.test.mjs test/site-publishing.test.mjs
npm ci --prefix examples/images
node --test examples/images/*cards.test.mjs
```

## What the project supplies

The trial used the templates from `kiem add blog`, one hand-written
`index.kiem` for the tour and this configuration. The sample tag redirects use the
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
    "title": "Articles",
    "headingIds": "github",
    "markdown": { "preamble": true },
    "metadata": { "siteName": "Elian Codes", "language": "en", "plainTitle": true, "authorId": "/#person" },
    "rss": { "path": "/blog.xml", "link": "/", "language": "en-us", "categories": true },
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

The actual feed also takes its public `title`, `description` and `author`
from the original feed. The sample omits those personal values. Two one-time
conversions preceded the build.

- Kiem rejected legacy dates with `BLOG_DATE`. For 61 articles the import
  interpreted timestamps without a zone as UTC and wrote ISO timestamps.
  The nine existing ISO timestamps stayed intact. The original XML confirms
  the resulting UTC instant for all 70 items.
- A temporary importer normalized past talk titles and aliases, rejected
  ambiguous matches and wrote stable IDs. It retained four bookable talks
  and created 18 archive-only records. Eleven stops referenced bookable
  talks, including one through an alias. New entries use IDs directly.
  The site decides which kinds of appearance count and which talks to offer.

## Files and rendered HTML

The reference build used the pinned source above, its frozen lockfile,
Node 26.15.1, pnpm 12.30.1, Astro 7.5.2 and UTC. It generated 183 pages.
The comparison covers the blog and tour scope, excluding other site sections.

| Surface | Compared independently |
| --- | --- |
| Articles | All 70 canonical URLs, publication instants, page titles and visible H1s match. One H1 per page, including 61 posts opening with an H1. GitHub heading IDs preserve all 368 previously rendered section fragments. Kiem's default spelling matched 310. |
| Archives | All 84 labels, member order, canonical URLs and robots policies match, including eight paths containing spaces. All 49 singletons stay outside the 107-location sitemap. |
| RSS | Parsed both XML feeds. All 70 ordered links, original GUIDs and permalink flags, titles, UTC timestamps, descriptions, categories and authors match. No GUID overrides were necessary. |
| Markdown | All 70 public files match the original bytes, including two updated dates, preambles and article bodies. |
| Metadata | Parsed each article's BlogPosting and BreadcrumbList separately from visible HTML. All 70 pairs match, including 50 plain headlines that differ from the visible title. The original Open Graph paths and article fields match. |
| Cards | All 70 rendered 1200×630 PNGs match the historical bytes, totaling 4,886,649 B. The [checkout example](../examples/images/README.md) takes published records from the preset. The private comparison supplied the original renderer instead of the sample design. |

The talk overview rendered 57 stops, 48 linked appearances and four bookable
talks across 22 catalog entries. In a separate build, adding one appearance
to an existing talk, one panel without a talk and one archived talk with a
stop yielded 60 stops, 50 links in each direction and 23 catalog entries.
The bookable count stayed at four. All five partial dates, including the
three originals, kept their supplied precision. Dedicated talk pages,
speaker-kit copy and custom geographic statistics were outside this trial.

## Serving and withdrawal

The emitted Node entry ran on a loopback HTTP listener. GET bodies matched
the files for all 298 tested paths, covering 156 HTML pages, 70 Markdown
exports, 70 real PNGs, RSS and sitemap. HEAD returned the matching
status and media type with no body. Both legacy tag aliases returned a single
301 to an encoded URL that returned 200. The final local build applied all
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
article URLs or tag links. The optional card preparation withdrew
only managed PNGs. An edited card stops preparation for review. Restoring both
articles regenerated two cards and restored the entire client tree byte for byte.

A separate link check included the referenced demos and images and an
`/events` overview. Of 779 references, one legacy bracketed bare URL was
malformed. The diagnostic included the original Markdown line and column.
Changing it to a Markdown autolink in the scratch copy gave a clean
`kiem check --links --max-js 0` with 778 references in the original link trial. The exact Markdown comparison above uses the original body before this editorial fix. This checks local
destinations and URL syntax, without probing remote sites.

## Installed upgrade and build cost

On Linux with Node 24.24.0, an isolated project used the installed alpha.9
framework, Node and Markdown packages plus `yaml@2.9.1`. An offline npm
install upgraded those three packages to locally packed alpha.10 candidates
with lifecycle scripts disabled. The plain homepage built on both versions.
After the trial, restoring the original source, configuration, manifest and
lockfile and running `npm ci --offline --ignore-scripts` reproduced the
alpha.9 homepage SHA-256. The trial used no published alpha.10 artifacts.

A fresh offline install of the packed candidate reproduced the 156-route
client tree. Measurements below use the installed build API with Node 26.15.1,
including all 70 real PNGs and excluding the separate demo and image fixtures.
Each row reports one full build on the same inputs. A title edit changes one
card. Byte counts are uncompressed.

| Run | Card prep | Build | Client bytes | HTML bytes | Markdown bytes | Direct JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cold | 6.558 s | 2.103 s | 6,249,741 | 931,629 | 378,466 | 0 |
| Repeat | 0.233 s | 2.286 s | 6,249,741 | 931,629 | 378,466 | 0 |
| One edit | 1.276 s | 2.680 s | 6,232,089 | 931,349 | 378,446 | 0 |
| Restore | 0.832 s | 2.799 s | 6,249,741 | 931,629 | 378,466 | 0 |

The repeat and restored client trees matched the initial build byte for byte.
These are individual observations on a shared machine. They do not
measure incremental development latency or compare performance with Astro.
