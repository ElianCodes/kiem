# Static & request rendering

Choose when a route runs. Keep other pages static and return HTML, JSON, redirects or an error response.

## [Start at build time](#static)

By default Kiem calls `load()` during the build. Static loaders receive `params`. They can fetch data and calculate fields without sending the loader to the browser. The `build`, `routes`, `why`, `inspect` and `check` commands all execute static loaders.

```ts src/pages/weather.page.ts
export async function load() {
  return { updated: new Date().toISOString() }
}
```

> Run analysis commands only in trusted projects. Keep loader modules free of top-level side effects.

## [Render a request](#request)

Enable one adapter with `kiem add node` or `kiem add cloudflare`. Put `<h1>Hello, {{ name }}!</h1>` in `src/pages/hello.kiem`. Use the standard `Request` object in its loader. Try `/hello/?name=Ada`.

```ts src/pages/hello.page.ts
import type { RequestContext } from 'kiem/types'

export const render = 'request'
export function load({ request, headers }: RequestContext) {
  const name = new URL(request.url).searchParams.get('name')
  headers.set('X-Rendered-By', 'Kiem')
  return { name: name?.trim() || 'world' }
}
```

> Rendered HTML defaults to `Cache-Control: private, no-store`. To set headers on that HTML, edit `headers` in `load()`.

## [Return a Response](#response)

A request loader may return a Web `Response` directly. The response supplies its own status, body and headers. This bypasses the template. Keep a matching page file to register the route. Page loaders handle `GET` and `HEAD`. Export `POST` alongside the loader to handle a form.

```ts src/pages/lookup.page.ts
import type { RequestContext } from 'kiem/types'

export const render = 'request'
export function load({ request }: RequestContext) {
  const key = new URL(request.url).searchParams.get('key')
  if (key === 'old') return new Response(null, {
    status: 308, headers: { Location: '/notes/' }
  })
  if (key !== 'basil') return new Response('Missing', { status: 404 })
  return Response.json({ title: 'Basil' })
}
```

> Do not return a `Response` from a build-time loader. Request reports describe potential template output. They cannot measure arbitrary response bodies.

See [Error pages](/docs/error-pages/#response) for a working loader that returns HTML with status 404 or 500.

## [Verify the boundary](#check)

A request route with no interactive components can still ship 0 B JS. That does not make the route static. Check both properties when you need both guarantees.

```shell Terminal
kiem why /hello --server --js
kiem check /hello --max-js 0
kiem check /hello --static
```

> The last command deliberately fails for the `/hello` request route.
