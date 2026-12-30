---
name: kiem
description: Build and verify Kiem pages, components, loaders and local state. Use when working on .kiem templates, Kiem diagnostics, or per-route JavaScript budgets in a Kiem project.
---

# Work on a Kiem project

## Establish the local contract

Read the project's instructions, package scripts, lockfile and nearest comparable page. Use its package manager. In an installed, trusted npm project, run `npm run --silent kiem -- version --json`. A dependency called `kiem` can alias `@kiemlabs/kiem`. Check the installed version even if the manifest specifies a range. A linked checkout can differ from a registry build of the same version.

Prefer a matching cached reference or the installed CLI's help. If the project uses [Docs MCP](https://kiem.build/docs/build-with-ai/#connect), pass the exact installed version to `search_docs`, then use that version, the returned revision and section ID with `get_docs`. Check the source link. If either identifier differs, or the release is unavailable, state the gap and test locally. Keep private source, paths, logs and fixture contents out of remote tools.

## Choose the smallest change

Follow existing file names, component boundaries, data sources and layout slots. Check whether a nearby page already solves the same problem. Reuse its pattern before introducing a helper or a dependency.

- **Static blog.** Follow the existing [article routes](https://kiem.build/docs/routing/#generate). Filter drafts before producing public paths and archive data. Use `data-if` for render-time flags. Test an empty list and a populated list. Inspect the built title, canonical URL, headings and any structured data. Check that the draft URL is absent. Run `npm run kiem -- check /blog --static --max-js 0` with the actual archive path.
- **Interactive counter.** Keep state in the closest component. Bind a labelled output and native buttons. Use `data-show` for a warning that changes as the count crosses zero. Follow the [visibility example](https://kiem.build/docs/state/#visibility) for the installed release. Click through 0, −1 and 0, checking both the value and the hidden state. Run `npm run kiem -- why /water --js` with the actual route. Verify an unrelated static route stays at 0 B.

For a menu, try a native disclosure first. If custom behavior is required, check keyboard access, focus return and the exposed expanded state. Check initial HTML separately from client updates. A build alone cannot verify interaction.

## Verify the change

1. Inspect preparation and build scripts before executing them. Run the required preparation and the project's own checks in a trusted checkout. `npm run --silent kiem -- check --json` only runs Kiem. A separate type check or content generation step may still be necessary.
2. On exit 1, inspect `diagnostics[]`, the phase, related files and origin. For a [source edit](https://kiem.build/docs/diagnostics/#edit), compare the current range with `edit.before`. If it differs, rerun the check. For generated HTML, trace the issue to the template or loader. In a loop, confirm the binding names the current item before changing it.
3. Repeat the failing input, check the resulting HTML and rerun the budget. State the installed version, commands, results, browser checks and any remaining uncertainty. Never treat a missing version, a skipped check or a successful compile as evidence of working browser behavior.
