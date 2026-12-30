# Inside Kiem

What happens to `<Counter />` between saving a file and clicking **Add one**? Follow [the starter homepage](../starter/src/pages/index.kiem) through the build. For a useful comparison, [the guide](../starter/src/pages/guide.kiem) has a TypeScript loader and sends zero JS.

## The toolchain

| Tool | Responsibility in this checkout | Where to look |
| --- | --- | --- |
| TypeScript 5.9 | Type-check and emit the framework itself into `lib/` | [tsconfig.json](../tsconfig.json) |
| Kiem and parse5 7 | Tokenize HTML, compile components and bindings, validate composed markup | [template.ts](../src/template.ts) |
| Vite 8.4 | Development middleware, loading page modules, production build API | [dev.ts](../src/dev.ts) and [build.ts](../src/build.ts) |
| Kiem source tools | Format and check `.kiem` files in the CLI and editor | [format.ts](../src/format.ts), [lint.ts](../src/lint.ts) and [lsp.ts](../src/lsp.ts) |
| Oxfmt and Oxlint | Optional project tools for JavaScript and TypeScript with `--scripts` | [oxc.ts](../src/oxc.ts) |
| Oxc via Vite | Transform TypeScript loaders to JavaScript and minify the browser module | [bundleClient](../src/build.ts) explicitly selects `minify: 'oxc'` |
| Rolldown 1.3 | Resolve and bundle the graphs Vite receives, including virtual server entries | [Node build](../packages/node/index.mjs) and [Worker build](../packages/cloudflare/index.mjs) |
| Tailwind 4.3 + Oxide | Discover utility classes in source and produce CSS when enabled | [Tailwind package](../packages/tailwind/index.mjs) |
| Marked 18 | Render trusted pages, static loader fragments and code fences | [Markdown package](../packages/markdown/index.mjs) |

Run `npm run --silent kiem -- doctor --json` for runtime identity, installed Vite and Rolldown versions and enabled features. Read `runtime.name` and `runtime.version` for the executable running Kiem. The older `node` field exposes the Node compatibility version on Bun and Deno. Vite supplies Oxc transitively. Kiem's template traversal, loader orchestration and HTML validation run in JavaScript. Oxc and Tailwind's Oxide are separate tools.

## 1. Discover the route

`kiem build` starts in [cli.ts](../src/cli.ts). [prepare()](../src/build.ts) opens a Vite server in middleware mode with file watching and WebSockets disabled. There is no listening socket during the build.

[discover()](../src/project.ts) walks `src/components`, `src/layouts` and `src/pages` in a stable order. Layouts and components share the same PascalCase namespace. Kiem reads `index.kiem` as `/`, parses templates and looks up a matching `index.page.ts`, `.js` or `.mjs`. The starter home has none. The guide has [guide.page.ts](../starter/src/pages/guide.page.ts). Vite loads that TypeScript module and its imports on the build side.

A depth-first traversal resolves component names. For the homepage, it finds CounterDemo, its nested Counter and SiteFooter. Only Counter declares client bindings. Missing components and dependency cycles fail at this stage. Static parameterized pages expand `paths()` into concrete URLs. Duplicate patterns and colliding outputs fail the build.

Under `src/pages/api/`, a `.ts`, `.js` or `.mjs` file defines a standalone endpoint. Page loaders and declaration files are excluded. For example, `src/pages/api/list/[id].ts` handles `/api/list/news` with `params.id` equal to `news`. Put shared helpers outside the API directory so discovery skips them.

## 2. Turn markup into a render plan

[compile()](../src/template.ts) reads parse5 tokens with source locations. Reading the original tag spelling preserves the capital C in `<Counter />` before the HTML parser would normalize it. A stack tracks open elements. Kiem keeps contiguous static subtrees as original text and stores operations only where needed.

For example, the page passes its loader data to [Guide.kiem](../starter/src/components/Guide.kiem), which contains this loop.

```html
<section data-each="part of props.tutorial.further" data-bind-id="part.id" data-markdown="part.body"></section>
```

The render plan records a list lookup for `props.tutorial.further`, a local alias `part`, an ID binding and a Markdown target. The compiler accepts dotted property paths. A call such as `format(part)` belongs in the loader. This small grammar keeps source edits predictable and leaves general-purpose code in ordinary TypeScript.

