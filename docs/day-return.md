# Day Return migration

[Day Return at b3b44ad](https://github.com/Kiemlabs/starter-i18n/tree/b3b44ad1fac33f1a5d3b082e4218d7229c085c0e)
is a walking guide with an English language picker and three localized indexes.
The [ported site](../scripts/experiments/day-return/site/) uses the docs preset.
Its only project inputs are HTML templates, Markdown, JSON, CSS and two SVGs.
The original MIT license accompanies the fixture. The starter repository is unchanged.

## Nine public pages

Both columns use the same locally packed Kiem candidate, versioned
`0.0.1-alpha.11`, on Node 24.24.0. This isolates the migration from package
changes. The original starter pins alpha.9. These measurements use raw UTF-8
HTML bytes, including whitespace and the generator tag. Each row has zero
script bytes. Pages in the same group link to every member in the order shown,
including the current page. The picker links to all three indexes.

| Group | URL | Original bytes | Port bytes |
| --- | --- | ---: | ---: |
| Picker | `/` | 2,026 | 2,033 |
| Index | `/nl/thuis/` | 2,419 | 2,288 |
| Index | `/fr/accueil/` | 2,262 | 2,087 |
| Index | `/en/home/` | 2,389 | 2,274 |
| Gent | `/nl/steden/gent/` | 2,321 | 2,379 |
| Gent | `/fr/villes/gand/` | 2,334 | 2,392 |
| Gent | `/en/cities/ghent/` | 2,328 | 2,386 |
| Brugge | `/nl/steden/brugge/` | 2,239 | 2,318 |
| Brugge | `/en/cities/bruges/` | 2,193 | 2,272 |
| **Total** | | **20,511** | **20,429** |

The test compares rendered headings, stories, cards, links, switch targets,
navigation labels, images, dates, durations, prices, missing-edition notices
and footers with scripting disabled. It checks every canonical, reciprocal
alternate and sitemap entry. Gent costs €12.50 for 75 minutes on 9 May 2027.
Brugge costs €8.00 for 60 minutes on 12 June 2027. The French and Dutch
pages retain their original localized formatting.

## What changed

- Stable filenames such as `gent.fr.md` identify editions. The local
  `slug` supplies the last URL segment. `i18n.bases.docs` and
  `i18n.indexes.docs` keep the section and home URLs independent.
- Templates read `translations`, `i18n.index` and `i18n.partial` from the
  published group. The Dutch text in `data-i18n` elements supplies the
  default. The French and English catalogs include reviewed source
  fingerprints in `src/locales/_messages.json`.
- The original TypeScript formatted dates and prices with Intl. This
  fixture authors the formatted strings in each edition. The four public
  fields are listed in `docs.fields`. Editors must keep the repeated
  dates, durations and prices consistent across editions.
- The standalone picker still owns its three links and self-referencing
  `x-default`. The localized indexes omit their old `x-default` to the
  picker because Kiem's setting selects a published locale in the group.
  The original index descriptions and social titles were language-specific.
  This port uses a shared multilingual description and a locale code in
  the index metadata. Text catalogs only translate text nodes. The native
  name from Intl can use lowercase `français` in titles and switch labels.
  The three legacy redirects remain explicit configuration.

## Replay the experiment

Use the framework checkout with dependencies installed and a separate,
unmodified copy of the starter revision above. The harness verifies a digest
of its config, source and public assets. It installs six local tarballs in
a temporary project outside the repository. npm runs offline, so its cache
must already contain the packages' transitive dependencies.

```sh
npm run release:pack
DAY_RETURN_ORIGINAL=../starter-i18n \
  node scripts/experiments/day-return/check.mjs
```

Set `KIEM_ARTIFACTS` to override `.kiem/artifacts`.
The harness uses the installed CLI, build and dev modules,
starts loopback servers and removes the scratch project on exit. Only
the harness imports internal modules. The site has no custom loader.

1. Build the original source, replace only the project inputs and run
   `kiem check --links --seo --i18n --deny-warnings --max-js 0`.
   Compare the original with the migrated HTML and hash every path and
   byte in two consecutive `dist` trees.
   The HTML pages are static. The redirect policy needs the Node server,
   so adding `--static` to this configuration reports `REDIRECT_SERVER`.
2. Keep one Vite session running. Remove `draft: true` from
   `brugge.fr.md` to publish the new trial translation at
   `/fr/villes/bruges/`. Verify the tenth page, its localized details,
   the French index and all three reciprocal switches. Restore the draft.
   The page must return 404 again, the links must disappear and the
   entire output must match the initial nine-page hash.
3. Change the slug in `gent.fr.md` to `le-gand` and add
   `aliases: [/fr/villes/gand/]`. Verify the redirect and the new links.
   Replace that alias with `/nl/steden/gent/`. The build must report
   `DUPLICATE_OUTPUT` with both source files and preserve the last good
   output. Restore the valid alias before checking host artifacts.
4. Restore the original inputs and rebuild with the same installed
   packages. Verify the original output digest. To roll back a real
   upgrade, restore the original source, config, manifest and lockfile
   together, run `npm ci`, rebuild and redeploy that output. Keep any
   new translations separately. The experiment exercises source rollback
   on the candidate and does not install the older release.

## Host results

All HTTP tests use local servers. No site was deployed. GET and HEAD tests
preserve repeated query keys and encoded plus signs. Both spellings of
`/fr/villes/gand`, `/home`, `/thuis` and `/gent` redirect in one 301 hop.

| Target | Evidence |
| --- | --- |
| Vite dev, Kiem preview and generated Node server | Actual HTTP for all four states. Missing French Brugge returns 404 before and after publication. The slashless new URL redirects with 301 to `/fr/villes/le-gand/`. |
| Cloudflare static assets | Generated `wrangler.jsonc` forces trailing slashes and `_redirects` carries the move. No hosted HTTP test. |
| Netlify | Generated `client/_redirects` has the slashless alias source and the new destination with a slash. No hosted HTTP test. |
| Vercel | Generated `.vercel/output/config.json` contains a matching 301 rule and static output contains the new target. No hosted HTTP test. |

For the two static adapters the test selects `trailingSlash: "ignore"`
and checks that both forced policies fail with `REDIRECT_UNSUPPORTED`.

[Issue #108](https://github.com/Kiemlabs/kiem/issues/108) tracks the
separate Cloudflare redirect checks. This fixture inspects generated
Cloudflare files only. It cannot establish CDN behavior, satisfy the
104-request isolated Workers probe or verify Pages and Pages Functions.
