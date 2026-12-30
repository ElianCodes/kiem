# Test page moves alongside forms and request routes

Use the CLI from this checkout. Node and Workers support arrived in alpha.8. The Netlify and Vercel checks below require the adapters from this branch.

A visitor has bookmarked `/old%20guide`. Create `src/pages/guide.kiem` and give the old URL a temporary redirect while testing. Add this to `kiem.config.json` in a disposable project.

```json
{
  "node": true,
  "trailingSlash": "never",
  "redirects": [
    { "from": "/old%20guide", "to": "/guide", "status": 302 }
  ]
}
```

From this checkout, set `SITE` to the absolute project directory and run the following.

```sh
npm run build
node bin/kiem.mjs check --root "$SITE"
node bin/kiem.mjs build --root "$SITE"
PORT=3000 node "$SITE/dist/server.mjs"
```

In a second terminal inspect the first response and then the destination.

```sh
curl -I 'http://127.0.0.1:3000/old%20guide/?tag=a&tag=b'
curl -I 'http://127.0.0.1:3000/guide?tag=a&tag=b'
```

Expect 302 with `Location: /guide?tag=a&tag=b`, then 200. Try the old path without its final slash. Switch to 301 only after verifying the permanent move. A browser may remember a permanent redirect after a rollback.

For **Cloudflare Workers Static Assets**, replace `"node": true` with `"cloudflare": true`, rebuild, and use `wrangler dev --local --config dist/wrangler.jsonc` from the project directory. Repeat the checks against the URL Wrangler prints. The build emits `dist/client/_redirects` and sets HTML handling in Wrangler. Kiem preview reads the private plan and cannot prove CDN behavior. Check the real deployment separately before moving traffic.

## Keep form submissions separate from page moves

In a copy of [the newsletter example](../examples/forms), replace the config with this one.

```json
{
  "node": true,
  "markdown": true,
  "trailingSlash": "always",
  "redirects": [
    { "from": "/complete", "to": "/thanks/", "status": 302 }
  ]
}
```

Build and run as above. Submit the form on both spellings of its action URL. The demo validates an address without saving or sending anything.

```sh
curl -i -d 'email=reader%40example.org' http://127.0.0.1:3000/signup
curl -i -d 'email=invalid' http://127.0.0.1:3000/signup/
curl -i -d 'email=reader%40example.org' http://127.0.0.1:3000/api/signup
curl -i -d 'email=reader%40example.org' http://127.0.0.1:3000/complete
```

Expect 303, 422, JSON success and 405 respectively. A GET on `/complete` returns 302. A POST goes to the action URL directly. Kiem preserves the handler's own Location. If you choose `"trailingSlash": "never"`, also change the example's 303 destination to `/thanks` to avoid a second redirect.

A concrete destination like `/author/sam/` can match a read-only request page such as `author/[slug].kiem`. Check the final response on the host. A matching pattern cannot guarantee the loader has a record for Sam. Aliases cannot take over a request route or target an API endpoint or a page with a form action.

