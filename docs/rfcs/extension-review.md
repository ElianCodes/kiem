# Third-party integrations, adapters and Motion presets

**Decision · 30 December 2026** · [#154](https://github.com/Kiemlabs/kiem/issues/154) · [Package RFC](modular-packages.md)

Keep the official packages and built-in Motion opt-in. [#153](https://github.com/Kiemlabs/kiem/issues/153) established inspection, upgrades and removal for known providers. Opening that workflow to third parties needs a separate release decision.

| Surface | Decision | Evidence and next step |
| --- | --- | --- |
| Integration API | **Revise** | [Tailwind](../../packages/tailwind/index.d.mts) returns one stylesheet. [Markdown](../../packages/markdown/index.d.mts) offers token and rendering callbacks. Test a narrower asset contract with explicit inputs, output ownership and diagnostics across dev, check and build before generalizing to content transforms. |
| Adapter API | **Defer** | The [official emitters](../../src/emit-adapters.ts) need different facilities for bundling, moving files and reading assets. Keep dispatch code and runtime paths internal until independent implementations share a capability contract and pass hosted probes. |
| Motion packs | **Defer** | The [preset trial](motion-preset-packs.md) shared CSS across static and conditional request pages with zero browser JS. It checked reduced motion, fallback, deduplication, `why`, editor and preview behavior. A process-wide catalog cannot keep separate projects, packaged editors and offline playgrounds in sync. Revisit with versioned project-local data. |

## External CSS trial

[Ink](../../scripts/experiments/external-integration/ink.ts) compiles as a separate package using the exported `assets` signature from `@kiemlabs/tailwind` and `Diagnostic` from `@kiemlabs/kiem/types`. It reads a color and produces CSS. Kiem has no public integration registration API.

The [test host](../../scripts/experiments/external-integration/host.mjs) selects fixed packages, checks names and exact Kiem peer versions before importing any code, sorts by package name and reserves literal URLs. The [test](../../scripts/experiments/external-integration/external.test.mjs) prepares public files and HTML links. A normal CLI build measures both stylesheets and reports **0 B of browser JavaScript**.

Reversing selection preserves output order and conflict diagnostics naming both owners. Claims on existing site assets fail too. Missing or incompatible metadata prevents earlier packages from running. Bad input identifies the provider, source, UTF-16 range and correction. A failed hook returns no partial assets. Correcting the color and rerunning preparation changes the CSS. Only the test host knows the provider, its diagnostic codes and exception convention. The CLI cannot watch its inputs automatically.

## Boundaries to preserve

- **Localized URLs** belong in the publication plan. Under [#79](../named-routes.md), moving a translation must update language links, primary URLs and retained aliases together. An asset hook runs too late. Message catalogs can remain independent.
- **Hosts** translate core redirect intent. [Netlify #109](https://github.com/Kiemlabs/kiem/issues/109) folds slash spellings and can require moving a destination. [Vercel #110](https://github.com/Kiemlabs/kiem/issues/110) needs anchored rules before filesystem handling. Both passed the [hosted read probes](../redirects.md#hosted-results--29-december-2026), yet POST to the feed alias returned 301 and 404 respectively. Keep method and normalization checks explicit.
- **Executable packages** run with project privileges, including filesystem and environment access. An exact version checks compatibility only. Require explicit selection and dependency review. Keep inspection metadata-only. Never import project packages in editor analysis or resolve packages from shared playground links. Staging output cannot undo a package's side effects.

## Reproduce locally

From a checkout with dependencies installed, run the following commands. The tests use local fixtures without registry installs or deployments.

```sh
npm run build:framework
node --test scripts/experiments/external-integration/*.test.mjs test/motion-pack.test.mjs test/adapter-emitters.test.mjs test/static-adapters.test.mjs
```
