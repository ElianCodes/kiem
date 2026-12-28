# Responsive images from local files

For automatic preparation use the [example runner](../README.md) from the repository root.
Run `node examples/run.mjs images dev` after installing the dependencies below.
The commands below show the manual alternative.

From the repository root on Node 24, after `npm ci && npm run build`:

```sh
npm ci --prefix examples/images
node examples/images/prepare.mjs
node --test examples/images/test.mjs
npm run kiem -- check --root examples/images --links --static --max-js 0
npm run kiem -- build --root examples/images
npm run kiem -- preview --root examples/images
```

Open the page at two viewport sizes with caching disabled. Inspect each image's
`currentSrc` and the network panel. Scroll to the second image. The large gap
simulates a longer article. Lazy loading distance is a browser decision.

## Replace an illustration

The two null filenames in sources.json use generated landscape illustrations.
Put a JPEG, PNG or WebP under src and set the corresponding file to its basename
(for instance, hero.jpg). Update its alt text for the actual content. An empty
string is intentional for decoration. The linked starter logo needs its name.
A missing file or omitted alt stops generation. Only use trusted local inputs.

Leave existing public URLs where they are. If a Markdown image is already a
public URL, copy its file to the same path under public. A source-only asset
under src is not copied automatically. Use a generated component for responsive
HTML or copy that file explicitly and reference its public URL from Markdown.

## What runs

Sharp is installed only in this example. The script orients the input, caps
widths at the source, removes duplicate widths and emits content-addressed WebP.
It can reuse a smaller full-width WebP without embedded profile or EXIF data.
The cache key includes input bytes, width, encoder policy and library versions.
Repeated content shares a URL. Editing an unrelated file keeps URLs stable.
Encoder upgrades may change the output bytes. Inspect outputs before publishing.

The generated component contains literal attributes. There is no client runtime,
remote image fetch or new binding syntax. High priority assumes the first image
is the critical image for this layout. Measure before copying that choice.
The later image uses lazy loading. The CSS widths and sizes must agree.

Rerun preparation before dev, check and build, and after changing inputs.
Generated files live under public/_views and src/components/Views.kiem.
The cache in .kiem/views.json records previous outputs. Only unmodified files
listed in that cache can be removed. Losing the cache can leave orphaned files.
Use one writer at a time. This is a project experiment, not a Kiem install step.