**Upgrading to alpha.10.** Single spaces between words now match named
parameters. For example, `author/[slug].kiem` in request mode also owns
`/author/Jo%20Smith`. An existing redirect from that URL triggers
`REDIRECT_CONFLICT`. Move the redirect or narrow the request pattern before
deploying. A redirect to a read-only page at that URL is valid. See
[named parameters](static-paths.md#named-parameters-in-alpha10).

### Cloudflare dispatch

For mixed sites, replace the Node flag with `"cloudflare": true`. The Worker checks redirects before application handlers and falls back to the asset binding. The same rules are never emitted into a second asset redirect file. Projects with an API or action already use Worker-first dispatch. For request pages alone, adding redirects or a slash policy requires `"redirectsInWorker": true`. This opts into running the Worker even for static assets and can add billable invocations. Without that opt-in the build stops. Keep existing host rules if this cost is unsuitable.

An explicit owner must be possible. With a policy active, Kiem reports
`REDIRECT_INVALID_POLICY` if `redirectsInWorker: false` would be ignored by
an API or action project, or if `true` selects a Worker that does not exist.
Earlier versions silently ignored these choices. Remove the contradictory
setting to preserve the existing dispatch. To keep rules outside Kiem,
remove the Kiem redirect and slash policy together and verify the host's
handling of both spellings and every POST endpoint.

**Cloudflare Pages and Pages Functions are unsupported.** The adapter
targets Workers and Workers Static Assets. A Pages upload of `dist/client`
would omit Wrangler's HTML handling policy. Kiem does not emit a Pages
Functions integration or an exclusion table for Function-owned paths.
The probe accepts `pages` and `pages-functions` as unsupported handoffs.
Both return without sending requests.

On a static-only fixture, Miniflare 5.20261217.1 returned **307** for automatic slash changes with both `always` and `never`. Kiem preview returned **301** for the same GET and HEAD requests. An explicit `/old` move returned the configured 301 and preserved duplicate query values in both. POST to that alias returned 301 in local Workers Static Assets and 405 in preview. These observations apply to local simulation. Verify the deployed host separately.

## Current limits

- Select one adapter for redirect-enabled projects. Node requires the generated server even when every page is static. Uploading just its client files loses redirects. A project-wide `kiem check --static` reports `REDIRECT_SERVER` in that case. A scoped check tests only the selected page. Use `kiem why --server` to see who executes the redirect policy.
- Use literal same-origin paths with an explicit 301 or 302. A page move covers both source slash spellings. A file move such as `/rss.xml` to a public `/blog.xml` matches only the exact path on Node and Vercel. Netlify also matches the slash-ended spelling of a file alias.
- On Workers assets choose `always` or `never`. On Node omitting the policy preserves the written destination and existing sitemap behavior. With `ignore`, both page spellings work and generated page URLs use a final slash.
- The policy affects generated sitemaps. Review any hand-written sitemap, canonical links and existing inbound links yourself. Ordinary link checks still expect final URLs.
- The build refuses to combine native `public/_redirects` and these options. Leave projects with external short links or host-specific patterns on their existing native rules. Keep backups outside the public directory.
- A redirect source cannot use a declared `hostActions` path, including a slash spelling generated by Kiem.
- GET and HEAD are the portable contract. On static-only Cloudflare deployments the CDN owns other methods. Do not rely on static rules to handle form submissions.

## Verify the migration fixture

The [portable redirects RFC](https://github.com/Kiemlabs/kiem/tree/471bd5a546239372d349a9cad6a878a141ee7c65/docs/rfcs/portable-redirects) defines eight tag moves and a feed. The [probe](../scripts/redirect-probe.mjs) checks both page spellings, one file source and nine independent destinations with GET and HEAD, with and without a synthetic query. The 68 first responses must return exactly 301 with the expected Location. The 36 separate destination requests must return 200. A 404 page, HTML refresh, second redirect or lost query fails the check.

### Reproduce the local checks

From the repository root, install the framework and build once. The test suite uses no platform account. The optional helper loads the listed development tools from an isolated directory and tests fresh output without sending network requests.

```sh
npm ci
npm run build
node --test test/redirects.test.mjs test/static-adapters.test.mjs test/redirect-probe.test.mjs
TOOLS=$(mktemp -d)
npm install --prefix "$TOOLS" --ignore-scripts --no-audit --no-fund \
  @netlify/redirects@4.1.7 @netlify/static@4.0.1 @netlify/redirect-parser@16.1.1 \
  @vercel/routing-utils@6.6.6 ajv@6.15.1
node scripts/static-host-probe.mjs "$TOOLS"
```

Local observations on 29 December 2026 with Node 24.24.0 and the versions above. These checks cover different layers.

| Target | Local result |
| --- | --- |
| Node | 104/104 HTTP checks on the generated server via loopback. Test the production proxy separately. |
| Netlify | 40/104 through the local redirect and static handlers. The redirect handler decodes the path before matching, so all 64 encoded tag requests returned 404. |
| Vercel | The generated v3 output passed the route schema, normalization and 104 local pathname checks. |

The [static host probe](../scripts/static-host-probe.mjs) also checks generated rules and destination files. Vercel limits each source expression to 4,096 characters after escaping.

### Check Cloudflare redirect ownership

The [Wrangler PR check](../.github/workflows/redirect-check.yml) uses the
locked Wrangler from `apps/mcp`. It starts the CLI with `--local` inside a
loopback-only network namespace. The job has read-only repository access,
no deployment step and no Cloudflare credentials. Each mode must pass all
104 GET and HEAD checks. A second hop fails the destination check.
The [fixture verifier](../scripts/cloudflare-redirects.mjs) also checks
the custom 404 before and after the matrix, the slash response and a
POST to `/rss.xml`. Both mixed modes must return 201 for a fixed test
payload at `/api/redirect-probe` and `/api/redirect-probe/`.

| Mode | Rule owner | What the test exercises |
| --- | --- | --- |
| `static` | Workers Static Assets | The generated `_redirects` has 17 exact sources. No Worker module is emitted. |
| `worker` | Kiem Worker | The POST route selects Worker-first. No `_redirects` file is emitted. An alias POST must return 405 with `Allow: GET, HEAD`. |
| `control` | Workers Static Assets | A test-only asset-first control combines the static table with the same POST endpoint. The harness explicitly changes the generated Wrangler dispatch and HTML handling settings. Rebuilding this directory would discard those changes. |

The native checks record the alias POST status separately. The asset
router may apply a 301 before a Worker can reject the write with 405.
The automatic slash check expects 307 for native assets and 301 for
Worker-first dispatch. Keep application writes off every alias. The
in-process tests use a local asset stand-in for direct Worker calls.
Neither in-process tests nor Wrangler establish hosted CDN behavior.

For an isolated preview, use an independently authorized, unique name
for each mode. From this checkout, set `REVISION` to the full 40-character
commit SHA and `FIXTURE` to a new directory. No account data is required
to generate the fixture.

```sh
npm run build:framework
node scripts/cloudflare-redirects.mjs --fixture "$FIXTURE" --mode worker --revision "$REVISION"
```

This creates `src/`, `public/`, `kiem.config.json` and `dist/`. The
deployment input is `dist/wrangler.jsonc` with its adjacent `client/` and
the `worker.mjs` module when present. The private manifest stays outside
the public asset directory. No account, domain or remote binding is set.

Only run the following command against the disposable fixture when
authorized for its fixed POST checks. Obtain `APPROVED_ORIGIN` independently
from the authorization and `PREVIEW_ORIGIN` from the deployment. Supply
exact bare HTTPS origins without a trailing slash. The script compares
them before making requests, then checks the public mode and revision
marker before the first probe. This marker catches a stale preview and
does not authenticate its owner. No request follows a redirect.

```sh
node scripts/cloudflare-redirects.mjs --mode worker --revision "$REVISION" \
  --origin "$PREVIEW_ORIGIN" --expect-origin "$APPROVED_ORIGIN"
```

Repeat with `static` and `control` using their own directories and
authorized origins. Record each mode separately. For a read-only check
without POST, use the generic probe below.

### Compare packed adapters locally

From the repository root with dependencies installed, pack the candidate and install Miniflare separately. The [adapter probe](../scripts/adapter-probe.mjs) installs the local framework and four adapter archives with `--omit=dev`. npm may fetch their dependencies. All HTTP tests run on loopback.

```sh
npm run release:pack
TOOLS=$(mktemp -d)
npm install --prefix "$TOOLS" --no-audit --no-fund miniflare@5.20261217.1
node scripts/adapter-probe.mjs .kiem/artifacts "$TOOLS"
```

On 29 December 2026 the `0.0.1-alpha.9` candidates passed 45 requests each on Node 24.24.0, workerd 1.20261217.1 with Worker-first dispatch, and both Kiem previews. GET, HEAD and POST covered static files, request pages, actions, APIs, query redirects, malformed paths, a custom 404 and sanitized 500 responses. Node served a standalone copy of `dist`, respected `KIEM_ORIGIN` despite conflicting forwarding headers and drained an active request on SIGTERM.

The same project rejected conflicting adapters, unsupported actions and a reserved binding without replacing the last manifest. After removing the request code, successive builds selected Cloudflare, Netlify, Vercel, Node, Netlify and finally no adapter. The probe checks the expected artifacts at each step and verifies the plain build restores `client/guide/index.html`.

### Hosted results · 29 December 2026

| Test deployment | GET and HEAD migration checks | POST to `/rss.xml` |
| --- | --- | --- |
| Vercel CDN | 104/104 | 404 |
| Netlify CDN | 104/104 | 301 |

Separate checks covered the custom 404 response, a binary asset and encoded 302 aliases. Reserve redirect aliases for reads and keep form endpoints separate.

The first Netlify preview passed 8/104 checks with decoded TOML rules and directory indexes. The CDN matches the encoded spelling. Kiem writes `%20`, `%2B` and `%C3%A9` directly into `_redirects`. A raw `+` identifies a different URL from `%2B`. Keep the generated rules intact even when the local handler misses them.

Enable Netlify Pretty URLs. To avoid a second redirect, Kiem emits `docs.html` for a page destination of `/docs` and `docs/index.html` for `/docs/`. The build rejects rules that target both spellings of the same page. Review any existing edge functions and account rules before moving traffic.

### Check an owned preview

Choose `node`, `netlify`, `vercel` or `cloudflare`. The following command creates a new fixture directory and builds it locally. It refuses to modify an existing directory. The fixture’s `netlify.toml` sets only `[build]` with `publish = "dist/client"`. All redirects come from the generated `dist/client/_redirects`.

```sh
node scripts/redirect-probe.mjs --target netlify --fixture /tmp/kiem-netlify-fixture
```

Only after preparing an owned, read-only preview of this fixture, supply its bare origin and the revision actually deployed. Omit `--json` for the text report. The target and revision are operator labels. The probe never infers a deployment from a build.

```sh
node scripts/redirect-probe.mjs --target netlify --origin "$PREVIEW_ORIGIN" --revision "$REVISION" --json
```

The probe requests fixed paths on the supplied origin with at most four requests in flight, a ten-second timeout per request, no credentials and manual redirect handling. It never requests a Location value. Failure reports retain the request path and whether a query was present. Check the custom 404 body and status separately, then test POST only on an isolated endpoint designed for it.

### Hosts without a Kiem executor

These targets return an unsupported report without sending requests. Each needs its own native configuration and independent HTTP checks.

| Target | Handoff |
| --- | --- |
| `pages` | Verify Cloudflare Pages routing and slash behavior independently. |
| `pages-functions` | Check exclusions for every Function-owned path. |
| `firebase` | Configure Firebase Hosting redirects and check rewrite precedence. |
| `cloudfront` | Review viewer request rules, query handling and cache behavior. |
| `nginx` | Use exact locations and preserve the original query string. |
| `apache` | Inspect redirect rules in the active virtual host. |
| `files` | A file-only host needs an HTTP layer to return 301 or 302. |

See the [Netlify redirect options](https://docs.netlify.com/manage/routing/redirects/redirect-options/) and [Vercel Build Output API](https://vercel.com/docs/build-output-api/configuration).
