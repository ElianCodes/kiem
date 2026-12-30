# Static page URLs

Kiem passes the original named `params` to a static `load` function. Use `path` for the encoded, site-relative link and `site` for the configured HTTP(S) origin. Both are read-only context fields in TypeScript. With no origin, `site` is undefined, including in dev. A request loader still uses `request.url` for the request host and query.

```ts
import type { LoadContext } from 'kiem/types'

export function load({ path, site }: LoadContext) {
  return { href: path, canonical: path && site ? new URL(path, site).href : null }
}
```

```html
<link data-if="canonical" rel="canonical" data-bind-href="canonical">
<meta data-if="canonical" property="og:url" data-bind-content="canonical">
```

On older versions pass a known origin and the path assembled by the same helper that supplied `paths()` into the layout. With static bindings the template can move independently of the resolved URL.

| Template or parameter | Default path | With `trailingSlash: "never"` |
| --- | --- | --- |
| Home | `/` | `/` |
| Nested blog index | `/blog/` | `/blog` |
| Slug `2026-12-30` | `/blog/2026-12-30/` | `/blog/2026-12-30` |
| Article slug `404` | `/blog/404/` | `/blog/404` |
| Slug `react native` | `/blog/react%20native/` | `/blog/react%20native` |

Exempt the special 404 and 500 documents from canonical links and the sitemap. Their output filenames are `404.html` and `500.html`. Use a host adapter for explicit slash rules and check any host-specific normalization against the deployed URL. Preview never supplies a production origin.

## Named parameters in alpha.10

Each `[name]` consumes **one segment**. Pass a decoded string in `paths()`.
Use Unicode letters and numbers, underscores, hyphens and single ASCII spaces
between words. Literal route filenames keep their existing grammar. For
`src/pages/topics/[term].kiem`, a loader can publish two topics like this.

```ts
import type { LoadContext } from 'kiem/types'

export function paths() {
  return [{ term: 'react native' }, { term: 'Café 東京' }]
}

export function load({ params, path }: LoadContext) {
  return { title: params.term, href: path }
}
```

The first entry writes `topics/react native/index.html` with the default
layout. Use `data-bind-href="href"` to emit `/topics/react%20native/`.
The sitemap encodes the same URL. Request pages and API handlers receive
`params.term === 'react native'`. The type remains `Record<string, string>`.
When building a URL yourself, encode each value once with
`encodeURIComponent`. A plus sign in a path is a literal plus.

Leading, trailing and repeated spaces are invalid. Dots, slashes, backslashes,
percent escapes and traversal segments such as `..` are invalid parameter
values. Passing `react%20native` to `paths()` raises `INVALID_PATH_PARAMS`.
Kiem rejects encoded path separators before matching. A browser or host
may normalize dot segments before Kiem receives the request. Check deployed
behavior separately when the CDN owns static file routing.

### Compatibility and deferred forms

- **Existing redirects.** Review [redirect sources](redirects.md) on upgrade.
  A request pattern such as `/author/[id]` now owns `/author/Jo%20Smith`.
  An alias from that URL will fail ownership checks. Move the alias or narrow
  the request route. An alias can target the new URL on a read-only page.
- **Overlaps.** Static pages win over request patterns for reads. A literal
  request route wins over a parameter route. A literal static page and a
  `paths()` result claiming one URL fail with `DUPLICATE_OUTPUT`.
- **Required catch-alls.** `[...slug]` stays unsupported. The typed parameter
  contract has no segment arrays and the route planner has no precedence
  rule for variable-depth overlaps. Use `[topic].kiem` and
  `[topic]/[chapter].kiem` for two depths. Both can render a shared component.
- **Dots.** Keep `v1.2` as a display label and publish `v1-2` as the
  parameter. Dotted names can overlap public assets, Markdown exports and
  host-specific HTML aliases. Use a literal redirect from an unowned old
  URL to the new route when preserving incoming links.

