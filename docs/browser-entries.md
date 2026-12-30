# Explicit browser entries

**Decision for [#73](https://github.com/Kiemlabs/kiem/issues/73) · 30 December 2026** — Defer a built-in TypeScript entry point. Keep linking browser modules from `public/` with standard HTML. This works without a compilation step. Hashed assets help when a hosting platform can keep old files available, but a second build needs a clear owner for updates, cleanup and publishing.

## Reproduce the comparison

Run these commands from a checkout with the locked development dependencies installed.

```sh
npm run build:framework
node --test scripts/experiments/browser-entries.test.mjs
```

The [experiment](../scripts/experiments/browser-entries.test.mjs) creates two temporary sites. The first uses public JavaScript copied byte for byte. The second explicitly passes two TypeScript files to one Vite build, disables minification and module preloading, then inserts the emitted names into ordinary HTML. No dependency or script is added to a generated project. This is a separate preparation step. Kiem does not discover or compile these entries.

The layout references a preference toggle. The contact page asks for that module again and adds a submit handler. Both import a shared module. The third page is plain HTML. The prototype removes the repeated tag before writing the page. In the public version both tags remain. Each document gets a separate Node ES module map and simulated DOM. The test checks a single execution of each imported module, the preference toggle and the updated confirmation after submit. It does not measure a browser download or send a real form.

## Measurements

One run on [bf94791](https://github.com/Kiemlabs/kiem/commit/bf94791f4f7845366c726839ff4b964ab53299c9) with Node 24 and the existing Vite 8.4.0 dependency gave these uncompressed byte counts on both revisions.

| Route | Public direct | Public imports | Prepared direct | Prepared imports |
| --- | ---: | ---: | ---: | ---: |
| `/` | 165 | 120 | 246 | 196 |
| `/contact` | 372 | 120 | 529 | 196 |
| `/plain` | 0 | 0 | 0 | 0 |

The [direct budget](https://github.com/Kiemlabs/kiem/issues/62) counts each local entry URL once. Add the common chunk once per uncached document to estimate module source bytes in this specific graph. A warm cache or response compression changes transferred bytes. Both sites pass `kiem check /plain --static --max-js 0`.

| Path | Prepare first / edit (ms) | Kiem build first / edit (ms) |
| --- | ---: | ---: |
| Public files | 2 / 2 | 412 / 409 |
| TypeScript entries | 313 / 37 | 123 / 15 |

Preparation includes generating the fixture. The build column measures the in-process site build. The public case ran first, so process warmup and machine load confound these timings. This is a cost illustration, with no speed claim.

## Editing and caching

Changing the contact confirmation changed only the form filename in the compiled site. The preference and common chunk hashes stayed the same. A fresh request to the same running dev server returned the revised HTML and module after preparation. There is no watcher for the TypeScript input in this experiment. Open tabs and hot replacement were not tested.

The test owns its disposable asset directory and removes superseded files there. A real integration should track its own manifest, preserve unrelated public files, upload new hashes before switching HTML and retain prior hashes while old pages can still reference them. Use long immutable caching only for content-addressed URLs. Revalidate HTML and unchanged public names. Cache headers, rollbacks and concurrent deploys need a hosting test before adoption.
