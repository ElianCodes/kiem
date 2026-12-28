# Inside Kiem 0.0.1-alpha

What happens to `<Counter />` between saving a file and clicking **Add one**? Follow [the starter homepage](../starter/src/pages/index.kiem) through the build. For a useful comparison, [the guide](../starter/src/pages/guide.kiem) has a TypeScript loader and sends zero JS.

## The toolchain

| Tool | Responsibility in this checkout | Where to look |
| --- | --- | --- |
| TypeScript 5.9 | Type-check and emit the framework itself into `lib/` | [tsconfig.json](../tsconfig.json) |
| Kiem and parse5 7 | Tokenize HTML, compile components and bindings, validate composed markup | [template.ts](../src/template.ts) |
| Vite 8.4 | Development middleware, loading page modules, production build API | [dev.ts](../src/dev.ts) and [build.ts](../src/build.ts) |
| Oxc via Vite | Transform TypeScript loaders to JavaScript and minify the browser module | [bundleClient](../src/build.ts) explicitly selects `minify: 'oxc'` |
| Rolldown 1.3 | Resolve and bundle the graphs Vite receives, including virtual server entries | [Node build](../src/build.ts) and [Worker build](../src/cloudflare.ts) |
| Tailwind 4.3 + Oxide | Discover utility classes in source and produce CSS when enabled | [tailwind.ts](../src/tailwind.ts) |
| Marked 18 | Convert trusted Markdown into a page when enabled | [project.ts](../src/project.ts) |

Run `npm run kiem -- doctor --json` for the installed Vite and Rolldown versions and enabled features. Vite supplies Oxc transitively. Kiem has no separate Oxc package or Rust template compiler. Its template traversal, loader orchestration and HTML validation run in JavaScript. Oxc and Tailwind's Oxide are separate tools.

## 1. Discover the route

`kiem build` starts in [cli.ts](../src/cli.ts). [prepare()](../src/build.ts) opens a Vite server in middleware mode with file watching and WebSockets disabled. There is no listening socket during the build.

[discover()](../src/project.ts) walks `src/components` and `src/pages` in a stable order. It reads the file name `index.kiem` as `/`, parses templates and looks up a matching `index.page.ts`, `.js` or `.mjs`. The starter home has none. The guide has [guide.page.ts](../starter/src/pages/guide.page.ts). Vite loads that TypeScript module and its imports on the build side.

A depth-first traversal resolves component names. For the homepage, it finds CounterDemo, its nested Counter and SiteFooter. Only Counter declares client bindings. Missing components and dependency cycles fail at this stage. Static parameterized pages expand `paths()` into concrete URLs. Duplicate patterns and colliding outputs fail the build.

## 2. Turn markup into a render plan

[compile()](../src/template.ts) reads parse5 tokens with source locations. Reading the original tag spelling preserves the capital C in `<Counter />` before the HTML parser would normalize it. A stack tracks open elements. Kiem keeps contiguous static subtrees as original text and stores operations only where needed.

For example, the page passes its loader data to [Guide.kiem](../starter/src/components/Guide.kiem), which contains this loop.

```html
<div data-each="entry of props.commands">
  <dt><code data-text="entry.command"></code></dt>
  <dd data-text="entry.description"></dd>
</div>
```

The render plan records a list lookup for `props.commands`, a local alias `entry` and two text lookups. The compiler accepts dotted property paths. A call such as `format(entry)` belongs in the loader. This small grammar keeps source edits predictable and leaves general-purpose code in ordinary TypeScript.

[renderPage()](../src/route.ts) calls the loader and passes the result to the renderer. The guide turns into a plain description list. At a component boundary, attributes become `props` and the slot retains the caller's scope. Interpolated text and attribute values are escaped. Static markup, authored scripts, Markdown and loader code are trusted project inputs.

The assembled document passes through [validate()](../src/template.ts). This catches parser errors, duplicate IDs, selected invalid nested controls and inconsistent state bindings. A full standards validator and accessibility audit remain separate tasks.

## 3. Decide what the browser receives

The rendering mode answers **when does HTML appear?** Client state answers **what changes after it arrives?**

| Route | HTML generation | Browser work |
| --- | --- | --- |
| Starter `/guide` | Run `load()` at build time | 0 B JS |
| Starter `/` | Expand `<Counter />` at build time | One shared client module, 2,766 B in the checked build |
| Node `/hello` | Read the name from each incoming request | 0 B JS |
| Cloudflare `/plant` | Run the Worker handler for the request | Tailwind CSS and 0 B JS |

If a reachable template declares client bindings, Vite builds [client.ts](../src/client.ts) once into a minified ES module with a content hash. The renderer inserts a module script into pages with a state scope. A static site whose final pages have no active scopes drops the unused bundle. A request route must keep the module available if a branch could need it.

In the browser the module visits `[data-state]` elements, parses the initial JSON, binds controls to their closest scope and updates that scope's text, visibility and form values. A click on `count++` runs a pre-parsed numeric increment. Sibling counters keep separate values. No virtual DOM or component tree is sent over the wire. All interactive pages currently share the same small runtime, including any binding types that particular page does not use.

## 4. Choose the output

