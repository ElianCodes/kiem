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

The [offline browser check](../scripts/compatibility/lab/tour.mjs) opens this exact file in a fresh Chromium session with the network disabled. It visits each page and several nested anchors with JavaScript off and on. Each visit must show one matching content panel, navigation, skip link and footer. After `npm run site:build`, run these commands from the repository root. Set `CHROMIUM` to an installed browser executable to skip the browser download.

```sh
lab=scripts/compatibility/lab
npm ci --prefix "$lab/tools" --ignore-scripts
if [ -z "$CHROMIUM" ]; then "$lab/tools/node_modules/.bin/playwright" install --only-shell chromium; fi
node "$lab/tour.mjs"
```

## What to edit

| What | Source |
| --- | --- |
| Marketing page and its build-time data | [index.kiem](src/pages/index.kiem) and [index.page.ts](src/pages/index.page.ts) |
| Motion page, costs and editable examples | [motion.kiem](src/pages/motion.kiem), [catalog](../scripts/docs/motion.mjs), [example sources](../scripts/docs/motion-examples.mjs) and [motion.css](public/motion.css) |
| Public guide | [Tutorial](../starter/src/content/guide.md), [next steps](src/content/next.md) and [page shell](src/pages/guide.kiem) |
| Reference articles | [Markdown files](src/content/docs/) |
| Sidebar, search and reading order | [reference.ts](src/shared/reference.ts) |
| Reference layout, static paths and index | [DocsShell.kiem](src/layouts/DocsShell.kiem), [docs](src/pages/docs/) |
| Examples and live sources | [examples.kiem](src/pages/examples.kiem), [examples.page.ts](src/pages/examples.page.ts) |
| Documentation styles and local search | [docs.css](public/docs.css), [docs-search.js](public/docs-search.js) |
| Public navigation | [SiteHeader.kiem](src/components/SiteHeader.kiem) |
| Shared tutorial layout and loader | [Guide.kiem](../starter/src/components/Guide.kiem) and [guide.page.ts](../starter/src/pages/guide.page.ts) |
| Shared counter | [Counter.kiem](../starter/src/components/Counter.kiem) and [CounterDemo.kiem](../starter/src/components/CounterDemo.kiem) |
| Shared styles and artwork | [starter/public](../starter/public/) |
| Cloudflare target | [kiem.config.json](kiem.config.json) |

The root build runs [scripts/site.mjs](../scripts/site.mjs) to copy the shared source files listed there. The generated inputs under `site/` are ignored by Git and get replaced. Edit the originals in `starter/`. Extra pages, local configuration and unlisted public files from starter stay out of the website. After changing shared sources, run `npm run build` at the repository root to refresh the copies.

## Edit Motion examples

Run `npm run build` after editing a preset or example. The catalog compiles each template with its own data, measures the resulting stylesheet and encodes the project with the playground share codec. Each example must use exactly its advertised preset. The page itself uses only `fade-up`. The cost of the other presets comes from the example builds, not the page stylesheet.

Run `npm run site:check`, `node --test test/site.test.mjs` and `npm run play:test` to check the static page, guide anchors, links and browser compiler together. Keep the playground examples self-contained. Remote images and project loaders are unavailable inside the sandbox.

## Edit Markdown

Write reference articles in [src/content/docs/](src/content/docs/). To add one, create a file such as `gardening.md` and place its slug `gardening` in the desired group of `navigation` in [reference.ts](src/shared/reference.ts). Each file must appear once. The slug supplies the URL. The title, first paragraph and linked second-level headings supply the index, metadata, sidebar, previous/next links and table of contents.

````md
# Gardening

Grow herbs with a static Kiem site.

## [Plant basil](#basil)

Keep this anchor stable when you rename a heading.

```kiem src/pages/herbs.kiem
<h1>{{ title }}</h1>
```

> Fenced examples are highlighted during the build.
````

The [tutorial](../starter/src/content/guide.md) uses the same structure. Its `#why` section begins the second group in the contents. Edit the original in `starter/` and run `npm run build` to refresh the site copy. Edit [next.md](src/content/next.md) for links that appear only on the public guide. The minimal and demo projects generated by `npm create kiem` stay independent.

