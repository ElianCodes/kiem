# Prepare generated files in the checkout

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

During dev, changes to Markdown, metadata, posts.ts, collection.ts or the blog
site config trigger the feed script. Changes to sources.json or a local raster
trigger the image script. Only the source directories are watched. Writes
coalesce for 80 ms and preparation jobs run in order. Refresh after completion.
Keep these directories in place. Restart after editing the scripts themselves.

The first run must succeed. Later failures print the input and error in the
terminal. Correct the source to retry. An invalid edit can leave the last
successful generated file visible until recovery. The wrapper aborts a check
or build on preparation failure. Rebuild to inspect the production sitemap.
Dev does not rewrite it. Kiem builds the sitemap from concrete static routes.

## Decision

Keep preparation explicit while these examples evolve. A manual script can
leave stale output. The wrapper handles the known inputs, including additions
and deletions. A general hook would need a public dependency model, output
ownership, a failure policy and a declaration of which read-only commands
execute code. This experiment uses an internal dev server from the checkout.
It does not expose a package API or add Sharp to other projects.
