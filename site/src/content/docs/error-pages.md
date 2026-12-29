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

Starting with **Kiem 0.0.1-alpha.4**, the Cloudflare adapter sets this automatically for static and hybrid sites that build a 404 page. Run `wrangler dev --config dist/wrangler.jsonc` and repeat the two requests on Wrangler’s port. Kiem preview alone cannot verify your [Cloudflare deployment](/docs/deployment/#cloudflare).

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

## [Create a custom 500 page](#server-error)

> **New in Kiem 0.0.1-alpha.4.** If you used `src/pages/500.kiem` as an ordinary page in `0.0.1-alpha.3`, rename it before upgrading. A slug of `404` or `500` generated by `paths()` creates an ordinary page. On `0.0.1-alpha.3`, use an [explicit response](#response) for failures you can handle.

Add a static page for unexpected errors in request loaders and page rendering. Use the stylesheet from the [404 example](#not-found). Start asset URLs with `/` because the browser keeps the failing request URL. Keep the page independent of the service that might fail.

```kiem src/pages/500.kiem
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Something went wrong · Field notes</title>
    <link rel="stylesheet" href="/error.css">
  </head>
  <body>
    <main>
      <h1>Something went wrong</h1>
      <p>Try again in a few minutes.</p>
      <a href="/">Browse all field notes</a>
    </main>
  </body>
</html>
```

Kiem builds `dist/client/500.html` once. Node and Cloudflare include the finished HTML in the server bundle, so an error needs no second request or loader call. A failed page request returns status **500** with `Cache-Control: no-store`. Headers set by the failing loader are discarded. Without a custom page the response is plain text, `Internal Server Error`.

- A loader that **returns** a `Response` keeps its status, headers and body. This includes JSON with status 500.
- Exceptions in API endpoints and form actions keep the generic error response. Handle expected errors in those functions.
- A static loader may supply data for `500.kiem`. Setting `render = 'request'` there produces `STATIC_ERROR_PAGE`. A failed static loader stops the build.
- On a static host, configure the host’s own error document if it supports 500 pages. A prebuilt page has no request loader running on that host.

## [Test an unexpected failure locally](#test-500)

In the same project with a server adapter, add this temporary route. Remove both test files before deploying.

```kiem src/pages/broken.kiem
<main><h1>Field notes</h1></main>
```

```ts src/pages/broken.page.ts
export const render = 'request'

export function load() {
  throw new Error('Example loader failure')
}
```

Run `npm run dev` and open `/broken/` to see the [development diagnostics](/docs/diagnostics/#dev). Send `Accept: application/json` for structured details. Stop the dev server and test the production build.

```shell Terminal · project
npm run kiem -- why /500 --server
npm run build
npm run preview
```

```shell Terminal · second window
curl -i http://127.0.0.1:4173/broken/
```

Look for status **500** and **Something went wrong** in the HTML. The visitor should never see the exception message. A direct request for `/500.html` only checks the static file.

## [Find the failure in the server log](#logs)

In a built Node or Cloudflare app, repeat the request to `/broken/?example=one`. Look for one JSON line on the server’s error console. It identifies the method, route pattern, diagnostic code and available source coordinates. The stack lists script locations, including the original exception’s frames when available.

A thrown loader error produces `LOADER_FAILED`. A failing action or API handler produces `HANDLER_FAILED`. Rendering can give a more specific code such as `UNKNOWN_PROPERTY`. A custom 500 page keeps the log entry. Returning a `Response` deliberately, even one with status 500, produces no exception log.

For a URL such as `/plants/basil/?example=one`, the log uses `/plants/[slug]`. Kiem leaves out request data and exception messages, which can contain that data. Use the host’s log collector to forward these events. Kiem has no `onError` hook. For application-specific reporting, catch and report inside your loader or handler, then rethrow to keep the default response.
