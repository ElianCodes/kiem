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
