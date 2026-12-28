# kiem.build

The marketing site and guide are one regular Kiem application. This workspace depends on the local framework via `file:..`. It runs the same CLI as a generated project. The static build targets Cloudflare Workers Static Assets.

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
npm run site:preview
```

Open `site/dist/preview.html` to try the combined tour without a server. Measure the separate production pages in `site/dist/client/`. The guide must ship 0 B of JavaScript. The homepage has a 5,000 B budget for its counter. Both pages must build as static HTML.

## What to edit

| What | Source |
| --- | --- |
| Marketing page and its build-time data | [index.kiem](src/pages/index.kiem) and [index.page.ts](src/pages/index.page.ts) |
| Public guide and metadata | [guide.kiem](src/pages/guide.kiem) and [guide.page.ts](src/pages/guide.page.ts) |
| Public navigation | [SiteHeader.kiem](src/components/SiteHeader.kiem) |
| Shared tutorial and examples | [Guide.kiem](../starter/src/components/Guide.kiem) and [guide.page.ts](../starter/src/pages/guide.page.ts) |
| Shared counter | [Counter.kiem](../starter/src/components/Counter.kiem) and [CounterDemo.kiem](../starter/src/components/CounterDemo.kiem) |
| Shared styles and artwork | [starter/public](../starter/public/) |
| Cloudflare target | [kiem.config.json](kiem.config.json) |

The root build runs [scripts/site.mjs](../scripts/site.mjs) to copy the shared source files listed there. The generated inputs under `site/` are ignored by Git and get replaced. Edit the originals in `starter/`. Extra pages, local configuration and unlisted public files from starter stay out of the website. After changing shared sources, run `npm run build` at the repository root to refresh the copies.

Kiem renders both pages, including all example code and the command reference. The offline preview combines the two compiled HTML documents after the build. Its generator is separate from the deployed site.

## Release boundary

The Cloudflare adapter generates `site/dist/wrangler.jsonc` with the custom domain `kiem.build` and an assets directory of `./client`. Review the hostname and target account before deployment. Only the client directory belongs on a static host. Building and previewing make no changes to DNS or Cloudflare.
