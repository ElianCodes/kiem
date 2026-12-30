# @kiemlabs/cloudflare

Build a Kiem site for Cloudflare static assets and Workers. In a Kiem project, run

```sh
npm run kiem -- add cloudflare
npm run build
npm run preview
```

The build produces `dist/client/` and `dist/wrangler.jsonc`. Request pages,
actions and API routes also produce `dist/worker.mjs`. Write request loaders
with Web APIs. Keep Node-only imports in static loaders.

Use `cloudflareDomain` for a bare custom hostname and `cloudflareBindings`
for Worker resources. Review the generated name, routes and bindings before
deploying. Local preview simulates asset fallback. Verify platform features
independently in the Workers runtime.

This adapter targets Workers and Workers Static Assets. Cloudflare Pages
and Pages Functions are unsupported. With a redirect policy, a static
site uses native asset rules. APIs and actions already run Worker-first.
A site with only request pages needs `redirectsInWorker: true` to switch
to Worker-first routing, which can add billable invocations. See the
[dispatch checks](https://github.com/Kiemlabs/kiem/blob/main/docs/redirects.md#cloudflare-dispatch).
