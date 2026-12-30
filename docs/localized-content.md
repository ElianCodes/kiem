# Publish one article in another language

Use a checkout after alpha.11. Start with a Kiem project that has the blog or docs preset. The examples below use the blog preset. Run `kiem add blog` if you need it.

## Preview the file convention

```sh
kiem i18n init --locales en,nl,fr
kiem i18n init --locales en,nl,fr --write
kiem i18n preview
```

The first command lists files whose suffix would acquire a language. The second writes the configuration. It keeps existing source files and templates in place. The first tag sets the default. Use `preview` after editing the config or pass a prospective list with `--locales`. A filename such as `history.v2.md` keeps `v2` in its ID. Give it a valid slug because a URL segment cannot contain dots. Folders named `en` or `fr` have no special meaning. Use canonical tags such as `nl-BE`. Case variants of the same configured tag are duplicates.

Keep the English article in `src/content/blog/sowing.md`.

```md
---
date: 2026-03-10
author: Lea
---
# Sowing basil

Keep the soil warm.
```

Add `src/content/blog/sowing.nl.md`.

```md
---
slug: basilicum-zaaien
---
# Basilicum zaaien

Houd de grond warm.
```

Merge the following settings into `kiem.config.json`. The project supplies the origin for the feed and absolute links.

```json
{
  "site": "https://example.org",
  "blog": { "rss": true, "markdown": true },
  "i18n": {
    "default": "en",
    "locales": ["en", "nl", "fr"],
    "prefix": "except-default",
    "bases": { "blog": { "nl": "/artikels", "fr": "/articles" } },
    "shared": ["author", "date"],
    "xDefault": "en"
  }
}
```

Run `kiem build`. Look for `/blog/sowing/` and `/nl/artikels/basilicum-zaaien/`. Their feeds are `/blog.xml` and `/nl/artikels.xml`. Adding a French draft creates no French page, feed, switch target or search entry. A collection with no published documents for a locale has no localized index.

Each file supplies its own title, body, slug and publication status. Only a published default edition can supply explicitly shared fields. Local values win. Before withdrawing that edition, give published siblings their own required dates. An explicit `id` overrides the source-relative stem. Use the same ID in every edition when moving files.

## Choose the public paths

| Setting | Meaning |
| --- | --- |
| `prefix` | `always` includes the default tag, `except-default` leaves it out, `never` uses each section base directly. |
| `bases.blog` or `bases.docs` | A map of locale to section path, before prefixing. |
| `titles.blog` or `titles.docs` | Optional collection titles by language, available on main after alpha.12. |
| `indexes.docs` or `indexes.blog` | A map of locale to a complete index path. Use `"/nl/thuis"` for a home separate from `"/nl/steden"`. |
| `outputs.rss`, `outputs.search`, `outputs.llms`, `outputs.llmsFull` | Maps to complete file paths. Set distinct paths when an unprefixed export would collide. |
| `formats` | Override the formatting locale, for example `{ "en": "en-GB" }`. Blog dates use UTC. |
| `directions` | Override the script direction per locale using `ltr` or `rtl`. |

A slug is one decoded segment. To move beyond the section, set `path` to a complete local path. To retain an old URL, set `aliases: [/nl/artikels/zaaien/]` on the published edition and enable a [redirect adapter](redirects.md). Aliases and complete paths already include the desired prefix. Use the spelling the old site actually published. The host can normalize slash variants differently. Keep the old `guid` in frontmatter when migrating a custom feed ID, nested source or nonstandard slug. New translated GUIDs derive from identity, independent of the current slug.

## Translate the collection title

On main after alpha.12, add `titles` to the existing `i18n` settings. Keep the title of each article or topic in its own Markdown file.

```json
{
  "i18n": {
    "default": "en",
    "locales": ["en", "nl"],
    "titles": {
      "blog": { "nl": "Nieuws uit Gent 🌱" },
      "docs": { "nl": "Handleiding & tips" }
    }
  }
}
```

The Dutch blog index and its RSS feed use **Nieuws uit Gent 🌱**. The Dutch docs index, default navigation group and heading of `/nl/llms.txt` use **Handleiding & tips**. The generated templates already read these values. No loader or client script is required.

Use a nonempty, single-line title for a locale you have configured. A localized title takes precedence over a shared feed title. Without an override, Kiem keeps the existing preset and feed settings. Custom navigation group names and explicit feed descriptions keep their authored text. A title alone never publishes a page or feed.

## Render a language switch

Add this fragment to the page template. If the switch lives in a layout, pass the values as props. Use the ordinary server-rendered links with no client module.

```html
<nav aria-label="Languages">
  <a data-each="language of translations"
     data-bind-href="language.href"
     data-bind-hreflang="language.locale"
     data-bind-lang="language.locale"
     data-bind-aria-current="language.current">{{ language.name }}</a>
</nav>
```

`i18n.index` links to the current language's collection index. `i18n.partial` is true if some translations are unavailable. For a custom wrapper, bind `data-bind-lang="i18n.locale"` and `data-bind-dir="i18n.dir"` or omit both. Kiem updates the generated English wrapper, checks other explicit values and adds language and direction to the default wrapper. With a site origin it verifies the self-canonical URL and emits reciprocal alternate links, including self. Set `xDefault` to an explicit locale if desired. It is omitted when that edition is missing.

## Documentation and diagnostics

Relative Markdown links such as `[Routes](./routes.md#paths)` resolve against the active edition before checking the heading. Keep explicit heading IDs consistent across translations. A missing edition or fragment is a source diagnostic. Navigation keys remain document IDs. Set `docs.fields` to an array of public metadata keys to use them through `page.metadata`, `pages` or navigation items. Search and text exports use their existing public field lists.

Set `docs.version` for one fixed documentation tree per build. Keep each release's source directory and output separate. The local MCP tool `inspect_route` accepts `locale` and `docsVersion`, and the CLI accepts `kiem inspect /docs/start/ --locale nl --docs-version v1`. A missing pair reports an error. This does not publish your project's sources to the hosted Kiem documentation service.

Use [interface catalogs](messages.md) for short translated labels. Ordinary hand-written pages and request loaders keep their own routes. Locale settings apply to the static publishing presets. They introduce no browser language detection.
