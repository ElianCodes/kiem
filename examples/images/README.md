# Responsive images from local files

For automatic preparation use the [example runner](../README.md) from the repository root.
Run `node examples/run.mjs images dev` after installing the dependencies below.
The commands below show the manual alternative.

From the repository root on Node 24, after `npm ci && npm run build`:

```sh
npm ci --prefix examples/images
node examples/images/prepare.mjs
node --test examples/images/test.mjs examples/images/cards.test.mjs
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
Use one writer at a time.

## Article cards for the blog preset

The [optional preparation script](preset-cards.mjs) uses the blog preset's
published documents. It reads the same frontmatter, sidecars and resolved
slugs as the article templates. The default renderer makes a 1200×630 PNG
with Sharp. It adds no JavaScript to the article.

For a site created with `kiem add blog`, set the origin and image pattern in
`kiem.config.json`. This example accepts lowercase ASCII slugs with digits,
hyphens and underscores. Each article must own its own image URL.

```json
{
  "site": "https://garden.example",
  "blog": {
    "title": "Field notes",
    "socialImage": "/v1/generate/og/{slug}.png"
  }
}
```

Run these commands from a built Kiem checkout. The example uses internal
modules from this checkout. Only the image example needs Sharp.

```sh
npm ci --prefix examples/images
node --test examples/images/cards.test.mjs examples/images/preset-cards.test.mjs

project=/path/to/my-site
node examples/images/preset-cards.mjs "$project" &&
  node bin/kiem.mjs check --root "$project" --links --static --max-js 0 &&
  node bin/kiem.mjs build --root "$project"
```

Repeat the last three commands after editing the sources. The script runs
before Kiem indexes `public`. It writes one PNG per live article under
`public/v1/generate/og`. A title edit updates that slug's bytes. Drafting,
renaming or removing a post withdraws its old card on the next run. Remove
or retarget an alias when its last published member disappears.

Keep `.kiem/cards.json` with the generated files, or start with a clean
checkout containing neither. The writer refuses to replace an unowned PNG
and stops if a withdrawn card has been edited by hand. Preserve the edit
outside the output directory before retrying. To retire the generated set,
remove `socialImage` and run preparation once while the preset is still
enabled. Deploy only the successful build, including removal of stale files
on the host. Social networks can retain cached copies of stable URLs.

To keep existing branding, call `prepareBlogCards(project, { render, revision })`
from a local script. The renderer receives `{ id, title, label, date, tags }`
and returns PNG bytes. The ID is the resolved slug, and tags preserve the
author's spelling. Include the renderer, fonts, assets and library versions
in the revision. The [withdrawal test](preset-cards.test.mjs) uses generic
articles and verifies the image responses, archive, redirects, RSS and
sitemap as two entries become one and then zero.

## Alpha.10 decision

Keep the renderer optional and project-owned. The [example runner](../run.mjs)
can prepare variants for checks and refresh them during development. Defer a
core image pipeline until more sites need the same encoder and cache policy.
Keep the guard on arbitrary `data-bind-srcset` strings. The helper validates
positive integer dimensions and distinct widths, emits only local hashed URLs
and constructs the descriptors itself. A handwritten alternative can use
literal paths for files you already own.

```html
<picture>
  <source type="image/webp" srcset="/garden-400.webp 400w, /garden-800.webp 800w"
          sizes="(max-width: 800px) 100vw, 800px">
  <img src="/garden.jpg" width="800" height="450" alt="Basil in the garden">
</picture>
```

`kiem check --links` checks the fallback and every local candidate. The tests
remove one candidate from a nested article, check both affected pages and
repair the missing file. They also decode every served WebP and compare its
actual dimensions with the generated descriptors.

## Local measurements on 30 December 2026

One Linux run with Node 24.24 and Sharp 0.35.5 used the two generated landscape
illustrations. The empty cache took 373 ms for preparation and 136 ms for the
site build. The warm run took 8 ms for preparation with zero encodes, then
149 ms for the site build. Five distinct WebPs totaled 19,898 bytes and the
page shipped 0 B of direct JavaScript. These timings describe one machine.

Cold Chromium 158 contexts loaded the built site over loopback. Each row
records the rendered CSS size, `currentSrc` width and encoded response bytes.
Viewport height was 650 px.

| Viewport and DPR | Hero | Detail |
| --- | --- | --- |
| 360 px × 1 | 360×203, 400w, 1,826 B | 360×203, 400w, 1,748 B |
| 360 px × 2 | 360×203, 800w, 3,844 B | 360×203, 800w, 3,686 B |
| 960 px × 1 | 800×450, 800w, 3,844 B | 400×225, 400w, 1,748 B |
| 960 px × 2 | 800×450, 1600w, 8,794 B | 400×225, 800w, 3,686 B |

With the earlier 250vh gap, Chromium fetched both images on page load. With
the current 550vh gap, it fetched just the hero before scrolling. Every run
made exactly two image requests in total and recorded zero layout shift.
The gap simulates a long article. Browsers choose their own loading distance.

Re-encoding the 8,794-byte hero at the same width produced an 8,644-byte WebP
at quality 80 and a 4,587-byte AVIF at quality 50. RGB PSNR against the
decoded source was 56.95 and 48.92 dB respectively. The quality settings
differ, so this fixture leaves format selection to the project.
