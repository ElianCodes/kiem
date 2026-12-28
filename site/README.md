# kiem.build

The marketing site, guide, documentation and examples are a single Kiem application. This workspace depends on the local framework via `file:..`. It runs the same CLI as a generated project. The static build targets Cloudflare Workers Static Assets.

The [playground](../apps/playground/README.md) is a separate Kiem workspace built for `play.kiem.build`. This site only links to it. The site build does not require the playground bundle.

## Run it

From the repository root, use Node 22.18+ and npm.

```sh
npm ci
npm run site:dev
```

Open the URL Vite prints. For production checks and an offline preview use a second terminal at the repository root.

```sh
npm run site:check
npm run site:build
npm run kiem -- why / --root site
npm run kiem -- why /guide --server --css --root site
npm run kiem -- why /docs/cli --links --root site
npm run site:preview
```

Open `site/dist/preview.html` to try the combined tour without a server. Measure the separate production pages in `site/dist/client/`. All routes must build as static HTML. The guide and individual reference articles ship 0 B of JavaScript. The homepage has a 5,000 B budget for its counter. The docs index uses a small local search script. Press / to focus search, Escape to clear and Enter to open the first result.

## What to edit

| What | Source |
| --- | --- |
| Marketing page and its build-time data | [index.kiem](src/pages/index.kiem) and [index.page.ts](src/pages/index.page.ts) |
| Public guide and metadata | [guide.kiem](src/pages/guide.kiem) and [guide.page.ts](src/pages/guide.page.ts) |
| Reference content, sidebar and search keywords | [reference.ts](src/shared/reference.ts) |
| Reference layout, static paths and index | [DocsShell.kiem](src/layouts/DocsShell.kiem), [docs](src/pages/docs/) |
| Examples and live sources | [examples.kiem](src/pages/examples.kiem), [examples.page.ts](src/pages/examples.page.ts) |
| Documentation styles and local search | [docs.css](public/docs.css), [docs-search.js](public/docs-search.js) |
| Public navigation | [SiteHeader.kiem](src/components/SiteHeader.kiem) |
| Shared tutorial and examples | [Guide.kiem](../starter/src/components/Guide.kiem) and [guide.page.ts](../starter/src/pages/guide.page.ts) |
| Shared counter | [Counter.kiem](../starter/src/components/Counter.kiem) and [CounterDemo.kiem](../starter/src/components/CounterDemo.kiem) |
| Shared styles and artwork | [starter/public](../starter/public/) |
| Cloudflare target | [kiem.config.json](kiem.config.json) |

The root build runs [scripts/site.mjs](../scripts/site.mjs) to copy the shared source files listed there. The generated inputs under `site/` are ignored by Git and get replaced. Edit the originals in `starter/`. Extra pages, local configuration and unlisted public files from starter stay out of the website. After changing shared sources, run `npm run build` at the repository root to refresh the copies.

To add a documentation page, add a topic to the shared reference. Kiem calls paths() in the docs loader to generate its URL, and the index, sidebar and previous/next links follow the same list. The examples loader imports the displayed component sources with Vite’s ?raw suffix.

Run `npm run site:check` to validate all local links, fragments and direct asset references. `npm test` exercises the compiled guide examples in a new project, the docs search and the interactive pass. Kiem writes the sitemap, robots.txt and a custom 404.html from the site configuration and pages.

The offline preview reads the build manifest, merges the navigable pages, rewrites links to local anchors and embeds CSS, SVGs and the browser scripts once. The error document stays in the production build. The preview generator is separate from the deployed site.

## Deploy kiem.build

The [Kiem workflow](../.github/workflows/ci.yml) deploys the marketing site, guide and docs after all four runtime checks pass on a push to `Kiemlabs/kiem`’s `main` branch. The deployment uses the Node 24 build from that run, checks the static Worker configuration and runs a Wrangler dry run before uploading. Deployments run one at a time. If `main` has moved on, the older run skips the upload. Pull requests, forks and the separate package release checks cannot deploy the site. The playground has its own deployment.

Set up the GitHub environment `cloudflare` once. Restrict its deployment branches to `main` and add environment secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` for the Cloudflare account that owns `kiem.build`. Only the upload step receives these credentials.

If an upload fails, fix the configuration and rerun the failed job on the current `main` push. The site artifact expires after seven days. Rerun all jobs to rebuild an expired artifact. To undo a published change, revert it through a PR so the next successful build deploys the corrected site.

## Manual deployment

The Cloudflare adapter generates `site/dist/wrangler.jsonc` with the custom domain `kiem.build` and an assets directory of `./client`. Review the hostname and target account before deployment. Only the client directory belongs on a static host. Building and previewing make no changes to DNS or Cloudflare.

From the repository root, `npm run deploy:check` builds and checks both sites, tests the playground and runs a Wrangler dry run for each target. Both configurations must point to the expected static assets and custom domains.

For a public deployment, use `wrangler whoami` to verify the account, then run `npm run deploy:sites`. It repeats the checks and publishes the playground before the main website. Each Worker has a separate deployment. If the second deployment fails, the first can already be live.
