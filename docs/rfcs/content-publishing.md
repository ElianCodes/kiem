# RFC · Content, blogs, documentation and internationalization

**Proposed · 30 December 2026** · [Framework roadmap](https://github.com/Kiemlabs/kiem/issues/40) · [Design principles](../design-principles.md) · [Package boundaries](modular-packages.md)

**Decision requested** — Should Kiem let an author publish a blog, reference site or portfolio with ordinary Markdown, data files, HTML templates and a small configuration, while keeping custom loaders available for individual routes?

**Alpha.10 requirement** — Separate document identity, language, route parameters and public paths before shipping the first content API. Prove that separation with a multilingual build. The public translation tools can follow independently.

This is a proposal. Commands and configuration in the examples describe the intended experience. The [alpha.9 blog](../../examples/blog) uses a local helper, [Kiem Docs](../../site/src/shared/reference.ts) supplies its own loaders and [Day Return](https://github.com/Kiemlabs/starter-i18n) implements language selection in the project.

[First article](#start-with-one-article) · [Documents and data](#one-source-several-uses) · [Template bindings](#how-a-page-gets-its-data) · [Publication](#publication-and-routing) · [Blog](#blog-and-archives) · [Docs](#documentation) · [i18n](#locales-and-translated-routes) · [Verification](#migration-and-evidence) · [Roadmap](#delivery-sequence)

## What success looks like

| Author action | Kiem takes care of | The author still decides |
| --- | --- | --- |
| Add one article | Article, lists, tag archives, links and enabled exports | Copy, date, tags and presentation |
| Add a reference page | Navigation, previous and next, outline, search records and enabled text exports | Section order, headings, examples and search vocabulary |
| Add one event to a portfolio | Validate the record, resolve its talk reference, update dependent views | Which events count as appearances and which talks are bookable |
| Translate an article | Resolve the translated URL, switch links, alternates and local indexes | Which editions to publish and how to translate the slug |
| Return an article to draft | Remove generated pages and affected entries from every public output on the next successful build | Whether an old address deserves a redirect to another published page |

For the standard cases, require zero project-owned `.page.ts` files, build scripts or framework-specific markup inside Markdown. Keep existing HTML and CSS under the author's control. A site with three projects should be able to bind a JSON file without installing a Markdown parser. A static reading page gets zero browser JavaScript from this system by default.

## Start with one article

The proposed `kiem add blog` command previews any required packages and template files using the [existing installation workflow](modular-packages.md). With the defaults, `kiem.config.json` can be as small as this.

```json
{
  "site": "https://example.org",
  "blog": true
}
```

Write `src/content/blog/first-talk.md`.

```md
---
date: "2026-12-15"
tags: [Community, Speaking]
---

# The first five minutes

Pick a bug you have already explained over lunch.

## [Show the problem](#demo)

Let the audience see what fails before you open the editor.
```

The index template at `src/pages/blog/index.kiem` receives published posts. The detail template at `src/pages/blog/[slug].kiem` receives one post. Both templates can be replaced without editing the mechanism that discovers posts.

```html
<main>
  <h1>Writing</h1>
  <p data-if="empty">The first article is still in draft.</p>
  <article data-each="post of posts">
    <h2><a data-bind-href="post.href">{{ post.title }}</a></h2>
    <p>{{ post.summary }}</p>
  </article>
</main>
```

```html
<main>
  <article>
    <h1>{{ post.title }}</h1>
    <time data-bind-datetime="post.date">{{ post.dateLabel }}</time>
    <div data-markdown="post.body" />
  </article>
  <aside data-if="hasRelated">
    <h2>Related articles</h2>
    <a data-each="item of related" data-bind-href="item.href">{{ item.title }}</a>
  </aside>
</main>
```

The build emits the index and `/blog/first-talk/` under an always-slash policy. The first paragraph supplies the summary and remains in the article. Its opening H1 appears exactly once. An empty blog retains its index. Adding a post requires one file.

## One source, several uses

### Documents and ordinary imports

Opting into Markdown enables plain document imports in trusted static loaders. The proposed import below gives TypeScript a known shape and keeps source locations for diagnostics.

```ts
import intro from '../content/intro.md'

export function load() {
  return { intro }
}
```

```html
<section data-markdown="intro" />
```

A whole document renders its complete authored fragment, including any H1. An article template uses `post.body` when it renders its own title. The Markdown provider returns structured input. Only Kiem's renderer creates the trusted fragment accepted by `data-markdown`. A string, arbitrary JSON, an object that mimics a document or a value from a request cannot gain that capability. Keep author Markdown trusted, as in [the current integration](../../packages/markdown). Preserve `?raw`, `markdown(source)`, `markdown.blocks()` and existing standalone routes under `src/pages`. Disallow accidental client imports of build-only documents and private source data.

| Field | Default and rule |
| --- | --- |
| `source`, `raw` | Project-relative file, original bytes as text and source ranges for tooling. Build-only. |
| `metadata` | Optional frontmatter or a matching JSON sidecar. Reject duplicate field owners with both locations. Validate at the source. |
| `title` | Explicit metadata, then the first top-level H1. An article requires a title. A fragment may omit it. |
| `summary` | Explicit summary, then description, then plain text of the introductory paragraph. Preserve original markup in the body. |
| `body` | Renderable content without frontmatter or the opening title block. Preserve later heading levels. Flag a conflicting second H1 in article and docs modes. |
| `headings`, `links`, `images` | Parsed structural records with anchors, destinations and ranges. Ignore examples inside code fences. |
| `id`, `locale`, `slug` | Stable identity within a source, edition and public segment. The resolved route supplies `href`. |

Do not treat every Markdown file as a page. An imported biography can appear on the home and about pages without owning a URL. When prose includes a relative asset, resolve it from the source document, then write the appropriate URL for each consuming page.

Start with ordinary imports and directory discovery declared in configuration. Evaluate `documents('./posts/*.md')` separately for custom loaders. It must have importer-relative paths, editor support, tracked file membership and predictable errors before adoption. Keep Vite-specific query strings out of the introductory API.

### Structured data and portfolios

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
<section>
  <h2>Projects</h2>
  <a data-each="project of data.projects" data-bind-href="project.url">
    {{ project.name }}
  </a>
</section>
```

Configured public data uses an explicit `data` namespace. Read only declared files. Loading data does not publish the source file or serialize an entire collection into the browser. JSON works independently. YAML is an optional parser with safe data-only types and bounded alias expansion. Preserve strings such as `2026-11` when only the month is known. Decode ordered arrays in author order. Reject duplicate keys and IDs and diagnose missing references at the referring field.

In the proposed relation above, an optional `talkId` identifies a record by `id`. Expose a resolved summary through `event.references.talkId` and reverse references by source name. Resolve in two passes and keep references shallow to prevent recursive serialization. A panel can exist without a corresponding talk page. A new performance adds one record. For legacy title aliases, produce a one-time migration report with ambiguous and unmatched names. Require an editorial choice before converting them. Preserve archive-only talks where the site requires them.

Provide built-in field checks for each preset. Offer a typed adapter for a Standard Schema validator in trusted code when sites need stronger checks. Preserve validation paths and source locations. A validator dependency is optional. Do not execute arbitrary validators in editor inspection. A custom ranking formula or definition of a continent belongs in an ordinary loader unless a second use case justifies a reusable primitive.

## How a page gets its data

Blog and docs presets supply internal static loaders for a small table of templates. Kiem still owns file discovery, matching, rendering, collision checks and the staged build. A provider does not introduce another router.

| Default template under `src/pages` | Bindings in addition to shared context |
| --- | --- |
| `blog/index.kiem` | `posts`, `empty`, `years`, `tags`, optional `pagination` |
| `blog/[slug].kiem` | `post`, `related`, `hasRelated`, `previous`, `next` |
| `blog/tags/[tag].kiem` | `tag`, `posts`, `years`, `noindex` |
| `docs/index.kiem` | `navigation`, `pages`, optional search reference |
| `docs/[topic].kiem` | `page`, `navigation`, `previous`, `next` |

A site that only configures data can use the same namespace on an ordinary static page. Reserve names only for enabled features and reject conflicts with loader keys.

The shared context supplies `meta`, explicitly declared `data`, and, when enabled, `locale` and `translations`. List items are summaries, with an ID, primary link, title and display metadata. Load full bodies only for views that need them. Previous and next are nullable. Use guarded markup for boundaries. Resolve author metadata before rendering the head and check the final rendered document for conflicts.

- `kiem add` scaffolds missing templates only with a reviewed plan. Preserve edits and refuse ambiguous pre-existing owners. Changing a public base keeps template locations stable.
- Validate declared sources, feature packages and route ownership before running any project module. A missing required template gets a repair suggestion. An optional tag template is required only when tag pages are enabled.
- A site can explicitly exclude a template from preset ownership (proposed `"excludeTemplates": ["blog/index.kiem"]` inside the blog options, relative to `src/pages`) and provide its own `.page.ts`. Keep the existing loader contract. If two owners remain, report both. Never compose them silently. Only advertise routes and exports with a verified primary owner.
- Keep provider inputs static in this proposal. Request rendering, actions and remote CMS synchronization retain their existing mechanisms. No public extension protocol is required. Review that separately in [#154](https://github.com/Kiemlabs/kiem/issues/154).

## Publication and routing

### The alpha.10 contract

Use one immutable publication plan per build revision. These internal types specify the information that must survive each step. They do not commit a public API.

```ts
type EditionKey = {
  sourceSet: string
  id: string
  locale: string | null
  version: string | null
}

type PageBinding = {
  routeId: string
  edition: EditionKey
  params: Readonly<Record<string, string>>
  href: string
  output: string
  template: string
  sources: readonly string[]
}
```

`sourceSet` names the logical collection, independent of a directory move. A single-language build uses a neutral locale. Enabling i18n assigns unsuffixed files to the default language while retaining document IDs. An ID defaults to the normalized, case-preserving path relative to the source root, without a recognized locale suffix or extension. Keep IDs distinct from lowercased URL segments. An unversioned site uses a neutral version. Development documentation has an explicit `main` version. A generated index or tag archive uses its own stable group key and lists its contributing sources.

1. **Discover.** Resolve configured project-relative roots, glob membership, sidecars, navigation and snippet dependencies. Refuse out-of-root symlink targets and overlapping source ownership. Keep private files out of public assets.
2. **Read and validate.** Parse each input once per revision where possible. Normalize keys, dates and links. Report both files for duplicate edition keys. Validate source metadata even for drafts. Keep diagnostics about private inputs local.
3. **Select.** Filter draft and missing editions before computing groups, counts, related posts, search terms or exports. A preview of drafts requires explicit local opt-in and its own isolated results. A production build always uses public inputs.
4. **Bind.** Resolve each route's original parameters and primary public URL once. Test collisions across pages, APIs, aliases, generated artifacts and `public/`. Feed the original parameters to the loader. Today [build](../../src/build.ts) and [dev](../../src/dev.ts) match the final path against the template again. A translated base makes that reconstruction unreliable. Preserve the binding instead.
5. **Resolve.** Look up relative document links in the source map. Select a published destination of the same version and locale. Check the target heading and asset. Report ambiguous or hidden destinations at the referring location. A page may opt into linking across languages.
6. **Render and emit.** Render templates and static artifacts from the same plan. Apply sitemap rules to actual rendered metadata. Stage all outputs, check references, then atomically replace the last successful output. Remove stale owned outputs. Keep the previous good build on failure.

Do not infer URLs from filenames in downstream consumers. A source rename with explicit ID and slug preserves the URL. A slug rename changes the primary URL, and an author can retain the old path as an alias. Apply [#72](https://github.com/Kiemlabs/kiem/issues/72), [#79](https://github.com/Kiemlabs/kiem/issues/79) and [#124](https://github.com/Kiemlabs/kiem/issues/124) to route generation, preview and host output. The space in `web development` must survive as one segment at `/blog/tags/web%20development`. Test its concrete on-disk mapping on each supported adapter. Widening a regular expression alone does not establish parity.

### Blog and archives

A customized blog can keep existing content and URLs. Paths for sources are relative to the project root. Public bases and output patterns use site paths. These are proposed settings for a migration.

```json
{
  "site": "https://www.elian.codes",
  "blog": {
    "source": "src/data/blog",
    "base": "/blog",
    "dateField": "pubDate",
    "readingTime": { "wordsPerMinute": 230 },
    "related": { "limit": 3 },
    "tags": {
      "aliases": { "webdevelopment": "web development", "reactnative": "react native" },
      "indexFrom": 2
    },
    "rss": "/blog.xml",
    "markdown": true
  }
}
```

- `blog: true` discovers Markdown under `src/content/blog`, uses `date` and orders published articles newest first with a stable ID tie-break. Require a calendar date or an instant with an explicit timezone. Use UTC for date-only values. Format display labels with the configured locale and timezone. Never depend on developer machine defaults.
- Derive the slug from the filename unless overridden. Preserve case in source paths. Fail on conflicting public slugs. Support empty and draft-only folders. Keep pagination optional and keep page one at the index URL.
- Enable tag routes through `tags`. Trim and normalize keys, apply explicit aliases, deduplicate within a post and preserve first occurrence in article displays. Use an explicit label where supplied, otherwise the most common spelling with a deterministic tie-break. Group by publication year in a fixed timezone. Rank related entries by shared normalized tags, then date and ID. Exclude the current post. Reading time excludes fenced code.
- `indexFrom` controls search eligibility. With two entries a tag can be indexed. One still serves HTML with `noindex` and stays out of the sitemap. Zero removes the route. An editorial override must not publish a draft.
- The example opts into a feed and public Markdown. Preserve existing GUIDs when URLs remain stable. Provide explicit stable IDs on a migration that changes URLs. Render XML with escaping, absolute links, a discovery link, timezone-aware dates and a deterministic order. Fail with the source if an absolute origin is required and absent.
- Generate canonical links, breadcrumbs, article metadata and social cards through the configured head and image features. Preserve existing OG URL patterns, image attribution, intrinsic dimensions and optional responsive variants. Check links after rendering. Use the same URL resolver for cards, RSS, JSON-LD, tags and human-facing links.

### Documentation

The proposed `kiem add docs` workflow installs the Markdown reader and scaffolds an index and topic template. With `docs: true`, use `src/content/docs` and `/docs`. Search, text exports and MCP are opt-in.

```json
{
  "site": "https://kiem.build",
  "docs": {
    "source": "src/content/docs",
    "base": "/docs",
    "navigation": {
      "First steps": ["getting-started"],
      "Write pages": ["templates", "routing", "forms"]
    },
    "search": true,
    "llms": true,
    "mcp": true
  }
}
```

This example assumes four documents. Use IDs in editorial order. If navigation is absent, use stable source-relative order. If supplied, reject missing, duplicate or unplaced published pages and name the entry or file. Filter unavailable translations before constructing previous, next and active states. Translate group labels independently of IDs. Where the guide has its own route, include it explicitly in the index without creating a second public route.

```html
<main>
  <nav aria-label="Docs">
    <section data-each="group of navigation">
      <h2>{{ group.title }}</h2>
      <a data-each="entry of group.pages" data-bind-href="entry.href"
         data-bind-aria-current="entry.current">{{ entry.title }}</a>
    </section>
  </nav>
  <article>
    <h1>{{ page.title }}</h1>
    <div data-markdown="page.body" />
  </article>
  <nav aria-label="On this page">
    <a data-each="heading of page.headings"
       data-bind-href="heading.anchor">{{ heading.title }}</a>
  </nav>
  <a data-if="next" data-bind-href="next.href">{{ next.title }}</a>
</main>
```

Use stable section IDs across fragment links, outlines, search, plain-text exports and MCP. Preserve existing explicit heading links such as `## [Submit ordinary HTML](#form)`. For ordinary headings, generate and document deterministic IDs. Diagnose duplicate explicit IDs. Warn when changing an automatic anchor breaks an inbound link. Ignore headings in fenced examples.

A section record holds the document key, anchor, title, source range, resolved links, dependencies, examples and search metadata. Render HTML and public text from that record. Expand referenced snippets from declared, allowlisted example files as text. Reject unknown names, invalid paths and unexpected inline code in reference fences. Never execute an imported example. A workspace must explicitly grant access to sources outside the site root.

Search can emit a static index and an optional browser controller. List every topic as an ordinary link without JavaScript. Keep search weights, synonyms and section context editable as data. Report client bytes separately. `llms` emits a short guide and the full reference. `mcp` emits a validated, versioned index for a separate server. No worker deployment, credentials or automatic network access follow from a build. Preserve the reader for older [pinned snapshots](../../scripts/docs/releases.json) and verify their original digests.

### Public artifacts and development

Each output declares a path, media type, source dependencies and owning feature. Reject two owners, including generated artifacts over user-owned files. Keep generated files out of the input tree. Public Markdown is opt-in. Serialize the published title once, approved metadata fields and the resolved article body. Keep private frontmatter, absolute source paths, unpublished content and unresolved example tokens out of all exports. Emit `text/markdown` for published Markdown and verify response headers on supported hosts. A noindex page remains public.

Track directory membership and exact dependencies across Markdown, JSON, YAML, snippets, assets, templates, UI catalogs and configuration. On change, invalidate affected views and outputs. A conservative rebuild is acceptable when the dependency is unknown. A failed edit must be recoverable without restarting dev. Exclude generated directories from watches. Compare the recovered state with a clean build. Keep the current script-based recipes available until this passes [#75](https://github.com/Kiemlabs/kiem/issues/75) and [#88](https://github.com/Kiemlabs/kiem/issues/88).

`kiem check` validates the plan without writing public files. Build, dev and deep inspection can run trusted project loaders and must document this boundary. Lint, doctor and editor indexing use structural data only. Remote content fetching, arbitrary prebuild hooks and a persistent database are outside the first implementation.

## Locales and translated routes

An author adds `building-kiem.nl.md` alongside `building-kiem.md`. Both entries refer to one article. Its Dutch title, slug and public section name may all differ from the English ones. Switching languages should keep the reader on that article. The blog template and its links stay unchanged.

### What alpha.10 must preserve

Keep the source location, stable document ID, locale, route ID, route parameters and resolved public path separate from the first implementation. Within a collection and docs version, group translations by document ID and reject duplicate `(id, locale)` pairs with both source locations. A route ID identifies the page template. The same document can appear in several views. Bind a language switch to the equivalent route and document in the same version.

A project without i18n uses one implicit locale and keeps existing filenames, URLs and slash policy. Preserve the route parameters seen by existing loaders. A project can override the ID to keep identity through a file move. Check the contract in alpha.10 with an internal multilingual fixture, including an unpublished variant. Public locale configuration, message extraction and a separately installable integration can ship later.

### Configuration and adoption

The proposed `kiem add i18n` command adds localized resolution to existing sources. Start with one translated article and leave the English files in place.

```json
{
  "site": "https://example.org",
  "blog": { "source": "src/content/posts" },
  "i18n": {
    "default": "en",
    "locales": ["en", "nl", "fr"],
    "prefix": "except-default",
    "bases": {
      "blog": { "en": "/blog", "nl": "/artikels", "fr": "/articles" }
    },
    "shared": ["author", "date"]
  }
}
```

`src/content/posts/building-kiem.nl.md` can set `slug: kiem-bouwen` and supply its own Dutch H1 and body. No template changes are needed. Only inherit shared fields from a published default edition. When it is absent or withdrawn, require any missing fields locally and name the affected translation. Never inherit publication status. A project may choose to keep the Dutch version published independently.

### Editions and URLs

With i18n enabled, an unsuffixed file supplies the default locale. Recognize only declared locale suffixes. Strip the suffix and extension to derive the collection-relative ID unless the author supplies one. A locale-directory convention can follow as an explicit alternative. Never guess from a folder named `en`. Canonicalize configured language tags and reject duplicates. If enabling them would reclassify an existing file, show the proposed change before writing configuration. Inherit only fields the project designates as shared, such as authorship and original publication date. Require each edition to determine its own title, body, slug and draft status.

| Source | Document ID | Primary path with English unprefixed |
| --- | --- | --- |
| `posts/building-kiem.md` | `building-kiem` | `/blog/building-kiem/` |
| `posts/building-kiem.nl.md` | `building-kiem` | `/nl/artikels/kiem-bouwen/` |
| `posts/building-kiem.fr.md` in draft | `building-kiem` | No public path |

Combine the translated section path and slug with the prefix policy (`always`, `except-default` or `never`) exactly once. An explicit full primary path or alias already includes any prefix. Keep `/` available until claimed. For [#79](https://github.com/Kiemlabs/kiem/issues/79), an author can move `/thuis/` to `/nl/thuis/`, retain `/thuis/` and `/home/` as explicit aliases, and link directly to `/en/home/`. Generate links from resolved primary paths. Do not select a language from the browser at build time.

Interpret a slug as one decoded segment. Encode it once for links. Reject separators, dot segments, malformed escapes in paths, and ambiguous encoded traversal. Detect conflicts after prefixing, normalization and slash handling, including public files, API endpoints, generated archives and other aliases. Report both owners. Reuse the [redirect contract](../redirects.md) for aliases. Check GET and HEAD on the target host before claiming an HTTP redirect works.

When i18n is enabled, scope article collections and navigation to the active locale. Emit distinct feed and text paths using the same prefix policy. For example, `/blog.xml` and `/nl/blog.xml` have independent item lists. With `never`, require explicit output paths whenever editions would collide. Preserve a stable feed item identifier per edition. Do not mix languages to fill a page of results.

### What readers see

Expose `translations` as ordinary template data. Include only published equivalents, in configured order. Use the localized language name for `name` and `page` for the current link's `current` value. Omit the attribute on other links.

```html
<nav aria-label="Languages">
  <a data-each="language of translations"
     data-bind-href="language.href"
     data-bind-hreflang="language.locale"
     data-bind-lang="language.locale"
     data-bind-aria-current="language.current">{{ language.name }}</a>
</nav>
```

Set the HTML document language, including on the [default wrapper](../../src/route.ts), and validate author-supplied wrappers. Derive a default direction for supported right-to-left locales and honor an explicit direction override. Format dates and numbers with the active locale using a fixed build timezone. With a configured origin, emit one self-canonical URL per edition and reciprocal `hreflang` links including self. Emit `x-default` only for an explicitly selected destination. A locale switch uses ordinary links and adds zero browser JavaScript.

- **UI text.** With explicit opt-in, `<span data-i18n="nav.blog">Writing</span>` supplies the default text. Treat translations as escaped text. A missing key falls back to the default with a source warning. Preserve the source language on fallback text where it differs from the surrounding page. Extraction preserves edited catalogs. Track changes to source text separately from key names so an update can mark an existing translation for review.
- **Missing content.** A missing or draft translation has no route, switch link, alternate or sitemap entry. Filter before counting, grouping, pagination, related links, feeds, search and exports. A site may explicitly link to the original with its language marked. Never copy an English article to an untranslated Dutch URL.
- **Document links.** Resolve `[Routes](./routing.md#files)` against the source, then select the matching published edition and route. Require an explicit target when several routes qualify. Verify the fragment in that edition. Report missing pages or anchors at the link and suggest a published alternative. Keep explicit section IDs stable as headings change. A page-level switch preserves the article. Section-level links can include a verified anchor.
- **Versioned docs.** Resolve navigation, section IDs, examples, search, text exports and MCP from the same version and locale. Report unavailable pairs and list supported choices. Never substitute development content for a pinned release.

### UI catalogs and translation review

Use stable keys in `src/locales/<locale>.json`. Only opt-in text nodes may carry `data-i18n`. Preserve unmarked HTML. Report conflicting defaults for the same key. Keep rich HTML, interpolation and plural rules outside the first text-only proposal. Use typed loaders as an escape hatch until those rules have a tested contract.

Proposed `kiem i18n extract` previews additions and writes only on explicit request. `kiem i18n status`, `missing` and `stale` should offer the same keys, source ranges and edition status in text and JSON. Compare source fingerprints with a recorded translation baseline. A missing baseline means unknown freshness. A source change requests review and never rewrites translated text. `kiem check --i18n` can promote missing or stale UI text to an error under an explicit strict setting.

### Migration test

Port [Day Return](https://github.com/Kiemlabs/starter-i18n) without its language-specific loaders. Verify `/nl/steden/gent/`, `/fr/villes/gand/` and `/en/cities/ghent/` form a reciprocal group. Brugge has only Dutch and English. Publish its French edition, remove it and rebuild. Verify the old French URL returns 404 in preview and every generated reference disappears. Repeat a slug change with an explicit alias, test a conflicting alias, and check two consecutive builds for identical output. Editing a translated docs heading must leave links to its stable section intact and all pinned snapshots unchanged.

## Diagnostics and inspection

A developer should be able to answer “Where did `posts` come from?” without reading provider source. Publish a machine-readable binding description per template with the owning feature, value type, optionality, origin and supported static modes. Use it for CLI output, editor completions and agent tools. Preserve the checked types even when a collection is empty.

| Proposed surface | Evidence |
| --- | --- |
| `kiem inspect /blog/` | Template, provider, source roots, available bindings, counts and zero-state behavior |
| `kiem why /nl/artikels/kiem-bouwen/` | Route ID, binding, source, edition, public path, dependencies and browser JavaScript |
| `kiem why src/content/posts/building-kiem.md` | Known consuming pages and artifacts, with conservative dependencies identified |
| `kiem check --static --links --max-js 0` | Validate a reading fixture, local assets, canonical targets, public links and script budget |
| `kiem list` and `kiem remove … --dry-run` | Installed providers, implicit dependencies, owning templates and safe opt-out plan |

Example of a proposed diagnostic for two sources claiming one edition.

```text
error[CONTENT_DUPLICATE_EDITION]  Two sources claim blog / first-talk / nl.

  src/content/blog/first-talk.nl.md
  src/content/blog/opening.nl.md:2

  Help  Choose a distinct id or remove the overlapping source mapping.
```

Report the same code, phase, primary file, available span, related locations, edition, route and repair hint through JSON. Other required cases include invalid dates, unknown references, conflicting primary paths, missing translation targets, unplaced topics, stale links, unavailable snippets and output collisions. Explain unsupported host behavior before deployment. Avoid leaking draft bodies or request data into reports.

## Ownership and costs

| Owner | Responsibility |
| --- | --- |
| Core | Resolve providers, route bindings, structural validation, trusted fragments, output ownership and diagnostics |
| Content utilities | Decode source records, preserve provenance, validate identities and track dependencies |
| Markdown and optional YAML readers | Parse their formats and preserve source positions. Keep plain HTML installs independent |
| Blog and docs presets | Supply declared templates, static loaders, derived lists, section records and selected exports |
| i18n | Resolve available editions, message catalogs and translated paths against the shared route contract |
| Adapters | Emit supported redirects, assets, response types and target-specific evidence |

These are responsibilities. Decide npm boundaries only after measuring dependency size, portability and reuse. Keep the framework package independent of optional parsers, search clients and image toolchains. Allow `kiem add blog`, `kiem add docs` and `kiem add i18n` to compose. Preview changes to packages, locks and project files before installation. Pin compatible provider versions, prevent removal of shared requirements and preserve user content when disabling a feature. New package names and a third-party provider API need separate review.

## Migration and evidence

Use redistributable fixtures in CI. The following reference projects define observable behavior. Their content, designs and private inputs need not be copied into the framework.

### Portfolio and blog

The [portfolio reference](https://github.com/ElianCodes/ElianCodes-frontend/tree/c9ca191afcd4d559d7899f839622b4a7e91ae948) at `c9ca191` contains 70 non-draft posts with frontmatter titles. 61 also start with an H1. Its [tag rules](https://github.com/ElianCodes/ElianCodes-frontend/blob/c9ca191afcd4d559d7899f839622b4a7e91ae948/src/lib/posts.ts) produce 84 archives, including 49 with one article. Eight tag values contain spaces that alpha.9 rejects in both decoded and percent-encoded form. These are source measurements. A production migration remains to be demonstrated.

- Preserve original article URLs, dates, title handling, heading IDs, feed URL and GUIDs, public Markdown links, existing OG paths, structured data and tag labels. Verify the served HTML and exported files separately. Keep emoji handling for visible titles distinct from configurable metadata formatting.
- Exercise `/blog/tags/react%20native` with two, one and zero published articles. Expect indexed HTML, then noindex HTML outside the sitemap, then a 404. Remove stale cards, links and feed items. Check an existing tag alias and the absence of redirect chains.
- Add a tour entry, preserve partial dates and resolve an alias to one bookable talk. Verify stage counts independently from talk pages. Report any content plumbing that remains in application code and justify the genuinely editorial exceptions.

### Kiem Docs migration

The [alpha.9 index](../../scripts/docs/releases.json) covers the guide and 14 reference pages with 122 sections. Preserve links to `forms#form`, examples and search vocabulary. Change one line in [the signup example](../../examples/forms/src/pages/signup.kiem). Verify the updated code in the HTML, `llms-full.txt` and MCP `main`. Check the original alpha.9 bytes and all other release digests. Change a translated heading while keeping its anchor. Remove its edition and check navigation, index, language links and alternate metadata.

### Rehearsal matrix

| Fixture | Action and acceptance |
| --- | --- |
| Plain HTML and existing alpha.9 loader | Upgrade and remove optional features. Preserve existing behavior, imports, output and browser JS budgets |
| Empty, drafts only and mixed | Add, edit, rename, unpublish and delete. Verify lists, archives, pages, manifest, links and sitemap together |
| Invalid configuration | Fail before loader execution on duplicate ownership. Preserve the last good output through a failed edit and recovery |
| Static and hosted routes | Test dev, build, preview, Node, Workers and relevant static adapters. Separate emitted configuration from an observed host response |
| Locales and versions | Build twice, compare artifacts, verify missing editions and fixed releases, test default-only and multilingual projects |
| Performance | Record cold build, one edit, peak memory, parsed documents, output bytes and actual client JS against the same source revision |

Run the supported Node matrix and record Bun and Deno separately. Test installed archives outside the monorepo. Include the CLI and editor baseline, a clean upgrade, and a rollback without content loss.

## Delivery sequence

The [roadmap](https://github.com/Kiemlabs/kiem/issues/40) tracks implementation. Each phase has a separate acceptance decision.

1. **Alpha.10 foundations.** Make the edition and route-binding test mandatory alongside [collections](https://github.com/Kiemlabs/kiem/issues/46), [rebuilds](https://github.com/Kiemlabs/kiem/issues/75) and [URL ownership](https://github.com/Kiemlabs/kiem/issues/72). Exercise one language with existing paths, two translated slugs and one unpublished edition. Prove the same source model supports a local data list, a loader-free blog and a docs page. Keep the existing SEO, RSS, images and sitemap work in scope.
2. **Content adoption.** Test full portfolio and docs parity behind opt-in settings. Measure what remains project-owned. Extend only the contracts that fail a real case. Do not require a separate package release or complete migration to accept the identity model.
3. **Agent and editorial tools.** Coordinate with [#18](https://github.com/Kiemlabs/kiem/issues/18) and the alpha.11 tooling track. Keep MCP deployment separate from npm. Reuse section records for search and exports. Provide explainable CLI and editor results.
4. **Localized publishing.** Complete the public locale, catalog and migration trials against the routing decision in [#79](https://github.com/Kiemlabs/kiem/issues/79). Full i18n has no fixed release date. Before beta, record adopted and deferred behavior in [#53](https://github.com/Kiemlabs/kiem/issues/53).

## Choices to review

| Alternative | Recommendation and trade-off |
| --- | --- |
| Mandatory global registry and query language | Keep the local data namespace and plain imports. Presets cover repeatable work while JavaScript handles uncommon rules |
| Treat every file as a route | Require a declared owner. A biography or partial can remain a fragment and a draft can stay unpublished |
| Generate editable application loaders | Ship editable HTML with provider-owned behavior. Generated logic would leave every site maintaining its own fixes |
| Always infer locale from paths | Use explicit configuration. A filename or existing URL may contain a language code for unrelated reasons |
| Ship every format in core | Measure optional parser and adapter costs before deciding which packages should exist |

Open questions for review include the smallest useful schema adapter, whether a directory import saves enough code to justify compiler support, how to expose template opt-outs, and the best default for translated navigation order. Reviewers should identify a site that needs a different guarantee and supply a small input and expected output.
