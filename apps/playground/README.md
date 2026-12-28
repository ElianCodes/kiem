# Kiem playground

This private workspace builds the Kiem app for `play.kiem.build`. The marketing site and docs live in `site/` and link to it. They can build independently. npm shares the lockfile and can hoist packages during a workspace install.

Run these commands from the repository root with Node.js 22.18+ and npm.

```sh
npm ci
npm run play:dev
```

Open the URL printed by the dev server (port 5174 by default). In **Water a seedling**, click **Drain** to take the balance below zero, **Add water** twice to reach one and **Reset** to return to zero. The preview updates as you click. The HTML tab shows the initial output, including `hidden` on the two inactive messages.

Edit a template, its JSON data and CSS. Select **Fix a binding** and use the suggested edit to see a compiler error clear. The AST tab shows the Kiem render plan.

Run `npm run play:test` to build and test the app. Open `apps/playground/dist/playground.html` for the self-contained version. The production assets live in `apps/playground/dist/client/` and the generated Cloudflare configuration lives in `apps/playground/dist/wrangler.jsonc`. Building leaves the live host and DNS untouched.

## How it works

The page is written in Kiem. A Web Worker runs the framework’s TypeScript compiler compiled to JavaScript, using the same `kiem/template` entry as local builds. The editor uses `kiem/highlight`. The preview loads the Kiem client for interactive examples in a sandboxed iframe. The JavaScript count in the status bar covers that preview runtime. The playground bundle itself also includes the compiler and editor.

Examples are limited to one template, JSON data and CSS (40,000 bytes combined). Use a local Kiem project for multiple components, loaders, databases and arbitrary scripts. The worker limits output and loop sizes.

**Copy link** encodes the files in the URL fragment. Anyone with the link can read them. Keep credentials and private data out of examples. When opened from disk, **Copy fragment** copies only the fragment. Append it to another playground URL to reopen the project.

## Deployment

The [production workflow](../../site/README.md#deploy-kiembuild-and-playkiembuild) publishes this workspace to `play.kiem.build` before updating `kiem.build` on a successful push to `main`. Run `npm run deploy:check` from the repository root to rehearse both deployments locally.
