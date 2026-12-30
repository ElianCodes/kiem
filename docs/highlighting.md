# Highlighting Kiem examples

The [shared examples](../test/fixtures/highlight.mjs) cover a component and slot, a loop over a nested path, both HTML quoting conventions for state, comparison operators, interpolation, a comment and an unfinished tag. They also include ordinary data attributes such as `data-stateful` and `data-show-more`. These attributes must never acquire Kiem directive scopes.

| Source | VS Code | Documentation and playground |
| --- | --- | --- |
| `<Card>`, `<slot />` | Separate component and slot scopes | `tag` for both, as for HTML |
| `item of blog.posts` | Variable, loop keyword and separate path segments | Two bindings surrounding a keyword |
| `{{ item.title }}` | Embedded punctuation, variable and property | One binding preserving the spaces and braces |
| `data-state` | Quoted property names, booleans and numbers | Keys use `attr`, including the original quotes or entities. Values keep their literal spelling |
| `data-show` | Variable, operator and literal scopes | Binding, operator and literal tokens, including `&lt;=` |
| Comments and partial edits | The HTML grammar carries context across lines | The display lexer rescans each example and preserves unfinished text |

The [TextMate grammar](../packages/vscode/syntaxes/kiem.tmLanguage.json) is themeable and delegates ordinary markup to VS Code. The [display lexer](../src/highlight.ts) returns text fragments for the [documentation renderer](../src/template.ts) and the playground's inert overlay. The compiler owns validation. A highlighted expression can still be invalid.

## Reproduce the checks

```sh
npm ci
npm run build
node --test ./test/grammar.test.mjs ./test/highlight.test.mjs ./test/site.test.mjs
npm run play:test
wc -c apps/playground/public/play.js
gzip -nc apps/playground/public/play.js | wc -c
```

The grammar tests exercise the extension's patterns. For an editor check, paste each source into a fresh `.kiem` file and use **Developer: Inspect Editor Tokens and Scopes**. On 30 December 2026 the examples also passed a local TextMate check with `vscode-textmate` 9.4.1, `vscode-oniguruma` 2.0.1 and the [VS Code HTML grammar](https://github.com/microsoft/vscode/blob/main/extensions/html/syntaxes/html.tmLanguage.json) at Git blob `982690de52df72da8a23739624f7e72d201fb0cb`. The documentation test checks every prefix for lossless tokenization. Both the rendered documentation DOM and the running playground check the original text and meaningful token groups.

## Browser cost

The full offline-capable playground bundle on Linux x64 and Node 24.24.0 changed from 249,339 B at `9eb7f5c` to 250,891 B with loop and state highlighting. With `gzip -n` it changed from 77,740 B to 78,278 B. The increase was 1,552 B uncompressed and 538 B compressed. Both builds used the same lockfile. No new browser dependency is involved. Documentation pages render highlighted HTML at build time.
