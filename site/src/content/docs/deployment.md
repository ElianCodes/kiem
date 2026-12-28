# Build & deploy

Pick the output that fits your host. Serve only public files and keep server code and manifests private.

## [Static hosting](#static)

Run the checks below in a generated project. Upload only `dist/client` to a static host. Configure directory indexes and use `404.html` as the error document if you created a [custom 404 page](/docs/error-pages/#not-found).

```shell Terminal
kiem check --static
kiem build
kiem preview
```

> Preview runs a local server. No command here changes a deployment or DNS.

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

Set a production origin to generate `sitemap.xml` and `robots.txt` at build time. Kiem lists concrete static URLs and excludes request routes and the 404 and 500 error documents. Existing files in `public` take priority.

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
