# Runtime portability and distribution

Decision on 30 December 2026 for [#177](https://github.com/Kiemlabs/kiem/issues/177), [#178](https://github.com/Kiemlabs/kiem/issues/178) and [#179](https://github.com/Kiemlabs/kiem/issues/179). Keep Node.js 22.18+ and npm as the supported toolchain. Bun and Deno remain experimental. Keep the existing package boundaries and defer JSR publication.

## Packed starter

Start with a clean checkout. Use Node 24.24.0, Bun 1.5.0 and Deno 2.9.10 on PATH for the comparison.

```sh
npm ci
npm run build
node scripts/packed-runtime.mjs node
node scripts/packed-runtime.mjs bun 1.5.0
node scripts/packed-runtime.mjs deno 2.9.10
```

The [probe](../scripts/packed-runtime.mjs) packs the built framework once per comparison and runs its `create --template demo` command outside the repository. It verifies the scaffold's exact npm alias, points it at that tarball and installs the same dependency tree in fresh projects. The first npm install needs a populated cache or registry access. Each consumer uses `npm ci --offline` with the resulting lockfile. This isolates CLI behavior from package manager differences. The separate [installer test](../scripts/release-smoke.mjs) covers the packed `create-kiem` package and npm registry resolution.

The generated `kiem` task runs `doctor`, `check` and `build`. A runtime name or version mismatch fails the probe. For Bun the task uses `bun --bun run` to keep Node shebangs on Bun. Deno needs read, write, environment and FFI access for the local Vite toolchain. It needs no network or system permission for this fixture. The [runtime notes](internals.md#installation-and-permissions) cover development servers and known Deno lockfile limitations.

On Linux x64, the `0.0.1-alpha.9` manifest at `9eb7f5c` plus these changes produced the following results. This measures a local candidate, independent of the published tarball.

| Actual CLI runtime | Interactive `/` | Static `/about` | Invalid component on line 2 |
| --- | ---: | ---: | --- |
| Node 22.18.0 | 2,359 B JS | 0 B JS | `UNKNOWN_COMPONENT` |
| Node 24.24.0 | 2,359 B JS | 0 B JS | `UNKNOWN_COMPONENT` |
| Bun 1.5.0 | 2,359 B JS | 0 B JS | `UNKNOWN_COMPONENT` |
| Deno 2.9.10 | 2,359 B JS | 0 B JS | `UNKNOWN_COMPONENT` |

The probe compares full route reports, HTML and script bytes including filenames, and complete diagnostics for Bun and Deno against Node 24.24.0. A missing component must also return status 1. The Node 22.18.0 run checks the supported minimum independently. [CI](../.github/workflows/ci.yml) requires this step on Node and shows experimental comparison failures separately on Bun and Deno. Existing suite and host checks retain their own gates.

### Request hosts

A successful static build says nothing about sockets, shutdown or platform routing. The [adapter checks for #152](redirects.md) report deployed-format request fixtures separately. The [runtime smoke test](../scripts/runtime-smoke.mjs) calls generated handlers directly. The [live smoke test](../scripts/live-smoke.mjs) opens loopback listeners for dev and preview. The table above deliberately excludes those results.

## Platform boundary

The [boundary tests](../test/runtime-boundary.test.mjs) follow imports in emitted JavaScript, including literal dynamic imports. They scan framework code for host-specific identifiers and run an in-memory page and a POST endpoint returning JSON. Reproduce with `node --test ./test/runtime-boundary.test.mjs`, `bun test ./test/runtime-boundary.test.mjs` or `deno test -A ./test/runtime-boundary.test.mjs` after building. Both tests passed on all four versions above. These checks cover framework modules and external entry names. User loaders, computed imports and transitive third-party internals need their own review.

| Boundary | What reaches a consumer | Where to isolate it |
| --- | --- | --- |
| `kiem/highlight` | Pure TypeScript, no imports, strings in and display tokens out | Already independent |
| `kiem/client` | No runtime imports. DOM access for mounting and events, guarded by `typeof document` on import | Hosts without a DOM can use state helpers. Keep mounting in a browser |
| `kiem/template` and the private compiler | `parse5` and its `entities` dependency, plus Kiem's client helpers, markup and lexer. No Node built-ins | Supply source, options and diagnostic labels in memory. Keep the [backend protocol](rfcs/compiler-boundary.md) internal |
| `kiem/types` and shared handlers | Type-only imports erase. A JavaScript import reaches rendering, `parse5` and the client guard. Requests use Fetch, URL, headers, streams, typed arrays and error logging to `console` | Pass the loader, template, request and bindings. The host serves static files when the handler returns `undefined` |
| `kiem/cli`, builds, dev and editor | Filesystem, paths, URLs, modules, process, child processes, stdio, buffers, crypto, streams and HTTP through Node compatibility APIs. TypeScript, Vite and native Rolldown bindings are tooling dependencies | Keep project discovery, package installation, bundling and sockets in the host process |
| Node adapter | The generated entry uses `node:http`, streams and file reads for assets. Startup reads the environment and handles signals | Keep the listener and origin policy in Node |
| Cloudflare adapter | The emitter reads files and checks built-ins at build time. The generated handler receives bindings, execution context and an asset fetcher | Inject host bindings per request and check user imports during bundling |
| Netlify and Vercel adapters | Build-time buffers, file placement and configuration rules | The CDN serves the generated files |

All consumers still install the dependencies declared by the npm package. Importing the lexer avoids executing the CLI or loading Vite. Splitting a second package would only reduce installation cost for consumers that need a standalone lexer. There is no demonstrated demand for maintaining that extra package today.

## JSR decision

[JSR's publishing rules](https://jsr.io/docs/publishing-packages) favor ESM source with resolvable imports. Its [type analysis](https://jsr.io/docs/about-slow-types) needs explicit public types to generate useful documentation and declarations. The public `tokenize` function has an explicit signature, no dependencies and a real consumer in the playground. It is the smallest viable experiment. Publishing internal compiler or handler APIs would introduce a compatibility commitment for a private interface.

With Deno 2.9.10 on PATH and the framework built, run the [local rehearsal](../scripts/jsr-check.mjs) with the pinned JSR CLI.

```sh
npm exec --yes --package=jsr@0.16.1 -- node scripts/jsr-check.mjs
```

The rehearsal stages `src/highlight.ts` in a temporary directory with npm's version and license. It checks types and verifies the generated `deno doc --json` entry for `tokenize`. Separate Node and Deno consumers import the staged source directly. Both produced identical token arrays to the npm build for all five [highlighting fixtures](highlighting.md). `jsr publish --dry-run` passed for the temporary name `@kiemlabs/highlight@0.0.1-alpha.9`, including the slow-type check. The explicit JSR CLI avoided a failure resolving the helper from npm through `deno publish --dry-run` on this host.

No package was registered or uploaded. The test does not cover live `jsr:` resolution, the [npm compatibility layer](https://jsr.io/docs/using-packages), or registry-generated declarations. Those checks require a separate release decision. A second registry would add version synchronization, provenance, retry after partial publication and post-publish consumer checks for a subpath already usable through npm. Revisit when a concrete standalone consumer would benefit. Keep `create-kiem` on npm.
