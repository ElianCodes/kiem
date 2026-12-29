# RFC · Small core, first-class integrations

**Proposed · 29 December 2026** · [Framework roadmap](https://github.com/Kiemlabs/kiem/issues/40) · [Design principles](../design-principles.md)

## A test for the design

Start with a static timetable written in HTML and vanilla CSS. Install Kiem in an empty directory. The dependency tree should contain no Tailwind compiler, Markdown renderer or deployment adapter. Add Tailwind, edit a theme and build again. Add a signup action and select Cloudflare. Switching the same action to Node should leave the form, validation and redirect destination intact.

In alpha.8 the manifest installed Tailwind, its Node compiler, Oxide and marked with core. The build already loaded Tailwind and Cloudflare on demand. A dynamic import saves work during a build but leaves installation unchanged. Cloudflare has a different reason to move. Host configuration and runtime behavior need their own tests and release fixes. Measure each benefit separately.

## Proposed boundaries

| Owner | Responsibility | Evidence |
| --- | --- | --- |
| `@kiemlabs/kiem` | HTML, compiler, route graph, rendering, state, forms, redirect intent, CLI, diagnostics and inspection | Plain site builds with zero browser JS and no adapter |
| `create-kiem` | Write the project and delegate optional setup to the CLI resolver | A generated project works outside the workspace |
| `@kiemlabs/tailwind` | Scan sources, compile the theme and emit a stylesheet | Editing the theme refreshes one linked asset |
| `@kiemlabs/markdown` | Turn opted-in content into HTML with source locations | The same article keeps its URL, anchors and diagnostics |
| `@kiemlabs/cloudflare` | Map the output plan to assets, Workers, bindings and Wrangler config | Static hosting needs no Worker unless the plan requires one |
| `@kiemlabs/node` | Emit a production HTTP server and handle its lifecycle | The server starts after pruning build dependencies |
| `@kiemlabs/netlify` | Emit literal rules in the static publish directory | Both slash variants produce one unforced rule |
| `@kiemlabs/vercel` | Stage a prebuilt static project with v3 routing | Static assets match the bytes in the original build |

### Implementation decisions for alpha.9

Tailwind stays optional. In a Vite comparison, the default scan found all seven expected utilities and also included classes from unrelated fixtures. An explicit CSS entry with a scoped source list matched the intended set. Kiem owns the HTML links, source tree, theme and refresh behavior. Keep the existing Tailwind compiler in the package and avoid running two CSS pipelines.

Node and Cloudflare implement the server contract. Netlify and Vercel start with static output. Keep Bun and Deno in the runtime test matrix. A runtime needs its own adapter only when a distinct output or deployment contract requires one.

Keep the JavaScript compiler as the default. Test an internal, versioned data boundary with serialization, source locations, diagnostics and client state before committing to any public backend API or native distribution.

Keep native Motion attributes, validation and CSS generation in core behind the existing opt-in. They share template analysis with the editor and `kiem why`. Test a separate preset pack before committing to an extension API. Removing the last static use must drop the rule. Preserve request-time coverage, reduced motion and a readable fallback.

Future candidates include i18n, image processing, MCP and additional hosts. Test localized paths against the routing contract before choosing an i18n hook. Keep accessibility and SEO checks available on a clean install. Moving the compiler, formatter or language server into public packages needs a concrete external consumer.

## One installation workflow

```sh
kiem add tailwind markdown
kiem add cloudflare
kiem add motion
```

The first command adds two packages. The second selects a target. The last only changes a flag. Keep the existing command names and the project's generated npm script. A possible normalized JSON representation follows. This is a proposal for a future schema.

```json
{
  "adapter": "cloudflare",
  "integrations": { "tailwind": true, "markdown": true },
  "experimental": { "motion": true }
}
```

1. Resolve official names through a versioned registry shipped with the CLI. Read the project package manager and lockfile. Stop on contradictions. Show the planned package, version and file changes before modifying an existing project.
2. Resolve packages from the project root, including the generated starter's alias for Kiem. Check declared compatibility before loading executable code. Add build tools as development dependencies. Bundle runtime code or declare runtime dependencies explicitly. Verify the production install separately.
3. Stage edits and apply them as one operation. On failure restore the original manifest, lockfile and config, report any incomplete dependency installation and show recovery steps. Repeat adds are idempotent. Scaffolding without installation writes the intended manifest and prints the install step.
4. Only explicitly enabled packages run. An installed package alone has no effect. During the first phase accept only known official names. Third-party plugins execute with project privileges. Require explicit selection and a separate trust review before supporting them. Never resolve arbitrary package names from shared playground input.

## Compatibility and recovery

Read existing boolean flags through the same normalization path. Preserve legacy files on read. If both representations agree, register once. Point to both locations on conflict. Preserve the legacy Node plus Cloudflare build for projects without redirects. Require one target for new static adapters and redirect policies. Keep static output as the default.

Ship the resolver and migration preview while bundled implementations still exist. Before removing each fallback, exercise an upgrade from the previous published alpha. A configured feature with a missing package must fail before output changes. For example, report `MISSING_INTEGRATION`, the config path, required version and `kiem add tailwind`. Never silently omit styles or pages. Check, build, preview and dev never install packages.

Expose enabled, installed, compatible and used as separate fields in `kiem list --json` and `kiem doctor --json`. Show the responsible package in `kiem why`. Preview updates and removal. Preserve shared dependencies and user-owned themes or content. If removing a provider would orphan a route, explain which route and require an explicit resolution.

## Internal contracts first

Use two small contracts inside the workspace. The following signatures illustrate ownership. Hook names may change during the trials.

```ts
interface Integration {
  name: string
  content?(source: Source, context: Context): Promise<DocumentResult>
  assets?(plan: Readonly<SitePlan>, context: Context): Promise<Asset[]>
}

interface Adapter {
  name: string
  capabilities: Capabilities
  emit(plan: Readonly<OutputPlan>, context: Context): Promise<Artifact[]>
}
```

Core normalizes config, resolves providers and selects a single content owner per input. Run content transforms before route validation. Collect assets after route discovery and before final HTML linking. Use stable package-name order for independent emitters. Duplicate ownership or output paths produce a diagnostic naming both producers. Track watched inputs and invalidate affected results on edit. Check validates the plan without publishing files. Dev and build use the same transformations.

Core owns the route manifest, method constraints, redirect precedence, slash policy, error pages and required runtime capabilities. The adapter receives that plan with server entries and client assets. It describes support for request rendering, actions, redirects and bindings. Reject unsupported requirements with the affected route and a remedy before replacing the output directory. Preview reports which behavior it emulates. Use separate host probes for deployed behavior.

Both contracts return diagnostics through the shared reporter with a stable code, provider, source range and repair advice. A failed hook must preserve the previous build. Keep filesystem writes in the output coordinator. This convention does not sandbox package code.

## Delivery and release checks

Use the existing npm workspaces. Add one directory per extracted package. Moving the root package can wait until it simplifies tooling. Pack all official packages from one manifest and pin matching versions during alpha. Verify the complete set from tarballs in isolated consumers before publishing. Record successful uploads, retry only missing versions after checking integrity and move release tags only after verifying the set. If an incompatible artifact is already public, cut a corrected version. Keep prior versions available for rollback.

| Fixture | Compare before and after |
| --- | --- |
| Plain starter | Installed tree, native binaries, compressed tarball and installed bytes on the same OS, Node and npm versions. Measure build time and browser bytes independently. |
| Content site | Theme refresh, article HTML, anchors, links, source ranges and stylesheet accounting across dev, check and build |
| Signup form | Static GET, POST, validation failure, redirect status and location, 404 and 500 on Node and Workers |
| Existing project | Legacy flags, repeated add, missing and incompatible versions, failed install, removal and rollback |
| Motion | One and many uses, last removal, request rendering, reduced motion, editor, playground and generated CSS |

Reject a split that only changes directory structure. A lazy import remains appropriate for inexpensive built-ins. Optional npm dependencies alone can still be installed by default. A general plugin loader would commit us to a compatibility and trust model before we have tested the hooks.

## Roadmap and decisions

Start with packaging and migration. Then run the two integration trials and the adapter work independently. Review the CLI against both. Keep the existing content and agent milestones intact. Beta readiness is the review point. The public API and external presets each require a separate ship, revise or defer decision.

- [#147](https://github.com/Kiemlabs/kiem/issues/147) Measure a plain Kiem install and prepare independently packed workspaces
- [#148](https://github.com/Kiemlabs/kiem/issues/148) Resolve optional packages through kiem add and migrate existing projects
- [#149](https://github.com/Kiemlabs/kiem/issues/149) Extract Tailwind into @kiemlabs/tailwind and test the asset hook
- [#150](https://github.com/Kiemlabs/kiem/issues/150) Move Markdown rendering to @kiemlabs/markdown without breaking content sites
- [#151](https://github.com/Kiemlabs/kiem/issues/151) Define adapter capabilities and extract @kiemlabs/cloudflare
- [#152](https://github.com/Kiemlabs/kiem/issues/152) Extract @kiemlabs/node and verify the adapter contract on two runtimes
- [#153](https://github.com/Kiemlabs/kiem/issues/153) Make optional packages inspectable, removable and upgradable in the CLI
- [#154](https://github.com/Kiemlabs/kiem/issues/154) Review extension APIs and Motion presets before opening them to third parties

Open questions for review include whether the normalized JSON should ever be written by default, how long to support legacy keys and when independent package versions justify the compatibility matrix.
