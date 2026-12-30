# Template and CLI compatibility

The baseline is [Kiem 0.0.1-alpha.10](https://github.com/Kiemlabs/kiem/tree/v0.0.1-alpha.10). Pin a specific alpha and keep the lockfile. A later alpha can change behavior. Use the [migration notes](#upgrading-from-alpha4) before changing the pin.

## Identify the build

In a generated project, run `npm run --silent kiem -- version --json`. In an empty directory, invoke the installed binary by path. All three spellings, `version`, `--version` and `-v`, work without a project. They print the package version as text or return the same fields with `--json`.

```json
{"ok":true,"command":"version","diagnosticsVersion":1,"diagnostics":[],"version":"0.0.1-alpha.10"}
```

`--help --json` returns `command: "help"`. For a linked checkout, also record `git rev-parse HEAD` and `git status --short` **in the framework checkout**. A build at [bf94791](https://github.com/Kiemlabs/kiem/commit/bf94791f4f7845366c726839ff4b964ab53299c9) reports the same package version as the [release commit](https://github.com/Kiemlabs/kiem/commit/c24d6c44551d707934d12e8dbbe24618fb3a25f2) but includes later features. A template's `source.revision` identifies the downloaded starter. It says nothing about the compiler.

## What a page can rely on

| Surface | Behavior |
| --- | --- |
| [Pages](../site/src/content/docs/routing.md) | `src/pages/index.kiem` serves `/`. A page can be plain HTML. The page tree accepts `.kiem` and `.html` files, plus `.md` with Markdown enabled. A matching `.page.ts`, `.page.js` or `.page.mjs` loader can return data from `load()` at build time. For `[slug]`, return decoded parameter records from `paths()`. Static HTML needs no browser runtime by default. |
| [Render data](../site/src/content/docs/templates.md) | `{{ post.title }}` escapes text. `data-text` replaces contents. `data-bind-href` binds a value to an attribute. Use property paths and compute expressions in the loader. On native elements, bind `false` to remove a boolean attribute or `null` to omit an ordinary attribute. `data-each="post of posts"` scopes the item to the element and its children. `data-if` omits a falsy branch. An empty loop can hide a misspelled field. Test populated inputs too. |
| [Components and layouts](../site/src/content/docs/layouts.md) | A flat PascalCase file in `src/components` or `src/layouts` supplies the matching tag. Names share one namespace. Components read `props`. A layout wraps the entire page with one default body slot. Caller content, including `<template slot="head">`, sees caller data. A slot fallback sees component data. |
| [Local state](../site/src/content/docs/state.md) | The closest `data-state` supplies a flat JSON object of strings, booleans and finite numbers. `data-value` updates text and `data-model` binds a compatible field. `data-show` controls `hidden` with a key, negation or typed comparison. `data-on-click` accepts a numeric step, boolean toggle or same-type literal assignment. Render bindings read loader or template values independently. |
| [Content](content-publishing.md) | `data-syntax` highlights code. With Markdown enabled, use `data-markdown` for trusted rendered Markdown. Bind an object or array via `data-json` on an empty inline `application/json` or `application/ld+json` script. Script bodies are raw text. |
| [Requests](../site/src/content/docs/forms.md) | With Node or Cloudflare enabled, `export const render = 'request'` runs the page loader per request. A page can export `POST` while keeping its GET static. API files under `src/pages/api/` export method handlers returning a `Response`. Both a page action and a request page fail `check --static` even with 0 B of JavaScript. |

### Component flags

Given `<b data-if="props.featured">Featured</b>`, these results also apply to a layout guarding a robots tag with `props.noindex`.

| Caller | Value | Badge |
| --- | --- | --- |
| `<Card featured />` | Empty string | Hidden |
| `<Card featured="false" />` | String `"false"` | Visible |
| `<Card data-bind-featured="active" />` | Loader boolean | Visible only for `true` |

`lint` and the editor warn with `AMBIGUOUS_FLAG` at the first two callers when the prop feeds a direct condition. Follow `related` to the consumer before deciding what the author meant. `lint --fix` leaves these flags alone. Ordinary string props and native HTML such as `<input disabled>` keep their semantics.

## Package entry points

The [package](../package.json) is ESM and requires Node 22.18.0 or newer for the supported Node workflow. Generated projects alias `@kiemlabs/kiem` to `kiem`. Use the scoped prefix instead if installed under its own name. The executables are `kiem` and `kiem-lsp`.

| Import | Supported use |
| --- | --- |
| `kiem/types` | Type imports such as `LoadContext`, `RequestContext`, `Endpoint`, `ProjectConfig`, `Diagnostic` and `DiagnosticReport`. |
| `kiem/documents` | Type-only opt-in for `*.md` with `/// <reference types="kiem/documents" />`. |
| `kiem/cli` | `main(args)` runs the CLI with process-level output and exit status. |
| `kiem/diagnostics.schema.json` | JSON Schema for the common diagnostic report. |
| `kiem/template` | Compile source with a file label, then `render` or `validate` using the matching package. |
| [`kiem/testing`](testing.md) | Render a component or exercise a request page with fixtures in Node (since alpha.12). |
| `kiem/highlight` | `tokenize(source, language)` preserves the input as token text. |
| `kiem/client` | `mount(root)` and the state, condition and action parsers. |

There is no root import. Compiler trees, adapter plans, low-level route helpers exposed through `types`, `lib/` paths, generated manifests, asset hashes and bundle contents are internal. In particular, alpha.8 changed the arguments to `requestHandler` and `renderPage`. Use a supported adapter to run request code. Deploy the documented [host output](../site/src/content/docs/deployment.md) as a unit. Rebuild when changing versions. Use CLI JSON to inspect routes.

## CLI and diagnostics v1

For a one-shot command, parse stdout as one JSON document with `--json`, including on failure. Keep stderr separate. Server processes (`dev`, `preview`, `lsp`) have their own lifecycles. Commands that load or render a project can execute its code. Use a trusted project. Plain template lint and formatting skip page loaders. Adding `--scripts` can run project tools.

| Exit | Required by [diagnostics.schema.json](../diagnostics.schema.json) |
| --- | --- |
| `0` | `ok: true`, string `command`, `diagnosticsVersion: 1`, `diagnostics` empty or containing only warnings. |
| `1` | `ok: false`, the same command and version fields, at least one diagnostic, and `error` with string `code` and `message`. Covers usage, compilation, rendering and failed checks. |

A failed `lint --deny-warnings` or `check --seo --deny-warnings` can contain only warnings. A budget violation can have summary code `CONSTRAINT` and diagnostic code `JS_BUDGET`. Read every entry. Handle an unsupported diagnostics version explicitly, tolerate new fields and unknown codes, and display unfamiliar messages without parsing the prose.

Every diagnostic has `code`, `phase`, `severity` (`error` or `warning`) and `message`. Optional fields include `file` relative to the project, `route`, `origin`, `line`, `column`, `endLine`, `endColumn`, `hint`, `suggestion`, `related` locations and `edit`. Lines and UTF-16 columns start at 1. End positions are exclusive and an omitted end line means the same line. An entry in `related` carries a file, message and optional position. A generated position refers to output. Only apply a source edit after rereading the range and matching `edit.before` exactly. Substitute `edit.after` and rerun the command. See the [worked example](../site/src/content/docs/diagnostics.md).

### Command results

The version above covers the common envelope. Choose a package version for command-specific fields. For example, `doctor` reports the package `version` and `runtime`, `list` reports `providers` and `activeAdapters`, and `lint` and `fmt` report `files` and `changed`. Consult [CLI help](../site/src/content/docs/cli.md) for individual commands. Terminal formatting, message wording and the order of independent findings may change.

Successful `routes`, `build`, `inspect`, `why` and `check` route reports carry `routes` and `jsMeasurement`. A failed budget check retains them. Look at each route's `path`, `mode`, `file`, optional `loader` and `methods`, `components`, `clientSources`, optional `clientFeatures`, `scripts`, `stylesheets`, `jsBytes` and `unmeasuredScripts`. Resources supply `source` and `bytes` (nullable). Inline JSON and JSON-LD have separate `dataBlocks` with `type` and `bytes`.

```json
{"scope":"direct","unit":"bytes","compression":"none","followsImports":false,"executesScripts":false}
```

`jsBytes` counts direct, uncompressed JavaScript per route, including the selected Kiem runtime, direct application scripts and inline handlers. The same local file counts once per page. A 21 B entry importing 5,003 B passes `--max-js 50` and fails `--max-js 20`. Imports, scripts added at runtime, caching and compressed transfer size are outside this measurement. External script sizes stay unknown. `unmeasuredScripts: true` fails any finite budget with `UNMEASURED_JS`. Request reports describe potential dependencies without simulating a visitor.

## Upgrading from alpha.4

The [changelog](../CHANGELOG.md) links the implementation history. These changes affect template authors and CLI consumers.

| First release | Deliberate change and migration |
| --- | --- |
| alpha.5 | Version flags now report `command: "version"` instead of `"help"`. Use `version --json` for clients supporting alpha.4. Command help, option suggestions, decoded route lookups and earlier duplicate-route checks improve diagnostics. Pass the path without query or fragment. Resolve `about.kiem` versus `about/index.kiem` conflicts before scaffolding. |
| alpha.5 | The 21 B result above already held in alpha.4. Direct budgets gained `jsMeasurement` and exclude inert inline JSON via `dataBlocks`. Keep separate checks for imported code. Lint warns on `data-on-submit`. Use a native form or module for submission. A local state key still cannot drive `data-bind-*`. |
| alpha.6 | The generator meta tag includes the package version by default. Set `generator` to `"name"` or `false` in `kiem.config.json` to change automatic insertion. An authored tag wins. Check `public/.well-known/` for files intended to ship. An underscore remains public and `routes` now warns. Move drafts outside published trees. |
| alpha.6 | The [literal flag](#component-flags) values remain unchanged from alpha.4. Review the new warning before denying lint warnings. Check responsive images and Open Graph URLs with `--links`. Use `check --seo` to opt into rendered metadata warnings. |
| alpha.7 | Motion is opt-in. Audit existing `data-scroll`, `data-reveal`, `data-motion` and `data-place` before enabling it. Leave it off to preserve ordinary attributes. |
| alpha.8 | [Form controls](../site/src/content/docs/state.md) retain edits made before mount. Align HTML defaults with state and give local click buttons `type="button"`. Relative links and assets resolve against the public URL and base. Supply real handlers for form methods or declare exact host-managed POST paths in `hostActions` and test the rewrite. |
| alpha.8 | [Node origin handling](../site/src/content/docs/deployment.md) uses one public origin for request URLs and writes. Set `KIEM_ORIGIN` or build with `site` behind a proxy. Review redirect and slash rules. Production request rendering can log and omit an unsafe bound anchor URL or repeated bound ID. Repair the input and keep static checks strict. |
| alpha.9 | Markdown, Tailwind, Node and Cloudflare moved to matching packages. Keep existing flags, install the providers you use and inspect them with `list`. Netlify and Vercel are static targets. A static host cannot run a page action. |
| alpha.10 | Use `data-json` for structured script data. Rename an unrelated `data-json` attribute on a script and replace whole-body JSON interpolation. Use decoded words in named params and encode each URL segment once. Recheck sitemap exclusions for noindex and canonical pages. |
| alpha.10 | Blog, docs and configured data sources are optional. Keep collections outside `src/pages`. Choose one owner per template. Rename a loader's `data` key if configured sources claim it. Opt into the new documents declarations only when importing Markdown. GitHub starters are optional. Pin their resolved revision. |

For a generated npm project using Markdown and Node, the upgrade looks like this. Omit providers you do not use. Review the manifest and lockfile before deploying.

```sh
npm install --save-dev --save-exact kiem@npm:@kiemlabs/kiem@0.0.1-alpha.10
npm run kiem -- add markdown node --dry-run
npm run kiem -- add markdown node
npm run kiem -- list
npm run kiem -- lint
npm run kiem -- check --links
npm run kiem -- build
```

## Changes in alpha.11

[Alpha.11](https://github.com/Kiemlabs/kiem/compare/v0.0.1-alpha.10...1fd61c10707d86d85b768e5bea5778032370f1fb) adds content inspection (`--bindings`, `--locale` and affected outputs), optional diagnostic `edition` context, `create --agents` and local `mcp`. An edition carries `sourceSet`, `id`, nullable `locale` and nullable `version`. This remains diagnostics v1. The [packed checks](../scripts/compatibility/packed.mjs) validated 15 success and six failure reports on both alpha.10 and the alpha.11 candidate. No edits to existing template syntax are required for these additions.

## Changes in alpha.12

Kiem now writes initial text and field defaults from [local state](../site/src/content/docs/state.md) into the HTML. Check the first render if your markup and state disagree. Bind a flat object with `data-bind-data-state="initial"` or keep an existing JSON string. If you run `lint --deny-warnings`, review bare `data-else` attributes. Use a separate `data-if` for the fallback.

[Localized editions](localized-content.md) and [concurrent static rendering](static-paths.md#limit-concurrent-static-renders) are opt-in. Existing builds keep serial rendering by default.

For [redirects and slash rules](redirects.md), remove `redirectsInWorker: true` if the build emits no Cloudflare Worker. Remove `redirectsInWorker: false` when an API or action already requires Worker-first routing.

## Decisions for beta

Motion is [experimental](rfcs/native-motion.md). The [compiler protocol](rfcs/compiler-boundary.md) has its own internal version. Follow the design investigations separately from supported syntax.

| Investigation | Decision and portable choice today |
| --- | --- |
| [Component subdirectories #70](editor-compatibility.md#component-paths) | Defer nested lookup. Use a flat, unique name such as `BlogCard.kiem`. |
| [Typed props #71](component-contracts.md) | Defer declarations. Type loader data and exercise bindings with populated and empty lists. |
| [TypeScript browser entries #73](browser-entries.md) | Defer automatic bundling. Link an ordinary module from `public/` and measure imports separately. |
| [Named routes #79](named-routes.md) | Revise the proposal before adoption. Keep file routes, explicit redirects and ordinary links. |
| [State attributes #120](state-attributes.md) | Keep native controls or use a module for attributes, focus and keyboard interactions together. |
| [Module access to state #121](state-access.md) | Defer a public bridge. Let one module own storage, network requests and updates. |
| [List conditions and numbering #123](template-lists.md) | Defer negation, empty branches and an index alias. Compute the empty condition and display numbers in the loader. |

For a worked upgrade, follow the [starter and server checks](upgrade-alpha11.md) and the [mixed site and browser comparison](upgrade-web.md). The signed-off scope is alpha.11. Beta readiness remains open in [#55](https://github.com/Kiemlabs/kiem/issues/55).

## Reviewing a break

1. Open a proposal with a minimal old project, package version, source revision if linked, observed HTML or JSON and the proposed difference. Explain who needs to edit code and why an additive change would fall short. Include warning-as-error users.
2. Record the decision, before and after examples, migration and rollback in the reference and release notes. For an incompatible envelope, propose a new `diagnosticsVersion` with its schema, types and reader migration. Preserve v1 for compatible additions.
3. Add a [packed fixture](../scripts/compatibility/packed.mjs) that distinguishes the behaviors. Compare the old release with the candidate. Verify output and diagnostics on both sides of the migration, including any affected editor or host. Review this evidence before merging the [release PR](releasing.md).

From the repository root with dependencies installed, run the following. The last flag requests an independent Draft 2020-12 check of every successful and failed report using Python 3 with `jsonschema` available. Omit the flag for the Node-only behavior checks.

```sh
npm run release:pack
node scripts/compatibility/packed.mjs --schema
```

The runner installs the packed core and Node adapter in a disposable generated project. It checks imports, project-free and project-local version queries, built HTML, flags, server requirements, direct budgets and a source edit followed by a fresh check. It uses the installed schema and leaves the project checkout untouched.