## Limit concurrent static renders

Starting in alpha.12, static loaders can overlap while they wait for
independent reads. Set `renderConcurrency` in `kiem.config.json` to opt in.

```json
{ "renderConcurrency": 4 }
```

Omit the field or use **1** for the original serial behavior. The maximum
is **16**. A fraction, string or out-of-range value produces `INVALID_CONFIG`
before a page loader runs. Try a small value first. Compare elapsed time and
memory on the site and build machine you use.

- The bound covers all static paths in one build or analysis, including
  checks. A batch can cross templates. Request routes end a batch. Discovery,
  `paths()`, dev serving and request-time execution keep their existing behavior.
- Each batch starts in discovery order and waits for every started render to
  settle. One slow path can hold up the next batch. This bounds completed
  pages awaiting processing as well as running loaders. The build still holds
  output assets in memory. Larger batches can increase peak memory.
- HTML, script and motion assets, reports and diagnostics enter the build in
  discovery order. Paths with the same browser features share one pending
  bundle per build. If several renders fail, the earliest path in that order
  supplies the error. No later batch starts. A failed build keeps the last
  successful `dist`. External writes by loaders cannot be rolled back.
- Keep the default if loaders share mutable state, depend on call order or
  write to overlapping destinations. The limit counts pages. A loader that
  fires several requests or starts work without awaiting it can exceed a
  service quota. Apply service-specific throttling inside the data source.
  Synchronous JavaScript still uses the same thread.

### Reproduce the comparison

From a checkout with dependencies installed, run the following.

```sh
npm run build:framework
node --test test/render-concurrency.test.mjs
node scripts/bench-render.mjs 5
```

The [benchmark](../scripts/bench-render.mjs) creates 30 paths in a fresh
project and Node process for each sample. One loader waits 100 ms per path.
The CPU fixture performs 7.5 million integer iterations per path. Runs
alternate which limit goes first. Timing starts just before `buildSite`
and includes output writes. CPU time sums process user and system time.
Peak resident memory includes startup and framework imports. Output checking
runs after measurement. Each run checks a SHA-256 digest of sorted relative
paths, lengths and file bytes, including the manifest and sitemap.

The [tests](../test/render-concurrency.test.mjs) compare a mixed static and
request project across limits, including client bundles, Motion CSS, link
inspection, SEO and form warnings. A later batch has one failing loader at
`/19`. Another test makes two paths fail in reverse order and verifies that
a third loader finishes before the error returns and the next batch stays
idle.

### Local results · 30 December 2026

Linux x64, Node 24.24.0, development checkout based on `4bf2fe0` with
the concurrency patch. Each row gives the median of five fresh processes.
Parentheses show the elapsed range. Other builds shared the machine, so
absolute times and small differences are noisy. CPU time covers all threads
in the process and can exceed elapsed time.

| Loader | Limit | Elapsed ms | CPU ms | Peak RSS KiB |
| --- | ---: | ---: | ---: | ---: |
| 100 ms wait | 1 | 6,522 (4,696–7,750) | 2,978 | 82,812 |
| 100 ms wait | 4 | 2,095 (1,326–2,756) | 1,412 | 84,028 |
| Integer loop | 1 | 2,151 (875–2,413) | 2,775 | 83,364 |
| Integer loop | 4 | 2,187 (612–3,626) | 2,439 | 83,772 |

The waits overlapped. The CPU fixture showed no consistent advantage.
Each workload had one output digest across both limits and all five runs.
Generator metadata includes the framework version, so a new release can
change both digests.

| Loader | SHA-256 of the full output |
| --- | --- |
| 100 ms wait | `16624ee0276c4d07e5153573d8dbce5701713a3e91fa25477c44a8432c6f385a` |
| Integer loop | `86bd1966297270a3a4103d71983ddf9782348490681e2e4b19d421c4d621576b` |
