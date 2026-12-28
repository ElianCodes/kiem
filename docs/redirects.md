# Test page moves alongside forms and request routes

Experimental branch for [#106](https://github.com/Kiemlabs/kiem/issues/106), [#107](https://github.com/Kiemlabs/kiem/issues/107) and [#108](https://github.com/Kiemlabs/kiem/issues/108). Use the CLI from this checkout. The released alpha.6 CLI does not implement these settings.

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

### Cloudflare dispatch

For mixed sites, replace the Node flag with `"cloudflare": true`. The Worker checks redirects before application handlers and falls back to the asset binding. The same rules are never emitted into a second asset redirect file. Projects with an API or action already use Worker-first dispatch. For request pages alone, adding redirects or a slash policy requires `"redirectsInWorker": true`. This opts into running the Worker even for static assets and can add billable invocations. Without that opt-in the build stops. Keep existing host rules if this cost is unsuitable.

## Current limits

- Select one adapter for redirect-enabled projects. Node requires the generated server even when every page is static. Uploading just its client files loses redirects.
- Use literal same-origin paths with an explicit 301 or 302. A page move covers both source slash spellings. A file move such as `/rss.xml` to a public `/blog.xml` matches only the exact path.
- On Workers assets choose `always` or `never`. On Node omitting the policy preserves the written destination and existing sitemap behavior. With `ignore`, both page spellings work and generated page URLs use a final slash.
- The policy affects generated sitemaps. Review any hand-written sitemap, canonical links and existing inbound links yourself. Ordinary link checks still expect final URLs.
- The build refuses to combine native `public/_redirects` and these options. Leave projects with external short links or host-specific patterns on their existing native rules. Keep backups outside the public directory.
- GET and HEAD are the portable contract. On static-only Cloudflare deployments the CDN owns other methods. Do not rely on static rules to handle form submissions.
