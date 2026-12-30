# Build & deploy

Pick the output that fits your host. Serve only public files and keep server code and manifests private.

| Target | Public files | Request handling and local test |
| --- | --- | --- |
| Static host | Upload `dist/client/` | Serve directory indexes and `404.html`. Use `kiem preview` for local files. A [host rewrite](#host-actions) needs a separate service. |
| Node | Expose only `dist/client/` | Ship all of `dist/` privately. For handlers, run `node dist/server.mjs`. Preview uses the Node handler when present. |
| Cloudflare | Wrangler serves `dist/client/` | Use `dist/wrangler.jsonc`. Handlers add `dist/worker.mjs`. With no Node bundle, preview supplies local assets to the Worker. Use `wrangler dev --local --config dist/wrangler.jsonc` for real Worker APIs and local bindings. |
| Netlify | Publish `dist/client/` | Enable Pretty URLs for static pages and generated `_redirects`. |
| Vercel | Stage `dist/.vercel/output/` | Static Build Output API v3 with public files under `static/`. |

When upgrading from alpha.8, keep your config and run `kiem add` for your current host, such as `kiem add cloudflare`. This installs the matching adapter package. Preview the changes with `--dry-run`.

## [Check which routes need a server](#requirements)

The [signup page](/docs/forms/#form) serves a prebuilt GET and runs POST on the server. It can pass a zero-JS budget while failing the static check. Follow `REQUEST_ROUTE` to `src/pages/signup.page.ts`. Keep the action on Node or Workers, or change the form to target a backend you operate separately.

```shell Terminal · project directory
kiem doctor --json
kiem check --static --json
kiem why /signup --server
```

After building, open `/signup/` directly and submit the form. Look for a 303 followed by a GET of `/thanks/`. Check that a missing path returns 404 with the expected document. Never upload the manifest, handler bundles or Wrangler config as public assets.

## [Static hosting](#static)

Run the checks below in a generated project. Upload only `dist/client` to a static host. Configure directory indexes and use `404.html` as the error document if you created a [custom 404 page](/docs/error-pages/#not-found).

```shell Terminal
kiem check --static
kiem build
kiem preview
```

> Preview runs a local server. No command here changes a deployment or DNS.

## [Let the host handle a form POST](#host-actions)

A static contact page can send a POST to a separate backend on the same origin. Publish `dist/client` and configure the host to forward `POST /api/contact/` to that service. The frontend needs no Kiem adapter. Use a [Kiem action](/docs/forms/#action) instead when the site itself should handle the submission.

```json kiem.config.json
{
  "hostActions": ["/api/contact/"]
}
```

This tells [the link checker](/docs/cli/#links) who owns the destination of `<form method="post" action="/api/contact/">`. You still need to configure the actual rewrite on the host. A native form sends form fields. For a service that expects JSON, follow [the contact example](/docs/forms/#json).

Run `kiem check --static --links`. Look for `POST /api/contact/ · host-managed (unverified)`. The checker stays offline. A successful build or a visit to `kiem preview` cannot establish that the host forwards the method, path and body.

Rehearse the JSON flow locally from the framework checkout.

```shell Terminal
node bin/kiem.mjs build --root examples/contact
node examples/contact/mock.mjs
```

Open `http://127.0.0.1:4174/contact/` and inspect the request in the browser’s Network panel. Submit all required fields with `reader@example.test` and expect a JSON POST to `/api/contact/` and an empty 204 response. A different valid address should return 422 and keep the fields editable. Repeat against your hosting emulator with its own rewrite and a test backend before publishing.

## [Generator metadata](#generator)

Kiem adds a generator tag to the document head on static and request pages, including pages that use the default shell. View the page source after a build. For example, a build with Kiem 0.0.1-alpha.6 would show:

```html Page source
<meta name="generator" content="Kiem v0.0.1-alpha.6">
```

The default, `true`, makes the installed framework version public. Set `generator` to `"name"` to show only `Kiem`, or to `false` to skip automatic insertion. An existing generator tag from your page or layout always wins. To remove an authored tag, edit the template too.

```json kiem.config.json
{
  "generator": "name"
}
```

This adds HTML only. It sends no browser JavaScript or telemetry. API endpoints and responses returned directly by a loader keep their original bodies.

## [Sitemaps and robots](#site)

Set a production origin to generate `sitemap.xml` and `robots.txt` at build time. Kiem lists concrete static URLs and excludes request routes and the 404 and 500 error documents. Existing files in `public` take priority. In the development version targeting alpha.10, the generated sitemap also omits rendered `noindex` and `none` pages and pages with a different or ambiguous canonical. A noindex page remains accessible. Use `draft: true` in the blog preset to withdraw the page.

```json kiem.config.json
{
  "site": "https://example.com"
}
```

> Use an origin with `http` or `https`, without a path. Put canonical links in your layout.

## [Node server](#node)

For a project with request routes, enable Node and rebuild. Deploy the entire `dist` directory to the server. Keep `dist/client` as the only public directory.

```shell Terminal
kiem add node
kiem build
node dist/server.mjs
```

> The server uses `127.0.0.1:3000` by default. Configure `HOST` and `PORT` for your platform. A fully static build needs no server entry.

## [Shut down the Node server](#shutdown)

During a deploy, send `SIGTERM` to the Node process. Pressing Ctrl+C sends `SIGINT` and follows the same steps. The server stops accepting connections, closes idle keep-alive sockets and lets active requests finish. It exits with code 0 after draining. If requests are still open after 10 seconds, it logs a timeout and exits with code 1, interrupting those requests.

Set `KIEM_SHUTDOWN_TIMEOUT_MS` to a positive integer in milliseconds (up to 2147483647) to change that deadline. For example, run `KIEM_SHUTDOWN_TIMEOUT_MS=20000 node dist/server.mjs` for a 20-second window. Allow more time than that before your host forcibly stops the process. Repeating the signal leaves the original deadline in place.

Only `node dist/server.mjs` installs these signal handlers. If you import `serve()` from `dist/server/entry.mjs`, your application controls shutdown.

## [HTTPS reverse proxy](#proxy)

If a proxy handles HTTPS and forwards requests to Node over HTTP, tell the generated server which origin visitors use. Set `site` before building or set `KIEM_ORIGIN` when you start the server. Use the public scheme, hostname and optional port, without a path.

```shell Terminal
KIEM_ORIGIN=https://preview.example.com node dist/server.mjs
```

The server uses `KIEM_ORIGIN` first, then the built `site`, then the listening socket. It uses that same origin for `request.url`, the request’s host header and the write check. A redirect built with `new URL('/thanks/', request.url)` now points to the public site. Forwarded headers never select the origin. Restrict direct access to the listener and have the proxy reject unknown hosts.

Use one origin per server. Redirect aliases at the proxy before visitors fill in a form, or start a separate instance for each hostname. Set `KIEM_ORIGIN` for preview deployments to override the production `site` without changing the sitemap. Local development and `kiem preview` use the local listener. Workers use the incoming request URL.

> **Form returns 403?** Compare the browser’s `Origin` with the public URL, including its scheme and port. Restart Node after changing `KIEM_ORIGIN`. A write marked `Sec-Fetch-Site: cross-site` is rejected even when the origins match. Since alpha.8, `site` no longer authorizes a second origin for writes. Requests with neither header still need application-level permission checks.

## [Netlify and Vercel](#static-adapters)

Choose one static target with `kiem add netlify` or `kiem add vercel`. Run `kiem check --static` and `kiem build`. The generated files stay inside `dist/`. Kiem leaves your host account and root configuration untouched.

- For Netlify, publish `dist/client` with Pretty URLs enabled. Kiem writes one rule per source to `_redirects`. Netlify matches both trailing slash spellings, including file aliases. Keep your own `public/_redirects` only if you omit Kiem redirect rules.
- For Vercel, use `dist` as the staging directory for a prebuilt deployment. The adapter writes `.vercel/output/config.json` there and copies the public files into `.vercel/output/static/`. Generated redirects match GET and HEAD. The escaped source pattern must fit within 4,096 characters. Never expose the entire staging directory as a static site.

These alpha adapters support prebuilt pages and files. Leave `trailingSlash` unset. Use Node or Cloudflare for enforced slash policies, request rendering, API endpoints or Kiem form actions. To switch, disable the previous adapter in `kiem.config.json` before running `kiem add`.

For Netlify, keep encoded paths such as `/old%20guide`, `/a%2Bb` and `/caf%C3%A9` in the generated rules. A raw `+` and `%2B` identify different URLs. The local Netlify handler decodes paths before matching and can miss rules that work on the CDN. No manual TOML rules are needed.

Choose a consistent destination for each Netlify page. Kiem emits `docs.html` for `/docs` and `docs/index.html` for `/docs/` to avoid a second redirect. A build targeting both spellings of one page fails.

Keep form submissions off redirect aliases. Test query forwarding, slash normalization, custom 404 pages and existing host rules on a deploy preview. See the [migration fixture and verification steps](https://github.com/Kiemlabs/kiem/blob/main/docs/redirects.md#verify-the-migration-fixture).

## [Cloudflare](#cloudflare)

Use `kiem add cloudflare`. Kiem writes `dist/wrangler.jsonc` and an assets directory. A request route, page action or API endpoint adds `dist/worker.mjs`. Use Web APIs in Worker loaders. To request a custom hostname, set `cloudflareDomain` in the config.

```json kiem.config.json
{
  "cloudflare": true,
  "cloudflareDomain": "example.com",
  "site": "https://example.com"
}
```

> With Wrangler installed, run `wrangler dev --config dist/wrangler.jsonc` after building. Review the generated name and custom domain before deploying.

Check the [404 fallback](/docs/error-pages/#hosting) with Wrangler before deploying. Test a missing URL and inspect both its status and body.

## [Keep Worker resource bindings across builds](#resources)

For a Worker with a request page, API or action, declare resources in `kiem.config.json`. Kiem recreates `dist/wrangler.jsonc` on every build. The all-zero namespace ID below is a local example. Use a provisioned resource ID for deployment.

```json kiem.config.json
{
  "cloudflare": true,
  "cloudflareBindings": {
    "kv_namespaces": [
      { "binding": "SIGNUPS", "id": "00000000000000000000000000000000" }
    ]
  }
}
```

Each supported array accepts these fields as nonempty strings.

| Resource | Required fields per entry |
| --- | --- |
| `kv_namespaces` | `binding`, `id` |
| `d1_databases` | `binding`, `database_name`, `database_id` |
| `r2_buckets` | `binding`, `bucket_name` |

Use a unique binding name across all arrays. Kiem reserves `ASSETS` and controls the Worker entry, asset directory, routes and compatibility date. Other fields, including commands and remote mode, produce `INVALID_CLOUDFLARE_BINDINGS`. Keep credentials out of this file.

Try [typed storage](/docs/rendering/#bindings) in a temporary copy of the [native form](/docs/forms/#start). Run these commands from the framework checkout with Wrangler installed.

```shell Terminal
demo=$(mktemp -d)
cp -R examples/forms/src "$demo/"
cp -R examples/forms/bindings/src/. "$demo/src/"
cp examples/forms/bindings/kiem.config.json "$demo/"
npm run kiem -- build --root "$demo"
wrangler dev --local --config "$demo/dist/wrangler.jsonc"
```

Open `/signup/` on the local URL and submit `reader@example.test` twice. Only this fixed address is accepted. The form and `POST /api/signup/` share one pending record. Open `/api/signup/` to see `pending` and, after the background receipt runs, `recorded`. The demo sends no mail. The read before the write illustrates sequential retries and gives no atomic guarantee for concurrent submissions.

Run `node --test test/bindings.test.mjs` to exercise the in-memory implementation. A missing store returns 503 with the binding name. Kiem preview alone cannot verify the KV configuration.