- **Static** writes `dist/client/<path>/index.html` and copies public assets. A route manifest records sources and byte counts in `dist/kiem-manifest.json`.
- **Node** bundles the request loaders and their render plans into `dist/server/entry.mjs`. The generated `dist/server.mjs` starts [the Node HTTP adapter](../src/http.ts). The adapter wraps requests as Web Requests and sends Web Responses. Static files come from `dist/client`.
- **Cloudflare** creates `dist/wrangler.jsonc` for Workers Static Assets. A fully static build needs no Worker script. Request routes add one Web Worker module in `dist/worker.mjs`. The Worker uses the same [request handler](../src/route.ts) and falls back to `env.ASSETS.fetch`. Use Web APIs in shared loaders. Node built-in imports are rejected for this target. The alpha does not pass application-specific D1, KV or R2 bindings into loaders.

Both adapters can be enabled for one project. Local preview prefers Node when both are present. Cloudflare-only preview calls the module in Node with a local asset handler. Use Wrangler to check platform-specific behavior. Kiem writes outputs in a staging directory and swaps them in after a successful build. Keep the whole directory for server deployments and expose only the client subtree as static files.

## 5. Tailwind without changing the starter

`kiem add tailwind` sets a boolean in `kiem.config.json`. [The integration](../src/tailwind.ts) loads on demand, imports the Tailwind base stylesheet automatically and appends the optional `src/styles/tailwind.css`. Oxide scans `.kiem`, `.html`, `.md`, `.ts`, `.js` and `.mjs` files under `src`. Spell utility names in full. An expression assembled from pieces such as `bg-` and a color name cannot be inferred reliably.

A single minified `/_kiem/tailwind.css` is linked from static and dynamic pages. The Vite middleware regenerates CSS on request during development. The alpha includes the build dependencies in the framework install even if the feature is off. The disabled path skips loading the compiler, scanning and shipping CSS.

## 6. Inspect it yourself

From the repository root, run these after `npm ci`.

```sh
npm run demo
npm run --silent kiem -- doctor
npm run --silent kiem -- inspect / --json
npm run --silent kiem -- why /
npm run --silent kiem -- why / --js --css --root site
npm run --silent kiem -- why /guide --server
npm run --silent kiem -- why /hello --server --root examples/node
npm run --silent kiem -- check /guide --max-js 0 --static
npm run --silent kiem -- check / --max-js 0
```

The last command deliberately exits with status 1. Remove `<Counter />` in `starter/src/components/CounterDemo.kiem`, run the two checks again and compare the results. Restore the component when finished.

`check`, `routes`, `inspect` and `why` share the production analysis path. They import project modules and execute static loaders, so use them on trusted projects. `doctor` reads configuration without executing page modules. Request loaders are imported for metadata but their `load()` functions only run with an actual request. Keep side effects out of module scope.

For a static build, the renderer records the first component path it expands for each template with client bindings. This lets `why / --js` show `index.kiem → CounterDemo.kiem → Counter.kiem` without counting repeated instances twice. The trace is at template granularity. For request pages Kiem reports possible sources from the reachable component graph.

The asset report inspects direct references in emitted HTML. `why --css` measures stylesheet links, inline style blocks and the generated Tailwind sheet. External and missing files have an unknown size. The report skips nested CSS imports and style attributes. Request pages only report the generated stylesheet when enabled because the rest depends on the response. CSS stays outside the JS budget.

The budget reports raw direct script bytes before compression. It covers the runtime, inline code and referenced local scripts. Unresolved script sizes fail a budget check. It cannot follow every dynamic import, third-party script or runtime injection. A request page reports possible Kiem JS conservatively. Dev pages include Vite's reload client, so measure published output from the build.

## Where to optimize next

The framework still discovers the whole project on each dev page request and rebuilds the analysis for each CLI process. It also reparses composed HTML for validation, including request pages. Measure loader cost, template work, validation and bundling separately before moving code to Rust. The current JS byte counts describe the output and say nothing about build speed or SSR throughput.

## Upstream references

- [Vite 8 and Rolldown](https://vite.dev/blog/announcing-vite8) and [TypeScript transformation with Oxc](https://vite.dev/guide/features.html#typescript)
- [Tailwind source detection](https://tailwindcss.com/docs/detecting-classes-in-source-files)
- [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) and [asset routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)

## Reproduce the first benchmark

Run `npm run bench` using [bench.mjs](../scripts/bench.mjs). On 28 December 2026, Node 26.9.0 on macOS arm64 produced the following local reference run.

| Case | Work included | Sample |
| --- | --- | --- |
| 500 generated pages | One small parameterized page, one warm-up, five full static builds in the same process, HTML validation and writes to temporary storage | 160, 163, 154, 152 and 150 ms. Median 154 ms |
| Node request | Compiled hello handler, variable names, response creation and reading the complete body, 100 warm-ups and 1,000 sequential samples | Median 40 µs. P95 68 µs |

The static case reuses the process and excludes CLI startup and the framework's own TypeScript compilation. The request case excludes request construction, sockets, the Node HTTP adapter, network latency, external data and concurrent load. Use these small fixtures as a regression check on the same machine. They do not establish parity with any other framework or runtime.
