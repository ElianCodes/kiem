# Kiem documentation migration rehearsal

[Issue #196](https://github.com/Kiemlabs/kiem/issues/196) exercises the docs
provider against the public guide, reference directory and 14 topics.
The [adapter](../scripts/docs/rehearsal.mjs) runs only in temporary projects.
The live site keeps its loaders. Worker promotion, release snapshots and npm
publication remain independent.

Use Node 24 and a checkout containing all release tags and their Git objects.
Run the [rehearsal](../scripts/docs/rehearsal.test.mjs) from the repository root.

```sh
npm ci
npm run build
node --test scripts/docs/rehearsal.test.mjs
```

The build prepares the site's ordinary generated files. The test stages
the original templates and public assets twice, once with the site's page
loaders and once with provider bindings. It compares all 16 HTML files
byte for byte and checks the direct JavaScript budget of each route. It
also opens a development server on loopback. The test does not need
deployment credentials or an installed MCP Worker.

## Evidence

On 30 December 2026 the Node 24.24.0 trial used the alpha.9 content at
[`aefeb64`](https://github.com/Kiemlabs/kiem/tree/aefeb642ab7e3c97a84bb5116c1a01aca2599d09)
and the development sources with the two guide Playground links.

| Check | Result |
| --- | --- |
| Frozen alpha.9 | Guide, 14 reference pages, 122 sections and 173 code examples |
| Current sources | 122 sections and 180 code examples across HTML, full text and MCP |
| Existing search cases | 89 queries and paraphrases checked against the directory and MCP |
| Browser JavaScript | 0 B on the guide and each reference page, 2,976 B on the directory |
| Edited signup button | One local edit reached HTML, `llms-full.txt` and MCP `main` |
| Missing signup file | `DOCUMENT_SNIPPET` named the fence in `forms.md`. The last good HTML, search and text files survived. |
| Dutch translation | Renaming the heading preserved `#form`. Removing its edition removed the page and its navigation, search, language, alternate and sitemap links. |

The provider reproduced the alpha.9 schema-1 snapshot with SHA-256
`cdb3b2f9c03347f0621ca2afd4f675a0cd12bebe3fc12e52d0bf86b6f4aca52e`.
Each run checks every digest in the [release registry](../scripts/docs/releases.json)
both before and after the edit using the existing release readers. An
unavailable release returns `unsupported_version`. A conflicting revision
returns `revision_mismatch`. Neither request can select `main`.

## Remaining work before a production switch

- **Rendering.** Provider section offsets replace the site's heading parser.
  The adapter still renders each slice with the current Markdown renderer so
  the existing section wrappers, caption markup and explicit anchors survive.
  It also keeps the guide's `#why` split, header data, pager endpoints and
  an allowlist for the counter and forms examples.
- **Search and exports.** The directory keeps its current ranking vocabulary
  and inline search links. The rehearsal builds `/docs/search.json`, both
  text files and the in-memory MCP catalog from the same sections. The two
  text files use Kiem's versioned format. They replace the preset's generic
  text format only inside the rehearsal.
- **Development.** The test refreshes the supplied provider after the edit
  and checks the running server without restarting or writing `dist`.
  Wiring source changes to that refresh remains site integration work.
- **Locales.** The translation fixture uses the internal edition planner.
  Its paths and alternate tags are test choices. Production locale
  configuration and localized MCP selection remain separate work.
