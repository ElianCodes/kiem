# Publish a portfolio, blog or reference site

Kiem introduced the blog and docs presets in alpha.10. The alpha.9 recipe in [examples/blog](../examples/blog) remains available. Use a matching framework and Markdown package when testing from archives.

## Start with an article

Run `kiem add blog --dry-run` to see the file and dependency plan. Apply it with `kiem add blog`. Kiem adds ordinary HTML templates under `src/pages/blog` and creates the default source directory. The blog works with an empty directory. Put this in `src/content/blog/first-talk.md`.

```md
---
date: "2026-03-01"
tags: [Community, Speaking]
---
# The first five minutes

Start with the bug you fixed this morning.

## [Show the problem](#demo)

Let the audience see what fails.
```

Open `/blog/first-talk/`. The index and article need no project loader. Both views work without browser JavaScript. Keep source directories separate from `src/pages`, which discovers standalone pages independently of draft metadata. Files in `public` ship verbatim. Keep the structure in Markdown and change presentation in the templates. To avoid frontmatter, put the metadata in the matching `first-talk.json`. Defining a field in both places reports an error.

A blog can use custom paths, tag aliases, paging and optional exports. Change `kiem.config.json`, then repeat `kiem add blog --dry-run` and `kiem add blog` to create the missing tag template. Existing templates stay intact.

```json
{
  "site": "https://example.org",
  "blog": {
    "title": "Field notes",
    "base": "/writing",
    "tags": {
      "aliases": { "reactnative": "react native" },
      "labels": { "react native": "React Native" },
      "indexFrom": 2
    },
    "pageSize": 10,
    "rss": "/blog.xml",
    "markdown": true
  }
}
```

