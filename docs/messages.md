# Translate interface text

A shared layout can use the same navigation link on every published edition. The label belongs in a UI catalog. A blog article or docs page still needs its own published edition to get a URL. Translating a label never creates a page.

## Mark a short label

For a project with an English default and Dutch editions, include this setting in `kiem.config.json`. Keep the site's existing content settings.

```json
{
  "i18n": { "default": "en", "locales": ["en", "nl"] }
}
```

In a shared `.kiem` page, layout or component, give the label a stable key. The text between the tags supplies the English default.

```html
<nav>
  <a href="/blog/"><span data-i18n="nav.writing">Writing</span></a>
</nav>
```

The example keeps the destination fixed. In a translated navigation menu, bind the destination to the URL of an available edition. Only the marked label is translated. Existing attributes, links and unmarked text keep their meaning.

Use letters, digits, underscores and hyphens in keys. A dot separates nonempty parts. The same key can appear in several files if the default text agrees. A conflict points to both defaults. Keep the key stable when changing the wording.

## Preview and extract

Run the following from the project directory. The first command lists proposed files and marks new keys with `(+)`. The second applies the changes.

```sh
kiem i18n extract
kiem i18n extract --write
```

Kiem reads `.kiem` sources in `src/pages`, `src/layouts` and `src/components`. It appends missing keys with empty strings to one JSON file per non-default locale. Existing values and retired keys stay in place. Fill in `src/locales/nl.json` with plain text.

```json
{
  "nav.writing": "Artikelen"
}
```

Keep `src/locales/_messages.json` in version control alongside the translations. It records source text, locations, fingerprints and reviewed baselines. Extraction refreshes source metadata without accepting translations. A second extraction with the same inputs writes nothing.

## Check and review

```sh
kiem i18n status
kiem i18n missing --locale nl
kiem i18n stale --json
kiem i18n review --locale nl --key nav.writing
kiem i18n review --locale nl --key nav.writing --write
```

Review the wording before running the last command. It accepts the current source fingerprint for this translation alone. The translated file stays untouched. The default locale always uses the authored text.

| Status | Meaning | What visitors see |
| --- | --- | --- |
| `missing` | There is no nonblank translated string. | The original label with its source language, such as `<span lang="en">Writing</span>`. |
| `unknown` | A translation exists without a recorded review. | The translated label. |
| `current` | The reviewed fingerprint matches the source. | The translated label. |
| `stale` | The default wording changed after review. | The existing translation until an editor changes it. |

The fingerprint is SHA-256 of the decoded text, including whitespace. Moving a label or changing an equivalent HTML entity spelling preserves the review. The fingerprint tracks source changes. It cannot assess translation quality.

Status, missing and stale reports include source ranges and edition availability. Add `--json` for structured output. Ranges use one-based lines and UTF-16 columns with an exclusive end. An unavailable edition has a null URL. A missing label can fall back to English on a Dutch page even when another article has no Dutch edition.

Ordinary `kiem check` reports missing, stale and unknown translations as warnings. Use `kiem check --i18n` to make them errors in CI. Invalid catalogs and conflicting defaults are always errors.

## Text only

Use one nonempty literal text node inside an ordinary element. Nested HTML, comments, interpolation, component calls as targets and directives that replace the text are unsupported. Leave `lang` to Kiem on the marked element. Put a small marked span inside a larger element when necessary.

A translation containing `<b>News</b>` displays those characters. Kiem escapes translations and never interprets them as markup or template expressions. It does not collect labels from Markdown, script or style contents, dynamic attribute bindings or HTML returned by loaders. Use a typed loader for interpolation, plural rules or a message that needs application logic. Keep rich content in an authored template or translated document.

This work happens during rendering and adds no browser script. With no i18n configuration, ordinary `data-i18n` attributes pass through unchanged.

Run `npm run build:framework` and `node --test test/messages.test.mjs test/i18n-cli.test.mjs` from a checkout to exercise the catalog and command workflows.
