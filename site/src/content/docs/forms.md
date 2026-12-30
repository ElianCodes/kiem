# Forms & API routes

Keep a Markdown blog static and check a newsletter address on the server. Submit a native HTML form without browser JavaScript or return JSON from a separate endpoint. This demo saves no addresses and sends no email.

| Flow and Kiem adapter | Request and response | Browser behavior |
| --- | --- | --- |
| [Page action](#form) on Node or Workers | URL-encoded POST → HTML error or 303 redirect | No JS required. The browser navigates to the result. |
| [Kiem API](#api) on Node or Workers | URL-encoded or multipart POST → JSON | No JS required to send. A native submission displays raw JSON. Use JS for inline feedback. |
| [Existing JSON API](#json) with a static frontend, no adapter | `application/json` POST → 204 or an error | JS encodes the request. Without it, visitors get an email link. |

## [Run the example](#start)

After building Kiem, run these commands from the framework checkout. Open the URL printed by Vite. Follow the link from the Markdown homepage and submit `sam@example.org`. You should land on `/thanks/`.

```shell Terminal · repository root
npm run kiem -- why /signup --server --root examples/forms
npm run kiem -- check / --max-js 0 --root examples/forms
npm run kiem -- check /signup --max-js 0 --root examples/forms
npm run kiem -- dev --root examples/forms
```

> `GET` serves prebuilt HTML. `POST` executes a handler. The zero-byte check passes, but `kiem check /signup --static` fails because a static host alone cannot process the form.

## [Add the form to your own project](#create)

Run these commands in a generated project. Use `cloudflare` in place of `node` for Workers. The action generator creates `signup.page.ts` beside `signup.kiem`. If you already have this loader, add `POST` to it by hand and keep `load()`.

```shell Terminal · generated project
npm run kiem -- add node markdown
npm run kiem -- make page signup
npm run kiem -- make action signup
npm run kiem -- make page thanks
mkdir -p src/shared
```

## [Submit ordinary HTML](#form)

Replace the `signup` page with this form. On a fresh starter, open `/signup/` directly or add `<a href="/signup/">Try signup</a>` to `src/pages/index.kiem`. The browser sends the field named `email`. Use `data-model` only if you also want a live preview or other local state.

```kiem @src/pages/signup.kiem
```

Kiem supports [`data-on-click`](/docs/state/#actions) for clicks. To handle submission, use the native form action above or add a `submit` listener in a module. This also handles submission from the keyboard.

`kiem lint` and the editor report `UNSUPPORTED_EVENT_DIRECTIVE` for `data-on-submit` on a `<form>` because Kiem never runs that handler. If a library reads this attribute, it still works. Kiem preserves it even with `--fix`, and `--deny-warnings` still fails. Other custom attributes such as `data-endpoint` and `data-on-ready` are unaffected.

## [Check the address on the server](#validate)

Save this helper in `src/shared`. It accepts a single address from a URL-encoded or multipart form. For a correction it keeps one short, single-line value. Missing, repeated and oversized fields return an empty value. This simple format check cannot verify mailbox ownership.

```ts @src/shared/signup.ts
```

## [Handle POST beside the page](#action)

Replace the generated action with this handler. On a 422 response the visitor can follow the error link to correct the address and resubmit without JavaScript. The handler escapes the value before placing it in the HTML attribute. Never echo sensitive fields such as passwords. A successful check redirects to a separate `GET`, so refreshing the result will not resubmit the form.

```ts @src/pages/signup.page.ts
```

> For a real newsletter, await your storage or mailing list operation before issuing the redirect. For a local Worker example, [use typed storage](/docs/deployment/#resources) from `env`.

## [Give the redirect a destination](#thanks)

Replace the generated `thanks` page. Start the project with `npm run dev` and try `/signup/` with JavaScript disabled. Check for a 303 response followed by a `GET` for `/thanks/`.

```kiem @src/pages/thanks.kiem
```

## [Return JSON to API clients](#api)

Run `npm run kiem -- make api signup`, then replace the generated `GET` with this `POST`. The endpoint accepts the same form fields at `/api/signup/` and needs no template. The HTML form still posts to `/signup/`. For a service expecting a JSON request body, see [Send JSON to an existing endpoint](#json).

```ts @src/pages/api/signup.ts
```

> API modules can export `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` and `OPTIONS`. `GET` supplies `HEAD` by default. An unsupported method returns 405 with an `Allow` header. Use a bracketed segment such as `[id].ts` and read `params.id` for dynamic routes.

## [Limit request bodies per route](#body-limit)

Page actions and API routes accept up to **1 MiB (1,048,576 bytes)** by default. In alpha.11 the limit is fixed. Starting in alpha.12, export `bodyLimit` from a server module to change the limit for that route. This example accepts up to 2 MiB and reports the number of bytes received.

```ts src/pages/api/upload.ts
import type { RequestContext } from '@kiemlabs/kiem/types'

export const bodyLimit = 2 * 1024 * 1024

export async function POST({ request }: RequestContext) {
  const bytes = await request.arrayBuffer()
  return Response.json({ received: bytes.byteLength })
}
```

For a form action, put the same export beside `POST` in the page's `.page.ts` file. A smaller value such as `4096` can tighten a signup route. The limit covers the entire request body, including multipart fields and boundaries. It applies to all methods with bodies and every URL handled by that module. A static page's GET remains static.

Use a positive safe integer in bytes. Strings such as `"2 MB"`, zero and fractions produce `INVALID_BODY_LIMIT` during route discovery. Rebuild to change a deployed limit. Removing the export restores the default.

Kiem returns **413 Payload Too Large** before calling the handler if `Content-Length` exceeds the limit or the bytes received cross it. This also covers chunked requests. A body exactly at the limit is allowed.

Kiem buffers the whole body in memory, even if your handler reads `request.body` as a stream. Allow room for copies, parsing and concurrent requests. Check your proxy, hosting provider and Worker memory and upload limits before raising the cap. A host may reject uploads earlier. For large streaming uploads, use a dedicated upload service or direct storage uploads.

## [Test both responses](#verify)

Starting in alpha.12, [`kiem/testing`](https://github.com/Kiemlabs/kiem/blob/main/docs/testing.md) lets you send a Request to a page action in Node’s test runner. Use the browser checks below to cover the native form and the redirect too.

With the dev server running, inspect a redirect, a validation error and a JSON result in a second terminal. Substitute the host and port that Vite printed.

```shell Terminal
curl -i -d 'email=sam@example.org' http://127.0.0.1:5173/signup/
curl -i -d 'email=sam@example' http://127.0.0.1:5173/signup/
curl -i -d 'email=sam@example.org' http://127.0.0.1:5173/api/signup/
```

**Manual keyboard and screen reader check.** Disable JavaScript and submit `sam@example` on `/signup/`. This address can pass the browser’s email check, but the example expects a dot in the domain. Check that the 422 page announces the error in its title. Press Tab, then Enter on the correction link. Verify that focus reaches the email field and the reader announces the label, invalid state and error. Append `.org` and submit again to reach `/thanks/`.

**Offline checks.** From a built framework checkout, run `node --test test/forms.test.mjs test/site.test.mjs`. The tests use Vite middleware, the built Node app and the generated Worker with a local asset binding. Dev adds the Vite client and shows a diagnostic for an unexpected failure. Production serves a generic 500. The tests also copy all five snippets into a minimal starter. HTTP and DOM assertions cannot verify screen reader announcements or Cloudflare’s live routing.

> Handlers receive `request`, `params`, `headers` and `env`. The [request body limit](#body-limit) defaults to 1 MiB. Kiem rejects writes marked cross-site and checks the `Origin` header when present. Your application remains responsible for authorization and abuse prevention. If a form returns 403 behind a [reverse proxy](/docs/deployment/#proxy), check the public origin.

## [Send JSON to an existing endpoint](#json)

Suppose an existing service accepts a JSON request at `/api/contact/` on the same origin. A native form sends form fields. If the service accepts those, prefer the [native form](#form). For a JSON-only service, use a small browser module on a static page. The endpoint must already exist and validate the submission on the server.

This example sends six strings. The HTML names `first-name` and `last-name` map to the API keys `firstName` and `lastName`. Check the expected names when migrating a component. Replace the example email with a working alternative before publishing. Without JavaScript the email link remains available and the form stays hidden.

The host forwards one exact POST path to the API. Declare it for [offline link checks](/docs/deployment/#host-actions). This setting creates no endpoint. Kiem preview can show the form but cannot forward the request.

```json @kiem.config.json
```

The layout loads one shared module on both pages. Only the contact page fills the [scripts slot](/docs/layouts/#fill). Serve both modules directly from `public/`.

```kiem @src/layouts/Shell.kiem
```

```js @public/shared.js
```

```kiem @src/pages/contact.kiem
```

```js @public/contact.js
```

Run these checks in the project directory. The JS report for `/contact` lists both scripts. The homepage only needs `shared.js`. Publish only `dist/client/`.

```shell Terminal · project directory
kiem why /contact --js
kiem check --static --links
```

## [Test the JSON form locally](#mock)

From a built [framework checkout](/docs/getting-started/#checkout), run `examples/contact` with its local mock. The mock serves the files and handles POST on the same origin. It sends no email and stores nothing.

```shell Terminal · repository root
npm run kiem -- build --root examples/contact
node examples/contact/mock.mjs
```

Open `http://127.0.0.1:4174/contact/`. Fill the required fields with sample data and use `other@example.test`. Tab to Send and press Enter twice. Look for one JSON request, a 422 response and a status message. Read-only text fields preserve focus. The submit listener blocks duplicates while the button has `aria-disabled`.

Stop the mock and retry to simulate a network failure. The fields should stay filled and editable. Restart it and retry with `reader@example.test` for 204 and a reset. This example treats any 2xx response as success. Reload with JavaScript disabled to check the email fallback.