Use a date or a timestamp with an explicit offset. Calendar dates start at midnight UTC. The article with the newest instant comes first, with document ID breaking ties. The default field is `date`. Set `dateField` to keep an existing field. Keep a stable explicit `id` and `slug` when moving a source. The default ID is the case-sensitive path below the collection root without its extension. The default slug is the lowercased basename. A slug is one decoded segment. Spaces between words become `%20` in links. The same decoded segment rules apply to [named parameters](static-paths.md#named-parameters-in-alpha10) in ordinary `paths()` and request routes.

| Template | Data |
| --- | --- |
| `blog/index.kiem` | `posts`, `empty`, `years`, `tags`, optional `pagination` |
| `blog/[slug].kiem` | `post`, `related`, `hasRelated`, `previous`, `next` |
| `blog/tags/[tag].kiem` | `tag`, `posts`, `years`, `noindex` |
| `docs/index.kiem` | `navigation`, `pages`, optional `search` |
| `docs/[topic].kiem` | `page`, `navigation`, `previous`, `next` |

A list entry supplies an ID, slug, title, summary and resolved `href`. Render the title and use `<article data-markdown="post.body" />` for the text. An opening H1 appears only once. Related entries rank by shared normalized tags, then publication order. Use `related.limit` and `readingTime.wordsPerMinute` to change the defaults of 3 and 230. Reading time excludes fenced code. Archive membership, dates, related links and feed items use published records only.

With the example above, a tag with one entry still gets a readable page. The generated template sets `noindex`. Zero entries remove the archive. `draft: true` removes the article and all derived views on the next successful build. Do not put private information in public assets. Treat Markdown, including embedded HTML, as trusted author content.

### Keep published links and exports stable

Compare a feed and rendered pages from the same revision before migrating.
Start with just the settings you need. These are optional fields inside `blog`
when `site` is configured.

```json
{
  "headingIds": "github",
  "markdown": { "preamble": true },
  "metadata": {
    "siteName": "The Garden", "language": "en", "plainTitle": true,
    "authorId": "/#writer", "updatedField": "revised"
  },
  "rss": {
    "path": "/blog.xml", "title": "Field notes", "description": "Notes on growing herbs",
    "link": "/", "language": "en-gb", "categories": true, "author": "garden@example.org (A. Writer)"
  }
}
```

- `headingIds` uses GitHub punctuation and repeat suffixes (`-1`, `-2`).
  Explicit targets still win and an empty slug falls back to `section`.
  Omit the option for Kiem's existing spelling. Check links after switching.
- `markdown: true` exports a title and body. A preamble also publishes
  author, dates, original tags, description and canonical URL. Check that
  these values are intended for public use.
- `metadata` publishes BlogPosting and BreadcrumbList, article and Open Graph
  tags, and the Markdown alternate if enabled. `plainTitle` removes pictographs
  for the schema headline, breadcrumb and exported heading. The visible title
  and feed keep the original spelling. `updatedField` defaults to `updatedDate`.
  The author is also the publisher in this preset. `homeLabel` changes the
  first breadcrumb. An existing article template can opt into the new elements
  by copying the `meta.properties` loop and `meta.markdown` link from a fresh
  `kiem add blog` project. Kiem keeps existing templates intact.
- `rss` still accepts `true` or a local XML path. The object can also set the
  channel fields and a public author for all items. `link` points to the blog
  by default or to the site root with `"/"`. `categories` uses the original
  tags even if archive labels differ. An existing `guid` in article metadata
  overrides the canonical URL as an opaque item identifier.

See the [migration measurements](portfolio-rehearsal.md) and
[optional card preparation](../examples/images/README.md).

## Reuse prose or structured data

After enabling Markdown, a static page loader can use a plain import.

```ts
import intro from '../content/intro.md'

export function load() {
  return { intro }
}
```

Render the complete fragment with `<section data-markdown="intro" />`. Add `/// <reference types="kiem/documents" />` to a project declaration file for TypeScript using the starter's `kiem` package alias. The old text import and `markdown(source)` remain supported. Source metadata and raw text stay on the build side unless you explicitly render them.

A portfolio only needs JSON for simple records. Install `yaml@2` locally for YAML data. Declare only the files needed by static pages.

```json
{
  "data": {
    "projects": "src/data/projects.json",
    "talks": "src/data/talks.yaml",
    "events": {
      "source": "src/data/tour.yaml",
      "references": { "talkId": "talks" }
    }
  }
}
```

```html
<a data-each="project of data.projects" data-bind-href="project.url">{{ project.name }}</a>
<article data-each="event of data.events">
  <h2>{{ event.name }}</h2>
  <span data-if="event.references.talkId">{{ event.references.talkId.title }}</span>
</article>
```

Use a stable string or safe integer ID of the same type at both ends. An event may omit the field. Reverse summaries are available under `talk.referencedBy.events`. References are shallow. Store a partial date like `2026-11` as a string. For a legacy archive, convert unambiguous aliases to IDs once, review multiple matches by hand and leave panels without a related talk unlinked.

## Publish documentation

Run `kiem add docs`. Add topics under `src/content/docs`. The default navigation follows source paths. To control ordering, list every published topic once by ID.

```json
{
  "docs": {
    "navigation": { "First steps": ["getting-started", "forms"] },
    "snippets": { "signup": "examples/signup.ts" },
    "search": true,
    "llms": true
  }
}
```

Create the `forms.md` topic and referenced source before using these settings. An empty fenced block with the info string `ts @signup` inserts that file as text. Unknown or out-of-project snippets fail. Kiem emits a static search index under the docs base, plus `/llms.txt` and `/llms-full.txt` when enabled. The site does not acquire a search client or an MCP server.

### Keep inbound links working

Blog and docs readers and ordinary document imports use the same heading rules. Headings use lowercase text, keeping letters, numbers, underscores and hyphens. Other runs become a hyphen. Repeated names use `-2`, `-3` and so on. Reserve an existing ID explicitly with `## [New title](#old-id)`. Fenced examples do not contribute headings. Use `page.headings` for an outline. Standalone Markdown pages and `markdown(source)` preserve their existing output by default. To migrate both together, set `"markdownHeadingIds": true` alongside `"markdown": true` in `kiem.config.json`. A link to `/notes/#using-an-environment-variable` then targets `## Using an environment variable`. When renaming the heading keep the fragment with `## [New instructions](#using-an-environment-variable)`. Existing HTML IDs are reserved. Check inbound links after a build with `kiem check --links`. A plain import gives you `intro.headings` for a custom table of contents.

Write `[Forms](./forms.md#submit)` within a collection. Kiem resolves the target's public slug and checks the anchor. An unmatched bracket in `[http://example.test]` may become part of the parsed address. Use `<http://example.test>` for an autolink. Run `kiem check --links --json` for the concrete route and generated line. When a unique broken destination can be matched to the rendered Markdown body, the diagnostic also identifies its source file, line and column. Ambiguous or custom HTML retains the generated location.

## Ownership and publication

Give one template its own loader with `"excludeTemplates": ["blog/index.kiem"]` inside the blog configuration. Add `src/pages/blog/index.page.ts` and keep that route's expected public path. A replacement loader owns the entire view. Other templates keep their preset. Remove a preset only after giving its templates a replacement or moving them out of the route tree. Preview changes with `kiem remove blog --dry-run`. Source files stay yours.

- All preset views expose `meta.title`, `meta.description` and `meta.canonical`. Use the generated head or supply the corresponding tags in your own layout. Article templates can render `meta.graph` as JSON-LD. With a configured origin, use `"socialImage": "/cards/{slug}.png"` for existing cards or set the path on one post. Image creation remains an optional [separate step](../examples/images).
- For static loaders see [public paths](static-paths.md). The generated sitemap uses the rendered HTML. Pages marked `noindex` or `none`, multiple canonical tags and canonicals other than the exact absolute public URL are excluded. Pages without a canonical remain eligible. Only concrete static pages qualify. Request pages, error documents and redirect sources do not. User-owned sitemap and robots files win.
- RSS requires an explicit origin. Preserve an existing GUID in `guid` when changing the URL. Without localization the default is the absolute post URL. Translated editions use a stable ID based on the locale and document ID. Public Markdown uses the article path with a `.md` suffix, the title and the resolved body. Neither output dumps frontmatter.
- Dev re-reads declared sources when handling a page or generated file. Check validates the plan without writing public files. A successful build replaces owned output, including deleted entries. A failed build leaves the last successful output intact. Glob membership changes use conservative re-discovery. No implicit user preparation script runs.
- Starting in alpha.12, opt into [localized editions](localized-content.md) and [interface catalogs](messages.md). A suffix such as `.nl.md` selects a language only when `nl` is configured. Preview the affected files with `kiem i18n preview --locales en,nl`.

Check the site with `kiem check --links --static --max-js 0`, build it and test the actual response types in preview. An external host can use different header rules.

### Find a binding and its consumers

Run `kiem inspect --bindings src/pages/blog/index.kiem --json` in an unfamiliar checkout. This reads the saved configuration without running project code. Look up `posts` in `inspection.templates[].bindings`. Its owner is `blog`, its source defaults to `src/content/blog`, and its type stays `PostSummary[]` even with no published articles. Inspect `inspection.types.PostSummary` for the item fields. A trailing `?` marks a nullable field. The editor uses the same declarations for completion, hover and spelling fixes inside loops. Templates excluded from the preset keep their loader's scope.

Only run the following commands in a trusted checkout. Both commands load project modules and run static loaders across the site before filtering.

```sh
kiem inspect /blog/first-talk/ --json
kiem why src/content/blog/first-talk.md --json
```

The unfiltered `kiem inspect --json` overview keeps the same routes as the build manifest. The first targeted report pairs `routes[].jsBytes` with `routes[].publication`. It includes the edition, original params, encoded public `href`, output file, sources, dependencies and collection counts. An explicit `--locale nl` selects a published sibling with the same template, source set, ID and version. An unavailable translation returns `CONTENT_TRANSLATION_UNAVAILABLE` without falling back or creating a route.

The second report lists affected pages and exports under `outputs`. A conservative match includes possible changes to navigation, neighbouring articles or related lists. Arbitrary loader reads cannot be inferred. Inspection omits document bodies, loader results and artifact contents. Use `diagnostics[].file`, `line`, `column`, `related` and `hint` to locate and repair errors. Project-wide errors such as duplicate editions require trusted inspection.

### Verify a public export

A Markdown file belongs to its article edition. RSS belongs to the first blog index, and search and text exports belong to the docs index. Each owner is identified internally by source set, document ID, locale and version. Withdrawing one edition invalidates its export even if another locale or a pinned release remains public. For a localized site, check each language’s feed or exports separately. An empty locale has no public collection index.

| Target | Check before publishing |
| --- | --- |
| Local preview and Node | Request the exact URL with GET and HEAD. Compare body, status, content type and removal after a rebuild. |
| Cloudflare | Check the generated client files and asset binding. Verify the public response and any redirects in a Workers preview. |
| Netlify | Inspect generated files and redirect rules. Use a deploy preview to check path normalization, media type and removal. |
| Vercel | Inspect the static Build Output files and routes. Verify the response and cache in a preview deployment. |

An adapter build confirms output ownership on disk. A successful build alone cannot establish a host's response headers or cache behavior.
