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

Exempt the special 404 and 500 documents from canonical links and the sitemap. Their output filenames are `404.html` and `500.html`. Use a host adapter for explicit slash rules and check any host-specific normalization against the deployed URL. Preview never supplies a production origin.