[renderPage()](../src/route.ts) calls the loader and passes its data to the renderer. When the Markdown adapter is enabled, static loaders receive `markdown`. The [article helper](../starter/src/shared/article.ts) reads top-level blocks with `markdown.blocks(source)` and renders each section with `markdown(source, snippets)`. Only these rendered values can fill a `data-markdown` target. The fragments bypass the template parser, so braces stay literal. Request loaders do not receive the adapter. At a component boundary, attributes become `props`. A slot keeps the caller's scope, including the current loop item. Interpolated text and attribute values are escaped. Static markup, authored scripts, Markdown and loader code are trusted project inputs.

Layouts supply the document shell. The compiler requires one layout at the page root when a layout is used, plus exactly one default `<slot />` in its body. A direct `<template slot="head">` child fills the matching `<slot name="head" />`. Kiem renders any fallback content only when the caller leaves the slot empty. Duplicate or unknown slot names produce diagnostics. The [docs index](../site/src/pages/docs/index.kiem) fills the [layout's head slot](../site/src/layouts/DocsShell.kiem) with a search script. Individual reference pages leave it empty, so that script stays off those pages.

The assembled document passes through [validate()](../src/template.ts). This catches parser errors, duplicate IDs, selected invalid nested controls and inconsistent state bindings. Use the HTML it returns. For `data-show`, Kiem resolves the closest state scope after composing slots and components and sets the initial `hidden` attribute. The playground uses the same output as the static and request renderers. A full standards validator and accessibility audit remain separate tasks.

### Reading compiler errors

The [diagnostic types](../src/diagnostic.ts) travel with errors from tokenization through rendering. A failed parse carries the original source range. A composed HTML error carries a generated position unless Kiem can trace the binding back to a single source. The [reporter](../src/reporter.ts) maps loader stacks while Vite still holds the module graph, then renders a terminal frame or a [versioned JSON report](../diagnostics.schema.json). Development pages use that report too. Production handlers keep error details out of HTTP responses.

The guide’s Markdown fences and `<code data-syntax="kiem" data-text="props.source"></code>` use the same highlighter. The [display tokenizer](../src/highlight.ts) preserves the input as text, and the renderer escapes every token. This is independent of parsing or type checking. For a static route only HTML spans and the site's CSS reach the browser.

### Checking source before rendering

[Source tools](../src/source-tools.ts) walk `src/` or the supplied paths under it, skipping symlinks. `kiem fmt` first compiles each template, then uses tokenizer offsets to format the original markup. This preserves component case, quoted values and literal blocks such as `<pre>` and `<script>`. `--check` reports `FORMAT_REQUIRED` without writing. A template syntax error stops the batch before Kiem writes any templates.

`kiem lint` and the [language server](../src/lsp.ts) share [document analysis](../src/editor.ts). They check syntax, component references and selected literal state bindings without evaluating loaders. The linter warns about missing image alt text, repeated literal IDs, redundant roles and `data-on-submit` on a form. `--deny-warnings` makes warnings fail CI. `--fix` removes redundant roles where the source still matches. Component spelling suggestions require an explicit Quick Fix.

The server uses JSON-RPC over stdio with full document sync and zero-based UTF-16 positions. It checks unsaved buffers and supports completion, hover, definitions, formatting and fixes. Formatting a syntactically incomplete document returns no edits.

Definitions and hover links both use the same source ranges. A loop item resolves to the nearest enclosing `data-each` variable. The collection expression itself is evaluated in the parent scope. For a page binding, the [loader navigator](../src/loader-navigation.ts) parses one saved sibling module with the TypeScript parser. It follows literal objects, the first item in an array and simple variable initializers. Computed values fall back to the closest known key or `load` function. It never evaluates imports or loads a project configuration. Ambiguous loaders, symlinks and files over 1 MiB are skipped.

The [VS Code extension](../packages/vscode/) bundles this server. Its project commands run the installed CLI on saved files in a trusted workspace.

The [highlighting checks](highlighting.md) compare VS Code's TextMate scopes with the tokens in the docs and the live playground. They include the browser bundle measurements.

`kiem fmt --scripts` and `kiem lint --scripts` also select `.ts`, `.js` and `.mjs`. Install `oxfmt` or `oxlint` in the project to enable the matching command. These tools run separately from Vite and can load project configuration. Kiem captures their output and converts Oxlint byte spans into UTF-16 columns. Both commands include `files`, `changed` and `diagnostics` in their `--json` reports.

## 3. Decide what the browser receives

The rendering mode answers **when does HTML appear?** Client state answers **what changes after it arrives?**

| Route | HTML generation | Browser work |
| --- | --- | --- |
| Starter `/guide` | Run `load()` at build time | 0 B JS |
| Starter `/` | Expand `<Counter />` at build time | One counter module. Measure the current build with `kiem why / --js` |
| Forms `/signup` | Generate HTML at build time and handle POST on the server | Native form submission, 0 B JS |
| Node `/hello` | Read the name from each incoming request | 0 B JS |
| Cloudflare `/plant` | Run the Worker handler for the request | Tailwind CSS and 0 B JS |

For static output, [validation](../src/template.ts) records the bindings in the rendered HTML of each path. This happens after expanding components, layouts, slots, loops and conditionals. An example in escaped code, a comment or a skipped branch adds no features. The compiler stays on the build side. A bare `data-state` or a scope whose only binding is `data-show` needs no runtime because validation already sets the initial visibility.

[The build](../src/build.ts) gives Vite one set of compile-time flags per distinct combination of features. Rolldown and Oxc remove unused branches and helpers from [client.ts](../src/client.ts). A counter with `count++` and `data-value` omits assignments, comparisons and form controls. Adding a reset button with `count = 0` brings in literal assignment. Each document references at most one Kiem runtime. The build reuses the same content-hashed file across pages with the same features, regardless of component names, state keys or initial values.

Node and Workers get one module per combination of **possible** features in a request route's templates. The build reads the bindings from the page and its reachable components without calling the request loader. A dynamic input type can require every kind of model, while a dynamic click action only adds click operations. If the response needs no bindings, Kiem omits the script. Otherwise the route's module also covers any conditional branches that the current request skipped.

### Measuring browser scripts

`kiem check --max-js` and `kiem why --js` share the [resource scan](../src/build.ts) of the emitted document. A direct budget includes inline executable code, handlers and linked scripts in uncompressed bytes. The JSON envelope and build manifest describe that scope in `jsMeasurement`. Inline JSON data stays in the HTML. Each excluded block contributes a media type and byte count to `dataBlocks` on its route. Direct script sizes that cannot be measured set `unmeasuredScripts`, which fails a budget.

Following module imports would answer a separate question. A local graph could count a shared dependency once per route, but would need rules for import maps, cycles, conditional dynamic imports and unresolved URLs. Adding that work to the current budget would change existing CI outcomes and still miss scripts injected at runtime. Keep direct accounting stable. Evaluate a separate opt-in report with the [browser entry investigation](https://github.com/Kiemlabs/kiem/issues/73), using local files only and identifying unresolved edges. Use a browser network trace to measure transfer with caching and compression.

### Updating the document

The dev server, the playground and direct imports of `mount()` support new markup at runtime and keep the full set of bindings. The offline tour combines several pages in one document and mounts their combined features once. Use `kiem why / --js` to measure an individual production page.

In the browser the module visits `[data-state]` elements, parses the initial JSON, binds controls to their closest scope and updates that scope's text, visibility and form values. A click on `count++` runs a pre-parsed numeric increment. Sibling counters keep separate values. No virtual DOM or component tree is sent over the wire.

The compiler and browser share `parseShow()` in [client.ts](../src/client.ts). The browser parses a condition such as `drops < 0` once when mounting the scope. Its predicate reads the current value on each update. This also covers markup inserted later and bound with `mount()`.

The shared `assertModel()` checks form control types. A text input, textarea, single select or radio button uses a string key. A radio requires an explicit value. A checkbox uses a boolean key. Number and range inputs use a numeric key. When an input temporarily lacks a finite number, the state retains the last valid value. A change event restores it if the field is still invalid. The [workshop pass](../site/src/components/GuestPass.kiem) exercises several models together.

## 4. Choose the output

- **Static** writes `dist/client/<path>/index.html` and copies public assets. A route manifest records sources and byte counts in `dist/kiem-manifest.json`.
- **Node** bundles request loaders, render plans and HTTP handlers into `dist/server/entry.mjs`. The generated `dist/server.mjs` starts [the Node HTTP adapter](../src/http.ts). The adapter wraps requests as Web Requests and sends Web Responses. Static files come from `dist/client`.
- **Netlify** adds a single rule per normalized source to the static output when the project defines redirects.
- **Vercel** builds a separate static tree and a v3 routing configuration inside `dist/.vercel/output/`.
- **Cloudflare** creates `dist/wrangler.jsonc` for Workers Static Assets. A fully static build needs no Worker script. Request rendering, page actions and API endpoints produce `dist/worker.mjs`. For actions and APIs, the generated assets configuration sets `run_worker_first` so Kiem can route requests by method. The Worker uses the same [request handler](../src/route.ts) and falls back to `env.ASSETS.fetch`. Use Web APIs in shared loaders. Node built-in imports are rejected for this target.

Both adapters can be enabled for one project. Local preview prefers the Node adapter when both are present. Cloudflare-only preview calls the module with a local asset handler. Use Wrangler to check platform-specific behavior. Kiem writes outputs in a staging directory and swaps them in after a successful build. Keep the whole directory for server deployments and expose only the client subtree as static files.

### Loader results and HTTP

The [public types](../src/route.ts) are available through `import type { LoadContext, RequestContext, Loader, Endpoint } from 'kiem/types'`. `Loader` describes the neighboring module's optional `render`, `paths`, `load` and HTTP method exports. Type the argument of a static loader as `LoadContext` and use `params` to read path segments. Static loaders must return data. Returning a Web `Response` in static mode fails the build with the loader path.

Request loaders receive a `RequestContext` with `params`, the incoming `request`, mutable response `headers` and `env`. Workers supply their bindings in `env`. Node and the local dev server use an empty object. Exact static URLs take precedence over a matching request pattern. GET and HEAD reach the page loader. An optional `POST` export handles form submissions separately. A HEAD request reaches the loader with its original method, then the adapter omits the body.

| What the loader returns | What the adapter sends |
| --- | --- |
| A data object | Rendered HTML with the supplied headers. Production starts with `Content-Type: text/html; charset=utf-8` and `Cache-Control: private, no-store`. |
| A Web `Response` | That response's status, headers and body. Examples include JSON, redirects and an explicit 404. Template rendering and Vite HTML transforms are skipped. |

Use the [response tests](../test/response.test.mjs) to compare Vite middleware, the bundled Node handler and the Worker with a local asset binding.

### Page actions and API endpoints

A page can pair static GET with server-side POST. For the [signup example](../examples/forms/src/pages/signup.page.ts), [serverRoutes()](../src/project.ts) registers the `POST` export and the concrete paths generated at build time. GET still reads the static asset. A parameterized static action accepts only paths generated by `paths()`. `kiem why /signup --server --root examples/forms` explains both paths. `kiem check --static` rejects routes that need a handler, even if they ship 0 B of JavaScript.

[API modules](../examples/forms/src/pages/api/signup.ts) export one or more of `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` and `OPTIONS`. GET supplies a default HEAD handler. The adapter omits the response body for HEAD. A method missing from a matched endpoint returns 405 with an `Allow` header.

[runEndpoint()](../src/endpoint.ts) passes `{ request, params, headers, env }` to a page action or API handler. Return a Web `Response` on every path. Its explicit headers take precedence over the context headers, which default to `Cache-Control: private, no-store`. Cloudflare passes Worker bindings through `env`. Type a binding with `RequestContext<{ DB: D1Database }>` when using Workers types. Configure the binding in your deployment and supply your own persistence logic. The Node adapter and development middleware default to an empty `env`.

The per-route `bodyLimit` export defaults to 1 MiB. Discovery validates the byte count and includes it in the server dispatch table, even when only the static page's POST function is bundled. After method and origin checks, Kiem rejects oversized declarations and counts actual bytes before invoking the handler. Crossing either limit returns 413. Buffering and reconstructing the request can temporarily hold multiple copies. Streaming uploads would require a separate contract for handlers that start work before the full size is known.

The [body limit tests](../test/body-limit.test.mjs) cover fixed and streamed requests at the boundary, one byte below and one above. Run `node --test test/body-limit.test.mjs` after building. Set `KIEM_MINIFLARE_TOOLS` to the [separate tools directory](redirects.md#compare-packed-adapters-locally) to repeat the same HTTP checks in local workerd.

For POST, PUT, PATCH and DELETE, Kiem rejects a cross-site fetch marker or an explicit Origin differing from the request origin. The standalone Node launcher uses `KIEM_ORIGIN`, then the built `site`, then the socket. The same origin determines the request URL and host header. Dev and preview use their listener. Workers use the incoming URL. Requests without either header can still reach your handler. Validate input and permissions in application code. The [endpoint tests](../test/endpoints.test.mjs) exercise dispatch, form data, redirects, validation and error responses across development middleware, Node and the Worker.

### Missing pages and discovery files

A static `src/pages/404.kiem` produces `dist/client/404.html`. The dev server and Node adapter use it for unmatched pages with status 404. A 404 returned by a matched loader keeps its own body. Cloudflare delegates unmatched requests to its assets binding. Check custom error handling on the target host.

The [website config](../site/kiem.config.json) sets `site` to an HTTP(S) origin. With at least one eligible URL, the build writes `sitemap.xml` for static pages, including concrete paths from `paths()`. It excludes the 404 page and request routes. When a sitemap is present, the build also writes its URL to `robots.txt`. Files you supply in `public/` win independently. `cloudflareDomain` controls the deployment hostname separately.

## 5. Tailwind without changing the starter

`kiem add tailwind` sets a boolean in `kiem.config.json`. [The integration](../src/tailwind.ts) loads on demand, imports the Tailwind base stylesheet automatically and appends the optional `src/styles/tailwind.css`. Oxide scans `.kiem`, `.html`, `.md`, `.ts`, `.js` and `.mjs` files under `src`. Spell utility names in full. An expression assembled from pieces such as `bg-` and a color name cannot be inferred reliably.

Kiem hashes the final minified bytes once per build. The first 12 lowercase hexadecimal digits of SHA-256 form `/_kiem/tailwind-<hash>.css`. Static HTML, the Node and Worker request tables, the manifest and `kiem why --css` use that URL. Identical bytes keep the same name. The [Tailwind tests](../test/tailwind.test.mjs) change a utility class and verify the replacement link on both adapters.

During development Vite serves `/_kiem/tailwind.css` with `Cache-Control: no-store`. This lets the same document request the current stylesheet after a source edit. No build emits that alias. Disabling Tailwind skips the compiler, scan and stylesheet.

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

`check`, `routes`, `inspect` and `why` share the production analysis path. They import project modules and execute static loaders, so use them on trusted projects. `doctor` reads configuration without executing page modules. Request loaders and API modules are imported for metadata. Request-mode `load()` functions and HTTP handlers run only on a matching request. Keep side effects out of module scope.

For a static build, the renderer records the first component path it expands for each template with client bindings. This lets `why / --js` show `index.kiem → CounterDemo.kiem → Counter.kiem` without counting repeated instances twice. The trace is at template granularity. For request pages Kiem reports possible sources from the reachable component graph.

The asset report inspects direct references in emitted HTML. `why --css` measures stylesheet links, inline style blocks and the generated Tailwind sheet. External and missing files have an unknown size. The report skips nested CSS imports and style attributes. Request pages only report the generated stylesheet when enabled because the rest depends on the response. CSS stays outside the JS budget.

The budget reports raw direct script bytes before compression. It covers the runtime, inline code and referenced local scripts. Unresolved script sizes fail a budget check. It cannot follow every dynamic import, third-party script or runtime injection. A request page reports possible Kiem JS conservatively. Dev pages include Vite's reload client, so measure published output from the build.

## Checking internal links

Run `kiem check --links` to validate direct references in static HTML. Kiem builds an index of rendered IDs before resolving relative paths, the first base URL, public assets, and links to generated pages. Set `site` to include absolute links to your own origin. The checker performs no HTTP requests. It excludes external URLs, CSS imports and links created by browser scripts. The site-wide check skips request bodies. Selecting a request route as the source fails explicitly.

For explicit POST form actions, [traceLinks()](../src/links.ts) checks the concrete static route first, then the matching request pattern. A matching POST handler yields `kind: "request"`. Otherwise only an exact, case-sensitive `hostActions` entry for the URL pathname yields `kind: "host"`. Both include `method: "POST"`. Keep these references separate from links and assets when deduplicating. Unknown POSTs stay broken. A declaration has no effect on dispatch, adapters or preview. Verify the [host rewrite](../site/src/content/docs/deployment.md#host-actions) independently.

`kiem why /guide --links` and `kiem inspect /guide --links --json` show each unique local target and its first line in the rendered document. The default `why` output stays focused on rendering, styles and scripts.

## Where to optimize next

The framework still discovers the whole project on each dev page request and rebuilds the analysis for each CLI process. It also reparses composed HTML for validation, including request pages. Measure loader cost, template work, validation and bundling separately before moving code to Rust. The current JS byte counts describe the output and say nothing about build speed or SSR throughput.

## Upstream references

- [Vite 8 and Rolldown](https://vite.dev/blog/announcing-vite8) and [TypeScript transformation with Oxc](https://vite.dev/guide/features.html#typescript)
- [Tailwind source detection](https://tailwindcss.com/docs/detecting-classes-in-source-files)
- [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) and [asset routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)

## Runtime checks

Start with Node.js 22.18+ and `npm ci` in the repository root. This gives every runtime the same dependencies. Bun and Deno are experimental. The [CI matrix](../.github/workflows/ci.yml) runs a full suite, builds the website and creates a project outside the checkout for each runtime.

See the [runtime portability report](runtime-portability.md) for the packed starter comparison, the compiler and adapter boundaries, and the decision to defer JSR publication.

| From the repository root | Node | Bun | Deno |
| --- | --- | --- | --- |
| Compile | `npm run build` | `bun --bun run build` | `deno task build` |
| Run tests after compiling | `node --test ./test/*.test.mjs` | `bun test ./test/*.test.mjs` | `deno test -A ./test/*.test.mjs` |
| Exercise generated output | `node scripts/runtime-smoke.mjs node` | `bun scripts/runtime-smoke.mjs bun` | `deno run -A scripts/runtime-smoke.mjs deno` |
| Exercise live servers | `node scripts/live-smoke.mjs` | `bun scripts/live-smoke.mjs` | `deno run -A scripts/live-smoke.mjs` |
| Check the website | `npm run site:check` | `bun --bun run site:check` | `deno task site:check` |
| Build the website | `npm run site:build` | `bun --bun run site:build` | `deno task site:build` |

The [runtime smoke test](../scripts/runtime-smoke.mjs) rejects a mismatched executable, builds temporary copies of the website and adapter examples, checks script budgets and sends Fetch requests to the handlers. The [live smoke test](../scripts/live-smoke.mjs) requires loopback TCP and fails when it cannot bind. The ordinary suite can skip that check in a sandbox. Look for the skip diagnostic because Deno 2.9.10 counts a dynamic `node:test` skip as a pass.

### Installation and permissions

- **Bun**. Use `--bun` to keep Node shebangs on Bun even with Node on PATH. An uncached starter needs access to the package registry. See the [generator instructions](../packages/create-kiem/README.md) for a fallback.
- **Deno**. Use `npm ci` for the framework checkout. Deno 2.9.10 fails to import the root npm lockfile at `@tybys/wasm-util@0.10.3`. A Deno-generated starter has its own tasks and supports `deno install` followed by `deno task build`. These tasks invoke the linked CLI directly because a local dependency may lack a binary in `node_modules/.bin`.
- **Permissions**. The [Deno tasks](../deno.json) allow file reads, writes, environment access and native modules for the CLI. On Deno/Linux the [Vite import](../src/vite.ts) defers the browser launcher’s WSL detection to avoid a protected /proc lookup. Kiem does not launch a browser. Development adds network and system permissions for Vite's port checks and loopback listener. Use `-A` only for tests in a trusted checkout. It grants all permissions to the running code, including loaders.

An earlier macOS arm64 test run, before the source tools and HTTP handlers were added, used Node 24.22.3, Node 26.9.0, Bun 1.5.0 and Deno 2.9.10. All four builds produced byte-identical website output including the offline preview. Each suite ran 65 tests successfully and skipped the loopback test. Bun and Deno built and checked the website with Node and npm off PATH after dependency installation. TCP listeners were blocked locally. A passing middleware test alone cannot verify live preview or hot reload.

## Reproduce the benchmarks

Run `npm run bench` using [bench.mjs](../scripts/bench.mjs). These historical figures come from the first local alpha benchmark on 28 December 2026, before the layout and response changes, with Node 26.9.0 on macOS arm64.

| Case | Work included | Sample |
| --- | --- | --- |
| 500 generated pages | One small parameterized page, one warm-up, five full static builds in the same process, HTML validation and writes to temporary storage | 160, 163, 154, 152 and 150 ms. Median 154 ms |
| Node request | Compiled hello handler, variable names, response creation and reading the complete body, 100 warm-ups and 1,000 sequential samples | Median 40 µs. P95 68 µs |

A second local run on the same day after adding layouts, request responses and link checks used the same fixture and runtime. The five 500-page builds took 111, 100, 98, 104 and 109 ms (median 104 ms). The request handler measured 28 µs median and 48 µs P95. The fixture leaves the optional link checker off. Machine load varies between runs, so these numbers alone cannot establish a speedup.

The static case reuses the process and excludes CLI startup and the framework's own TypeScript compilation. The request case excludes request construction, sockets, the Node HTTP adapter, network latency, external data and concurrent load. Use these small fixtures as a regression check on the same machine. They do not establish parity with any other framework or runtime.
