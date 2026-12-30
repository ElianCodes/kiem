# Keep the page when its URL changes

**Revise · [#79](https://github.com/Kiemlabs/kiem/issues/79) · 30 December 2026.**
Keep file discovery and loader links. Pursue an optional static name and path
declaration over the publication index from [#187](https://github.com/Kiemlabs/kiem/issues/187).
Settle discovery and diagnostics before committing to syntax. This review adds
no product API or release commitment to [#53](https://github.com/Kiemlabs/kiem/issues/53).

| Decision | Reason |
| --- | --- |
| Keep a small loader helper available today | It centralizes outgoing links for a single language at little cost. Authors still own file moves, checks for stale links and redirects. |
| Revise the proposed first-party declaration | A single owner for each published URL can update links, alternate editions, diagnostics and redirect destinations together. Arbitrary loader exports would force scaffold checks to execute project code or guess. |
| Defer template syntax | `data-bind-href` already emits a real anchor at build time. Existing `data-route` attributes belong to the author. Any future shorthand requires explicit opt-in and a conflict check against a second href binding. |
| Allow optional, explicit prefixes | A single-language move needs no language policy. Select prefixes independently of message catalogs. Never infer a locale from the slug. |
| Reuse portable redirects | Resolve each retained alias into one existing rule and one host executor. Require the site owner to choose old URLs and check the deployed responses. |

## Move a page today

Move `src/pages/home.kiem` and its matching loader to `thuis.kiem` and
`thuis.page.ts`. Import a common link map in the loaders that supply navigation.

```ts
// src/shared/links.ts
export const links = { home: '/thuis/' } as const
```

```ts
// src/pages/thuis.page.ts
import { links } from '../shared/links'
export function load() { return { home: links.home } }
```

Use `<a data-bind-href="home">Home</a>`. For a Node site, merge the following
into `kiem.config.json`. Check with a temporary 302 before making a move permanent.

```json
{
  "node": true,
  "trailingSlash": "always",
  "redirects": [{ "from": "/home", "to": "/thuis/", "status": 301 }]
}
```

Update existing links and hand-authored metadata as well as the map. Inventory
shared article, feed and social image URLs before changing any slug. Preserve
unchanged URLs. Retarget **all** historic aliases directly on each move. Keep
native host rules separate from Kiem-managed rules. See [deployment and form checks](redirects.md).

## What the experiment changes

In alpha.11, adding this proposed export to `home.page.ts` had no effect.

```ts
export const route = { id: 'home', path: '/thuis/', aliases: ['/home/'] }
```

The control built identical reports and HTML with and without the declaration.
`home.kiem` owned `/home/`, `news/index.kiem` owned `/news/`, and
`tags/[tag].kiem` with `paths()` retained `params.tag === 'open source'` and
loader `path === '/tags/open%20source/'`. The December 28 archive trial
predated [alpha.10's decoded segment support](static-paths.md#named-parameters-in-alpha10).
Hyphenation is now a migration choice. Preserve existing spellings by default.

The [fixture](../scripts/compatibility/routes/plan.mjs) supplies private
publication inputs to the real builder. A future declaration should work as follows.

1. Reserve a unique name per template. Keep the existing file-derived `routeId`
   for tooling and keep the declared name stable across future file moves.
   Preflight literal metadata without importing a loader. If ownership is
   uncertain, stop scaffolding before writing files and explain the unresolved
   source, preserving [#43](https://github.com/Kiemlabs/kiem/issues/43).
2. Select a published record by name and document identity. Keep source set,
   document ID, version, original parameters and template fixed when switching
   locale. Only exact published editions qualify. Omit unavailable switch links.
   An explicit lookup should explain the missing edition. The fixture uses an
   explicit Dutch home link for pages without a corresponding home.
3. Compose the declared prefix once with the edition path. A single Dutch
   edition can use an empty prefix and claim `/thuis/` or explicitly `/`.
   With two prefixes, `/nl/home/` and `/en/home/` can share a slug. Leave
   `/` alone unless explicitly claimed. Aliases are full public paths.
4. Use [#72](https://github.com/Kiemlabs/kiem/issues/72) URL rules and
   [#124](https://github.com/Kiemlabs/kiem/issues/124) segment handling. Validate
   decoded segments and encode links once. Compare normalized ownership after
   prefixing, percent decoding and page slash folding. Reject case-equivalent
   outputs, duplicate names on different templates and overlapping aliases.
   Report both owners, including the metadata field or rule index.
5. Apply [#48](https://github.com/Kiemlabs/kiem/issues/48) publication rules.
   Only primary URLs enter generated navigation, canonical and Open Graph URLs,
   reciprocal language alternates and the sitemap. Respect indexing exclusions
   and existing explicit overrides. Check custom metadata and public sitemaps
   separately. The fixture supplies metadata from the bindings using a configured
   site origin. Ordinary templates still own their markup.

### What changed on rebuild

With an unprefixed default, `/trouwen/gent/` and `/fr/mariage/gand/` pointed
to each other. Renaming the latter to `/fr/mariage/ville/` retained template
`wedding/[city]`, document `pages/ghent`, version `null`, locale `fr` and
`{ city: "gent" }`. Both the old path and the earlier `/fr/ceremonie/gand`
returned 301 straight to the new 200. Marking French as draft removed its
links, alternate, sitemap entry and aliases. All three French URLs then
returned 404. Exact translation lookup gave `CONTENT_TRANSLATION_UNAVAILABLE`.
Keep edition selection with [#197](https://github.com/Kiemlabs/kiem/issues/197)
and real site switch checks with [#199](https://github.com/Kiemlabs/kiem/issues/199).

The tag migration kept the decoded parameter. `/blog/tags/open%20source`
redirected straight to `/blog/tags/open-source/` with the final canonical.
An existing hyphenated tag or another live page at the old spelling blocked
the move. Check all aliases and existing slug mappings before changing an
archive. The fixture exercises one representative tag.

### Redirects and host boundaries

With both home editions prefixed and `always`, retain the three old Dutch
paths explicitly. Tested with manual redirect handling and separate requests
to each expected destination.

| Incoming GET or HEAD | Outcome |
| --- | --- |
| `/home`, `/home/`, `/thuis`, `/thuis/`, `/nl/home`, `/nl/home/` | 301 to `/nl/thuis/` |
| `/nl/thuis`, `/en/home` | Slash redirect to the corresponding primary |
| `/nl/thuis/`, `/en/home/` | 200 with a reciprocal link in GET HTML |
| `/` | 404 in this configuration |

`always` generates a final slash, `never` omits it and `ignore` accepts
both with a slash in generated links. Root stays `/`. Under these policies
use the generated spelling for page destinations. The matrix preserved
`?tag=a&tag=b&plus=%2B` exactly and checked empty HEAD bodies. Explicit
moves allow 301 or 302. Limit promises to GET and HEAD.

| Local evidence at `1fd61c1` | Requests | Slash change | POST to `/home` |
| --- | ---: | --- | --- |
| Standalone Node, always / never / ignore | 52 / 52 / 46 | 301 / 301 / none | 405 |
| Dev and Kiem preview, always | 52 each | 301 | 405 |
| Workers Static Assets in Miniflare, always | 52 | 307 | 301 |
| Worker-first in workerd with an API, always | 52 | 301 | 405 |

For [#50](https://github.com/Kiemlabs/kiem/issues/50), distinguish those
358 loopback requests from configuration checks and historical deployments.
No site was deployed in this review.

- Node needs its generated server. A project-wide static check rejects that
  dependency with `REDIRECT_SERVER`. Static Cloudflare requires `always` or
  `never`. With request pages alone, Worker-first redirects require
  `redirectsInWorker: true` and may incur extra invocations. APIs or actions
  already enable Worker-first dispatch. Check origin, proxy and account rules.
- Netlify and Vercel generated the home redirect with `ignore` and rejected
  enforced slash policies. These were artifact checks. The [December 29
  probe](redirects.md#hosted-results--29-december-2026) recorded 104/104
  GET and HEAD checks on each CDN for eight tag moves and a feed. Feed POST
  returned 301 on Netlify and 404 on Vercel. Netlify requires Pretty URLs and
  encoded rules. Its first preview with decoded TOML passed 8/104. The local
  handler passed 40/104, missing encoded tags. Vercel passed 104 local pathname
  checks and schema validation. The earlier Node server passed 104/104 over
  HTTP. Recheck each deployed revision independently before moving traffic.
- Select a supported adapter. File-only output cannot issue HTTP redirects.
  Firebase, CloudFront, Nginx and Apache need their own rules and HTTP tests.
  Keep actions and APIs outside the alias map. Preserve existing request
  pattern and `hostActions` ownership. Test actual records for read-only
  request destinations. A matching pattern alone cannot ensure a 200.

The fixture's extra name and alias checks report both owners, including
`/nl/%74huis/` shadowing the Dutch page. The builder reported
`REDIRECT_CONFLICT` with the configuration index and the competing owner for
another locale, a public SVG, a generated path and an API handler. It rejected
unsafe encodings, dot segments, external paths, query and fragment declarations,
loops, chains, absent targets and API destinations. The last successful
manifest stayed intact. Future diagnostics should attach both locations via
`file` and `related`, with a hint to remove the conflicting claim.

## Proposed inspection

Today `kiem why --server` identifies the executor. Targeted inspection can
already expose a publication's route ID, edition, parameters, href, output,
sources and dependencies. Keep existing JSON fields and diagnostics. The
following **illustrative additions** need schema review, including alias
lookup. An alias should explain its primary page without adding a fake page
to the inventory.

| Terminal | Example detail | Suggested additional JSON fields |
| --- | --- | --- |
| `kiem routes` | `home · nl · /nl/thuis/ · src/pages/home.kiem` | `routes[].routeName` and `routes[].aliases` |
| `kiem inspect /fr/mariage/gand/` | `wedding · pages/ghent · fr · city=gent · src/editions/ghent.fr.json` | `routes[].routeName` alongside `routes[].publication` |
| `kiem why /home --server` | `301 /home → /nl/thuis/ · home · nl · node` | `resolvedFrom` and `redirects` alongside `redirectExecutor` |

Possible excerpt for the last command with `--json`. Keep the original request
separate from the resolved route.

```json
{
  "resolvedFrom": "/home",
  "redirectExecutor": "node",
  "redirects": [{ "from": "/home", "to": "/nl/thuis/", "status": 301 }],
  "routes": [{
    "routeName": "home",
    "path": "/nl/thuis",
    "file": "src/pages/home.kiem",
    "publication": {
      "routeId": "home",
      "edition": { "sourceSet": "pages", "id": "home", "locale": "nl", "version": null },
      "params": {},
      "href": "/nl/thuis/",
      "sources": ["src/editions/home.nl.json"]
    }
  }]
}
```

## Repeat the review

Run from the checkout. The default run skips local Cloudflare HTTP. The
optional tools directory enables both workerd tests without changing project
dependencies. Tested with Node 24.24.0.

```sh
npm ci
npm run build:framework
node scripts/compatibility/routes/check.mjs
TOOLS=$(mktemp -d)
npm install --prefix "$TOOLS" --no-fund --no-audit miniflare@5.20261217.1
node scripts/compatibility/routes/check.mjs "$TOOLS"
node --test --test-concurrency=2 test/publication.test.mjs test/redirects.test.mjs \
  test/redirect-probe.test.mjs test/route-segments.test.mjs test/scaffold.test.mjs \
  test/seo.test.mjs test/static-adapters.test.mjs test/generator.test.mjs
```

The [check](../scripts/compatibility/routes/check.mjs) builds temporary
projects and parses the emitted HTML and XML. It runs the public
`kiem check --static --links --max-js 0` on an equivalent file-based static
Cloudflare site, since the CLI has no private provider input. All five pages
and the generated sitemap matched the private build byte for byte. The
separate regression run passed 71 tests.
