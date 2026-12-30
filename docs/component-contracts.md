# Checking component props before rendering

**Decision for [#71](https://github.com/Kiemlabs/kiem/issues/71) · 30 December 2026**

Defer public component declarations and new default diagnostics. Keep plain HTML, optional loaders and the existing runtime checks. A declaration can catch a typo in an empty loop, but a component's reads alone cannot tell us which inputs are required. A second declaration can also drift away from the loader.

This is a repository experiment against [bf94791](https://github.com/Kiemlabs/kiem/tree/bf94791f4f7845366c726839ff4b964ab53299c9) (package version `0.0.1-alpha.10`). The [prototype](../scripts/component-contracts/prototype.mjs) stays outside the package, CLI and language server. There is no new file convention, prop coercion, configuration or migration.

## Try the same error with zero and one row

From a checkout with dependencies installed, run the following commands.

```sh
npm run build:framework
node --test scripts/component-contracts/*.test.mjs test/condition-props.test.mjs
node bin/kiem.mjs check --root scripts/component-contracts --json
```

The [page](../scripts/component-contracts/src/pages/index.kiem) passes a required title and a boolean to [Metadata](../scripts/component-contracts/src/layouts/Metadata.kiem). The loader defaults the flag with `options.draft ?? false`. An omitted canonical URL is safe because `data-if="props.url"` guards the read. The [list](../scripts/component-contracts/src/components/Notes.kiem) renders `title="false"` as text. Its named footer reads `heading` from the caller or displays “All notes” when left unfilled. The caller cannot see the list's local `note`.

The tests change `note.title` to `note.titel` in a temporary copy of the list. They compare one item in the [loader](../scripts/component-contracts/src/pages/index.page.ts) with `items: []`, then restore both files and check the correction.

| Check | One row | Empty list |
| --- | --- | --- |
| TypeScript with strict checking | The typed loader passes. A numeric title in the loader produces TS2322. | `Note[]` accepts an empty list. TypeScript never reads these templates. |
| `kiem lint` and language server | No finding for the custom row path. | Same. Neither runs the loader. |
| `kiem check` with this trusted static loader | `UNKNOWN_PROPERTY` on `note.titel`, with an edit to `note.title` and context for both callers and the loader. | Passes. The loop body had no reads. |
| Explicit contract prototype | Flags the field in the consumer at line 4, columns 47–57, matching the renderer. | Same finding and candidates, even without an example row. |

The range uses one-based UTF-16 columns with an exclusive end. The test includes CRLF and an emoji before the binding. Correcting the field clears the finding and the populated check passes. Without declarations a missing title on a real row still fails at render time.

## What information is reliable?

- **Template reads** suggest prop names. A typo in `props.titel` makes `titel` a candidate. A truthy check accepts strings as well as booleans. Neither observation establishes an author's intended contract.
- **An inferred loader return** gives the page loop a `title` candidate with the sample row. Remove the return annotation and the last row, and TypeScript infers `never[]`. Neither case reveals the optional URL. Avoid turning a sample or a navigation target into a required shape.
- **Explicit local types** give the prototype independent evidence. At the caller it marks the tag for a missing required prop, the attribute for a misspelled prop or incompatible value, and the path for an unknown source field. At the consumer it checks prop names, array use and item fields. It collects `title` and `url` as candidates for `note`, including in an empty list. The prototype only examines complete templates.
- **Open data** stays uncertain. The probe skips unknown values such as `extra.draft`, unresolved row types and absent final keys used only by `data-if`. It does not prove that an optional field is guarded or that a URL is safe. Render and validate real examples.

The experiment reads one fixed TypeScript fixture with no module resolution or emit. Its local aliases stand in for declarations. The editor still uses [source navigation](../src/loader-navigation.ts) for custom loaders. Built-in [content provider declarations](../src/content-bindings.ts) already support some static template checks and field completions. Those declarations do not describe arbitrary component props.

## Compatibility and editor verification

The [protocol test](../scripts/component-contracts/contracts.test.mjs) follows `heading` to its loader, completes the loop alias and checks that `note.` and `props.` supply no project-specific fields. It compares lint and LSP output for [#57](https://github.com/Kiemlabs/kiem/issues/57). Literal `noindex="false"` emits a robots tag and triggers `AMBIGUOUS_FLAG` at the caller with a related layout location. A bound false boolean omits the tag and clears the warning. A top-level file write in the test loader never runs during lint or editor requests.

For [#54](https://github.com/Kiemlabs/kiem/issues/54), repeat the same protocol test with an extracted VSIX. The offline 0.0.6 bundle passed this probe. It exercises the bundled server over stdio. A clean VS Code profile and Restricted Mode UI remain separate checks.

```sh
npm run vscode:package
dir=$(mktemp -d)
unzip -q packages/vscode/dist/kiem-0.0.6.vsix -d "$dir"
KIEM_TEST_SERVER="$dir/extension/server.mjs" node --test --test-name-pattern=LSP scripts/component-contracts/*.test.mjs
```

For [#53](https://github.com/Kiemlabs/kiem/issues/53), retain literal and bound behavior in the compatibility fixtures. Revisit opt-in declarations when one source can serve the CLI and editor across multiple callers, unsaved edits and dynamic loaders without running project code. Require matching ranges and recovery on the shared corpus before adding a default warning that could fail `--deny-warnings`.