### Open a guide example in the Playground

The [guide build](../scripts/docs/guide-playground.mjs) adds ordinary links to
two self-contained examples. The counter in `#state` shares the starter
component and its CSS. The intentionally broken loop in `#fixes` shares the
[diagnostics template and one-post fixture](src/content/docs/diagnostics.md).
The Playground reports `UNKNOWN_PROPERTY` until the reader changes
`posts.title` to `post.title`.

The [share codec](../apps/playground/browser/share.js) uses compressed
`#code=2.` fragments when shorter and keeps `#code=1.` links readable.
It limits the combined template, JSON and CSS to 40,000 UTF-8 bytes.
New links pin the compiler and preview runtime from the
[retained builds](../apps/playground/README.md#replay-a-shared-build).
Include only public example data and keep loaders, partial edits
and multi-file projects in the local instructions.

After changing a fixture, run `npm run build` and
`node --test test/guide-playground.test.mjs test/site.test.mjs`. These checks
decode the links in the built guide, compare the editor inputs, verify the
expected failure and fix, and enforce the guide's zero-JavaScript budget.

Use a language followed by a caption for a file example. An empty fence such as ```~~~kiem @src/components/Counter.kiem``` selects a string supplied explicitly by the guide loader. The form examples use the same convention with files listed in [scripts/site.mjs](../scripts/site.mjs). No filename from Markdown triggers a filesystem read. Missing examples fail the build.

Kiem’s opt-in adapter renders the guide and articles in static loaders. The [public Markdown examples](src/content/docs/styling.md) show how to use it in another site. Only include trusted author content. Markdown supports raw HTML for native controls such as details and radio buttons. Keep a blank line between HTML tags and nested Markdown. Template expressions and fenced snippets stay literal. No MDX code runs.

Run `npm run site:check` to validate all local links, fragments and direct asset references. It also reports SEO warnings for the rendered pages. To enforce them locally, run `npm run kiem -- check --root site --seo --deny-warnings`. `npm test` exercises the compiled guide examples in a new project, the docs search and the interactive pass. Kiem writes the sitemap, robots.txt and a custom 404.html from the site configuration and pages.

The offline preview reads the build manifest, merges the navigable pages, rewrites links to local anchors and embeds CSS, SVGs and the browser scripts once. The error document stays in the production build. The preview generator is separate from the deployed site.

## Deploy kiem.build and play.kiem.build

The [Kiem workflow](../.github/workflows/ci.yml) deploys both sites after all four runtime checks pass on a push to `Kiemlabs/kiem`’s `main` branch. Pull requests, forks and the separate package release checks cannot deploy either site.

The Node 24 job packages the tested static builds together. The deployment job verifies both Worker configurations and runs a Wrangler dry run for each before publishing anything. Deployments run one at a time. If `main` has moved on, the older run skips both uploads. The playground (`kiem-playground`) goes live before the marketing site, guide and docs (`kiem-build`). If the second upload fails, the new playground can already be live.

Set up the GitHub environment `cloudflare` once. Restrict its deployment branches to `main` and add environment secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` for the Cloudflare account that owns both Workers. The token must be able to deploy both. Only the upload step receives these credentials.

If an upload fails, fix the configuration and rerun the failed job on the current `main` push. The combined artifact expires after seven days. Rerun all jobs to rebuild an expired artifact. To undo a published change, revert it through a PR so the next successful build deploys both corrected sites.

## Manual deployment

The Cloudflare adapter generates `site/dist/wrangler.jsonc` with the custom domain `kiem.build` and an assets directory of `./client`. Review the hostname and target account before deployment. Only the client directory belongs on a static host. Building and previewing make no changes to DNS or Cloudflare.

From the repository root, `npm run deploy:check` builds and checks both sites, tests the playground and runs a Wrangler dry run for each target. Both configurations must point to the expected static assets and custom domains.

For a public deployment, use `wrangler whoami` to verify the account, then run `npm run deploy:sites`. It repeats the checks and publishes the playground before the main website. Each Worker has a separate deployment. If the second deployment fails, the first can already be live.
