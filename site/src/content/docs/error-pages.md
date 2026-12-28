# Error pages (404 & 500)

Show a custom page for a missing URL, handle a missing record in a loader and test what visitors see when a request fails.

## [Create a custom 404 page](#not-found)

Add these files to a [minimal project](/docs/getting-started/#install). Kiem builds the page once as `dist/client/404.html`. It works without a server adapter.

```kiem src/pages/404.kiem
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Page not found · Field notes</title>
    <link rel="stylesheet" href="/error.css">
  </head>
  <body>
    <main>
      <h1>Page not found</h1>
      <p>This page may have moved.</p>
      <a href="/">Browse all field notes</a>
    </main>
  </body>
</html>
```

```css public/error.css
body { font: 1.125rem/1.6 system-ui; color: #143d30; }
main { max-width: 32rem; margin: 15vh auto; padding: 1rem; }
a { color: inherit; }
```

The browser keeps the missing URL. At `/archive/missing/`, a relative link to `error.css` would request `/archive/missing/error.css`. Start links and asset paths with `/` so they work at every depth.

## [Check the status and the body](#verify)

Run these commands in the project directory. Rebuild and restart preview after editing your pages.

```shell Terminal · project
npm run build
npm run preview
```

In a second terminal, request two URLs that do not exist. Use the port printed by preview.

```shell Terminal · second window
curl -i http://127.0.0.1:4173/test
curl -i http://127.0.0.1:4173/archive/missing/
```

Both responses should have status **404** and include **Page not found** in the HTML. Repeat the checks against your deployed domain. Opening `/404.html` directly tests only the file. A `HEAD` request omits the body.

## [Deploy the fallback](#hosting)

- **Development, preview and Node** use the static 404 page for unmatched page URLs. In development, Vite handles asset requests separately.
- **Static hosting** serves the files in `dist/client`. Set the host’s error document to `/404.html` and preserve status 404. A redirect changes the URL. A rewrite to the homepage can return 200.
- **Cloudflare Workers Static Assets** needs a fallback policy. If the deployed URL returns 404 with an empty body, check `dist/wrangler.jsonc` after building.

On **Kiem 0.0.1-alpha.3**, add `"not_found_handling": "404-page"` to the generated `assets` object after each build. Keep all existing settings, including `"binding": "ASSETS"` for sites with a Worker. A fully static site has the following assets section.

```json dist/wrangler.jsonc · assets section
{
  "assets": {
    "directory": "./client",
    "not_found_handling": "404-page"
  }
}
```

The source checkout sets this automatically for static and hybrid sites that build a 404 page. Run `wrangler dev --config dist/wrangler.jsonc` and repeat the two requests on Wrangler’s port. Kiem preview alone cannot verify your [Cloudflare deployment](/docs/deployment/#cloudflare).

## [Return 404 or 500 from a loader](#response)

When a dynamic route matches, its loader decides whether a record exists. A returned [`Response`](/docs/rendering/#response) supplies its own status, headers and body. It bypasses both the page template and the static fallback.

Run `npm run kiem -- add node` in the same project, or use your existing server adapter. Create both files below. The empty title on the mint record simulates invalid server data.

```kiem src/pages/plants/[slug].kiem
<main>
  <h1>{{ title }}</h1>
  <a href="/">All field notes</a>
</main>
```

```ts src/pages/plants/[slug].page.ts
import type { RequestContext } from 'kiem/types'

export const render = 'request'

const plants = new Map([
  ['basil', { title: 'Growing basil' }],
  ['mint', { title: '' }],
])

function errorPage(status: 404 | 500) {
  const message = status === 404 ? 'Plant not found' : 'Could not load this plant'
  return new Response(
    `<!doctype html><title>${message}</title>
     <main><h1>${message}</h1><a href="/">All field notes</a></main>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    },
  )
}

export function load({ params }: RequestContext) {
  const plant = plants.get(params.slug)
  if (!plant) return errorPage(404)
  if (!plant.title) return errorPage(500)
  return { title: plant.title }
}
```

Use fixed public messages in this HTML. Keep request data, stack traces and exception messages out of the response. For an [API endpoint](/docs/forms/#api), return JSON with the same status instead.

Rebuild and restart preview. Basil renders the template with status 200. Sage has no record and returns 404. Mint returns 500 because its record is incomplete.

```shell Terminal · second window
curl -i http://127.0.0.1:4173/plants/basil/
curl -i http://127.0.0.1:4173/plants/sage/
curl -i http://127.0.0.1:4173/plants/mint/
```

## [What happens if a loader throws?](#server-error)

In Kiem 0.0.1-alpha.3, `src/pages/500.kiem` creates an ordinary route. Kiem does not automatically use it for exceptions.

- **During development**, an uncaught loader error returns HTTP 500 with [diagnostics](/docs/diagnostics/#dev). Send `Accept: application/json` to read the error as JSON.
- **At build time**, a failed static loader stops the build. Fix the source and build again.
- **At request time**, Node and Cloudflare return a generic `Internal Server Error` with HTTP 500 for an uncaught rendering error. Return a response from the loader to control the message for a failure you can handle.
- **On a static host**, the host controls server failures. A prebuilt page has no request loader running on that host.
