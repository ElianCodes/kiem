# Forms & API routes

Keep a Markdown blog static and check a newsletter address on the server. Submit a native HTML form without browser JavaScript or return JSON from a separate endpoint. This demo saves no addresses and sends no email.

## [Run the example](#start)

After building Kiem, run these commands from the framework checkout. Open the URL printed by Vite. Follow the link from the Markdown homepage and submit `sam@example.org`. You should land on `/thanks/`.

```shell Terminal · repository root
npm run kiem -- why /signup --server --root examples/forms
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
```

## [Submit ordinary HTML](#form)

Replace the `signup` page with this form. Link to `/signup/` from your Markdown posts. The browser sends the field named `email`. Use `data-model` only if you also want a live preview or other local state.

```kiem @src/pages/signup.kiem
```

Kiem supports [`data-on-click`](/docs/state/#actions) for clicks. To handle submission, use the native form action above or add a `submit` listener in a module. This also handles submission from the keyboard.

`kiem lint` and the editor report `UNSUPPORTED_EVENT_DIRECTIVE` for `data-on-submit` on a `<form>` because Kiem never runs that handler. If a library reads this attribute, it still works. Kiem preserves it even with `--fix`, and `--deny-warnings` still fails. Other custom attributes such as `data-endpoint` and `data-on-ready` are unaffected.

## [Check the address on the server](#validate)

Create this shared helper. Accept one address from a URL-encoded or multipart form. Reject missing, repeated and malformed values. This simple format check cannot verify mailbox ownership.

```ts @src/shared/signup.ts
```

## [Handle POST beside the page](#action)

Replace the generated action with this handler. A failed check returns 422. A successful check redirects to a separate `GET`, so refreshing the result will not resubmit the form.

```ts @src/pages/signup.page.ts
```

> For a real newsletter, await your storage or mailing list operation before issuing the redirect. In a Worker handler, read configured bindings from `env`.

## [Give the redirect a destination](#thanks)

Replace the generated `thanks` page. Start the project with `npm run dev` and try `/signup/` with JavaScript disabled. Check for a 303 response followed by a `GET` for `/thanks/`.

```kiem @src/pages/thanks.kiem
```

## [Return JSON to API clients](#api)

Run `npm run kiem -- make api signup`, then replace the generated `GET` with this `POST`. The endpoint accepts the same form fields at `/api/signup/` and needs no template. The HTML form still posts to `/signup/`.

```ts @src/pages/api/signup.ts
```

> API modules can export `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` and `OPTIONS`. `GET` supplies `HEAD` by default. An unsupported method returns 405 with an `Allow` header. Use a bracketed segment such as `[id].ts` and read `params.id` for dynamic routes.

## [Test both responses](#verify)

With the dev server running, inspect a redirect, a validation error and a JSON result in a second terminal. Substitute the host and port that Vite printed.

```shell Terminal
curl -i -d 'email=sam@example.org' http://127.0.0.1:5173/signup/
curl -i -d 'email=invalid' http://127.0.0.1:5173/signup/
curl -i -d 'email=sam@example.org' http://127.0.0.1:5173/api/signup/
```

> Handlers receive `request`, `params`, `headers` and `env`. Bodies over 1 MiB return 413. Kiem rejects writes marked cross-site and checks the `Origin` header when present. Your application remains responsible for authorization and abuse prevention.
