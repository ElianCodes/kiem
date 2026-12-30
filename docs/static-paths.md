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
