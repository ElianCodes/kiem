# Getting started

Create a project with npm, edit the homepage and check the production HTML.

## [Create your project](#install)

Use Node.js 22.18 or newer and npm. Run this in the parent directory of your new site. In an interactive terminal, omit `my-site` to choose the directory name during setup.

```shell Terminal · parent directory
npm create kiem my-site
```

> Choose `minimal` for one static homepage or `demo` for a counter. Select any integrations you need from Tailwind, Markdown, Node and Cloudflare. You can also skip integrations. Decide whether to initialize Git and install dependencies.

| Your starting point | Where to go |
| --- | --- |
| New project | [Follow the guide](/guide/#start) to add a schedule, components and a shared layout. |
| Moving a site from Astro or plain HTML | [Build the two-page migration example](https://github.com/Kiemlabs/kiem/tree/main/examples/migration). Copy it into a generated minimal project or run it from a framework checkout. |
| Existing Kiem project | [Add a page, component or feature](/docs/cli/#extend) and check the existing URLs. |
| Broken build or unexpected output | [Find the failing binding](/docs/diagnostics/#scope) or [troubleshoot a missing route](/docs/troubleshooting/#paths). |

Start a migration with one public article and its homepage. Carry over the [old URLs and draft rules](/docs/routing/#drafts), [head slots](/docs/layouts/#fill), [images](/docs/styling/#images) and [canonical origin](/docs/deployment/#site). Compare the built HTML, sitemap and [direct JS](/docs/cli/#check) before moving more pages. See how the browser handles a [disclosure](/docs/state/#disclosure) or a [labelled form](/docs/forms/#form).

## [Start the dev server](#start)

If dependencies were not installed during setup, run `npm install` inside `my-site` before `npm run dev`. Open the URL Vite prints.

```shell Terminal · parent directory
cd my-site
npm run dev
```

> If npm cannot find the generator, check `npm view create-kiem@alpha version` or follow the source checkout instructions below.

## [Edit the homepage](#edit)

Replace the contents of the file below and save. You should see your new heading after a reload. Kiem supplies a document shell when you write a fragment.

```kiem src/pages/index.kiem
<main>
  <h1>Field notes</h1>
  <p>Small experiments in the garden.</p>
  <a href="https://kiem.build/guide/">Read the guide</a>
</main>
```

## [Where files go](#structure)

Create components in `src/components`, full document shells in `src/layouts` and routes in `src/pages`. Files in `public` are copied to the root of your site. A loader sits next to the page it feeds.

```text A small site
src/pages/index.kiem
src/pages/index.page.ts
src/components/Entry.kiem
src/layouts/Shell.kiem
public/style.css
kiem.config.json
```

> The config file is optional. Commands such as `kiem add markdown` create it when needed.

**Upgrading from alpha.5** · Rebuild and check your HTML snapshots. By default, the [generator tag](/docs/deployment/#generator) now publishes the installed version. Set `"generator": "name"` to hide the version or `"generator": false` to keep automatic metadata out of the output. Existing tags in pages and layouts stay intact.

## [Check the result](#verify)

Run these commands in a second terminal in `my-site`. The edited homepage should be static with 0 B JS. The preview serves the most recent build.

```shell Terminal · my-site
npm run kiem -- why /
npm run kiem -- check / --static --max-js 0
npm run build
npm run preview
```

> In this reference, `kiem` means `npm run kiem --` in a generated project. Use `npm run kiem -- doctor` to check the installed version and runtime.

## [Start from a source checkout](#checkout)

If the npm tag is unavailable or you want to contribute to Kiem, run these commands from the framework repository. This generator links the project to the local checkout. Keep the two directories together.

```shell Terminal · repository root
npm ci
npm run build
node packages/create-kiem/index.mjs my-site --yes --install
cd my-site
npm run dev
```

> At the repository root, `npm run build` compiles Kiem. In `my-site` it builds your site.
