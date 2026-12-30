# Prepare generated files in the checkout

For a small site without generated files, start with the
[two-page migration example](migration/README.md).

After `npm ci && npm run build` at the repository root, use the example runner
when working on the [blog](blog/README.md) or [images](images/README.md).

```sh
node examples/run.mjs blog routes
node examples/run.mjs blog check --links --static --max-js 0
node examples/run.mjs blog build
node examples/run.mjs blog dev
```

For images, install `npm ci --prefix examples/images` and replace `blog` with
`images`. Stop dev before starting another writer. Run the lifecycle tests with
`node --test test/preparation.test.mjs examples/images/test.mjs`.

## Execution boundary

This Node script runs trusted project code before dev, routes, check and build.
Even inspecting routes through this wrapper writes generated files. The ordinary
CLI never loads this wrapper. Lint, editor analysis and doctor gain no hooks.
Use the normal preview command to serve the most recent build.

Direct `routes`, `inspect`, `why` and `check` can still execute project code.
Like `dev` and `build`, these commands can load modules, generate paths and run
static loaders. A plain check leaves the previous build in place. A tool such
as [#32](https://github.com/Kiemlabs/kiem/issues/32) must distinguish reading
files from accepting that execution boundary.

During dev, changes to Markdown, metadata, posts.ts, collection.ts or the blog
site or cards config trigger the feed script. Changes to sources.json or a local raster
trigger the image script. Only the source directories are watched. Writes
coalesce for 80 ms and preparation jobs run in order. Refresh after completion.
Keep these directories in place. Restart after editing the scripts themselves.

The first run must succeed. Later failures print the input and error in the
terminal. Correct the source to retry. An invalid edit can leave the last
successful generated file visible until recovery. The wrapper aborts a check
or build on preparation failure. Rebuild to inspect the production sitemap.
Dev does not rewrite it. Kiem builds the sitemap from concrete static routes.

## Check one edit across outputs

The [combined test](images/preparation.test.mjs) copies the blog into a
temporary project and enables local PNG cards there. Run it from the checkout.

```sh
npm ci --prefix examples/images
node --test examples/images/preparation.test.mjs
```

An invalid title reports the source and leaves the previous card intact.
Correcting it updates the page title, feed and image behind the same URL.
An unchanged post reuses its PNG. Renaming and deleting the post remove its
old files. Changing the site origin updates the feed and absolute image URL.
After dev stops, the test checks links and compares two complete builds byte
for byte, including the updated sitemap and an unrelated public file.

One local Node 24 run took 1.86 s to start dev and 599 ms from the correction
to the new feed, including the watcher delay and polling. A warm preparation
took 116 ms, link analysis 254 ms and the first build 400 ms. Rerun on your
own checkout to measure the cost with your images and filesystem.

## Decision

Keep preparation explicit while these examples evolve. A manual script can
leave stale output. The wrapper handles the known inputs, including additions
and deletions. A general hook would need a public dependency model, output
ownership, a failure policy and a declaration of which read-only commands
execute code. This experiment uses an internal dev server from the checkout.
It does not expose a package API or add Sharp to other projects.

Use the same published records for routes and feeds
([#46](https://github.com/Kiemlabs/kiem/issues/46)). Select fields from those
records for JSON-LD in a layout with `data-json`
([#47](https://github.com/Kiemlabs/kiem/issues/47)). Keep file writes in an
explicit step that owns its image manifest
([#49](https://github.com/Kiemlabs/kiem/issues/49)). Keep generated directories
out of the watched inputs so an output can never trigger its own preparation.
