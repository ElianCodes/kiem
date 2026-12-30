# Empty lists, conditions and row numbers

**Decision for [#123](https://github.com/Kiemlabs/kiem/issues/123) · 30 December 2026**

Keep the current template grammar. Adopt a source warning for an unsupported `data-else` marker. The [complete talks example](../site/src/content/docs/templates.md#show-an-empty-list-message) uses one loader boolean for the empty message and a normal property path for the list. It works without a browser script.

| Option | What it would save | Decision |
| --- | --- | --- |
| Negation in `data-if` | `!ready` would avoid returning a second boolean for the opposite branch. | **Defer.** Negating an array would still miss the empty case because even `[]` is truthy. `!talks.length` would require extending the property-path grammar. Return a named condition from the loader. Browser `data-show` negation already reads local state and serves a different purpose. |
| An empty-list branch | A dedicated fallback could avoid computing `noUpcoming`. | **Defer.** An array can contain records while an item-level `data-if` hides every row. Filter first and derive both the rows and empty condition from that result. This also keeps “nothing matches” distinct from a missing or invalid collection. |
| An optional loop index | A second alias could expose position without mapping every item. | **Defer.** The current alias names only the record. A new implicit `index` would shadow existing data, and an explicit alias would still need rules for scope and numbering after filtering. Use an ordered list for automatic numbering or calculate a display number in the loader. A stable slug keeps fragment links intact when a row moves. |

## Compatibility

A missing or non-array collection cannot substitute for an empty array in `data-each`. Negation, arithmetic and calls in render bindings still yield `INVALID_EXPRESSION`. A second loop alias yields `INVALID_EACH`. In an existing loop, `{{ index }}` continues to read the outer value if one exists.

Previously a fallback written as `<p data-else>None yet</p>` could silently appear alongside the results. Rendering stays unchanged. On ordinary elements, `kiem lint` and the editor now report `UNSUPPORTED_ELSE_DIRECTIVE` on the attribute name for a bare or empty marker. Neither a preceding condition nor a project loader is needed to identify it. Component props, slot outlets, hyphenated custom elements, nonempty values, explicit bindings and similarly named attributes are outside this rule. The warning supplies no edit because only the author knows the right condition.

Replace the marker with `data-if="noUpcoming"` and return `noUpcoming: talks.length === 0` from the loader. If an application intentionally owns the marker, its HTML stays intact. Review it before adopting `--deny-warnings`, which exits with `LINT_WARNINGS`. Switching back to the earlier CLI removes the warning. The loader pattern works with either version.

## Reproduce

```sh
npm run build
node --test test/template-lists.test.mjs test/source-tools.test.mjs test/lsp.test.mjs
```

[The rendering test](../test/template-lists.test.mjs) reads the documentation's code blocks directly. It varies which talks are confirmed and checks the same rows, labels and IDs in the Node development server, static files and local Node and Worker request handlers. With no matches only the message appears. With the middle record alone, Healthy soil is number 1. With all three it becomes number 2 and retains `talk-soil`.

[The shared editor corpus](../test/fixtures/editor-corpus.mjs) compares CLI and protocol ranges across CRLF and an emoji, checks warning severity and requires zero quick fixes. The [packaged editor instructions](editor-compatibility.md#reproduce-the-comparison) exercise the same case in the VSIX.
