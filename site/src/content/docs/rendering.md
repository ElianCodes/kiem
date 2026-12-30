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

**A public build flag in Node** · Read one explicit value in a static loader. Here the only switch is the exact string `1`. Missing or empty values, `0` and `false` all select the preview title and suppress the script.

```ts src/pages/index.page.ts
export function load() {
  const publish = process.env.KIEM_DEMO_PUBLISH === '1'
  return {
    publish,
    title: publish ? 'Garden' : 'Preview',
    robots: publish ? 'index,follow' : 'noindex,nofollow',
  }
}
```

```kiem Inside the document head
<title>{{ title }}</title>
<meta name="robots" data-bind-content="robots">
<script data-if="publish" type="module" src="/analytics.js"></script>
```

In a generated project, create `public/analytics.js` with the single comment `/* Demo only */`. In a POSIX shell, run `KIEM_DEMO_PUBLISH=1 npm run kiem -- check --links`, then `KIEM_DEMO_PUBLISH=1 npm run build`. Start `npm run preview` without the flag. Inspect the built title, robots tag and script URL. The file under `public` is always public, even when no page links to it.

| Command | Static loader behavior |
| --- | --- |
| `dev` | Development mode. Restart with the new process environment after changing a shell flag. |
| `check`, `routes`, `inspect`, `why` | Production mode. Evaluate the current sources and process flags without replacing the previous build. |
| `build` | Production mode. Write the rendered result to disk. Rebuild to change published HTML. |
| `preview` | Serve previously built static files. Changing the environment here cannot alter those files. |

Kiem reads the environment inherited by the process. A per-command assignment overrides an exported shell value. The Node CLI does not load project `.env`, `.env.local` or mode files, and it has no `--mode` switch. A shell wrapper, hosting service or runtime can load its own files before Kiem starts. Vite's `import.meta.env.MODE` describes its mode. `DEV` and `PROD` can depend on the process environment, so use an explicit flag for publication.

Only expose values intended for visitors. Keep private values out of the loader result, public files, rendered attributes and thrown messages. Shell variables with the `VITE_` prefix may be available to Vite client code. Kiem adds no public prefix of its own. [Worker bindings](#bindings) apply separately at request time.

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

## [Validate live records](#records)

Check external data in `load()` before returning it. For example, give each row a unique ID and accept links only to your catalog. This helper keeps a record’s text visible if its link is missing or invalid.

```ts src/shared/catalog.ts
export function catalogLink(value: unknown) {
  if (typeof value !== 'string') return null
  const url = URL.parse(value, 'https://catalog.example/')
  return url?.origin === 'https://catalog.example' && !url.username && !url.password ? url.href : null
}
```

Return the result as `item.url` and use `<a data-bind-href="item.url">{{ item.title }}</a>`. A null value omits the attribute. Kiem allows relative URLs and the schemes `http`, `https`, `mailto` and `tel` in URL bindings. This check alone does not restrict the destination host.

On a built request page, Node and Workers keep the first bound ID and omit later bindings with the same value. An unsupported URL scheme on a bound anchor drops its `href` and leaves the text. The [server log](/docs/error-pages/#logs) reports `DUPLICATE_ID` or `UNSAFE_URL` with `recovery: "omitted"` once per affected binding per request. References to the first ID continue to point there. Validate relationships such as labels and their controls in your data.

Other failures still stop rendering. Examples include a clash with a literal ID, an unsafe form action or an unknown property. Omitting a form action could send the form to the wrong destination. Development, static checks and static builds remain strict. A check cannot predict the data a future request will return.

## [Use Worker bindings and waitUntil](#bindings)

Type the part of a binding you call. A request loader, page action or API handler can use the same `RequestContext<Env>`. The type describes what to expect. Configure the [Worker resource](/docs/deployment/#resources) separately.

```ts src/pages/api/status.ts
import type { RequestContext } from 'kiem/types'

interface Env {
  SIGNUPS?: {
    get(key: string): Promise<string | null>
    put(key: string, value: string): Promise<void>
  }
}

export async function GET({ env }: RequestContext<Env>) {
  if (!env.SIGNUPS) return new Response('Bind SIGNUPS to KV.', { status: 503 })
  const pending = await env.SIGNUPS.get('reader@example.test')
  return Response.json({ pending: pending === 'pending' })
}
```

| Where the code runs | `env` | `executionContext` |
| --- | --- | --- |
| Static loader | Absent | Absent |
| Dev or the standalone Node server | Empty object | Undefined |
| Kiem preview | Empty on Node, simulated assets for Worker-only output | Undefined |
| Cloudflare Worker | Worker bindings | Third argument of the Worker fetch handler |

Use `await` for work the response depends on. For optional work such as recording a demo receipt, call `executionContext?.waitUntil(store.put('demo-receipt', 'recorded'))`. The optional call skips the write when the context is absent. Kiem passes the original object so `waitUntil` retains its receiver. Outside a Worker you can inject an in-memory store into the built Node handler with `handler(request, { SIGNUPS: store })`.

Keep credentials in the hosting platform. Return only public fields to templates. Rendering a value into HTML makes it visible even when the page loads no JavaScript.
