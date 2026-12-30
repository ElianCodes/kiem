# Editor compatibility and component names

## Reproduce the comparison

Run from the repository root after installing the workspace dependencies. Packaging needs `zip` and `unzip`. Use a fresh directory so an earlier extension cannot supply the server.

```sh
npm run vscode:package
work=$(mktemp -d)
version=$(node -p "require('./packages/vscode/package.json').version")
vsix="$PWD/packages/vscode/dist/kiem-$version.vsix"
unzip -q "$vsix" -d "$work/vsix"
node --test test/component-paths.test.mjs test/lsp.test.mjs
KIEM_TEST_SERVER="$work/vsix/extension/server.mjs" node --test test/lsp.test.mjs
```

[The corpus](../test/fixtures/editor-corpus.mjs) copies the [public blog](../examples/blog) into a temporary project and adds [a review page and component](../test/fixtures/editor/src). The project uses the blog's real Markdown, routes and `Journal` layout. The extra page passes a boolean to `NoteCard`, projects a loop binding through a named slot and compares a key in a nested client scope.

The test builds twice and compares the complete HTML of every route byte for byte. It compares CLI formatting with the formatter and server edits and checks a second pass. This fixture deliberately changes binding spacing while preserving literal spaces in prose and `pre`. A separate [formatter suite](../test/format.test.mjs) covers indentation changes that intentionally add line breaks around block elements.

| Example | What the comparison establishes |
| --- | --- |
| `<Notecard />`, `cuont>=2` | Lint and LSP agree on the source span, severity, code, suggestion and replacement. The edits restore the correct case or key. |
| Mismatched closing tag after an emoji | UTF-16 ranges agree across CRLF lines. Formatting returns no edit while invalid. Repair clears the diagnostic. |
| `featured="false"`, `<form data-on-submit="send">` | The caller gets `AMBIGUOUS_FLAG` with the receiving condition, or `UNSUPPORTED_EVENT_DIRECTIVE` on the form. Neither offers an automatic rewrite. |
| `data-modle`, `data-shwo` | Both spellings pass through silently, even inside a literal state scope. Use `data-model` and `data-show` for Kiem behavior. A future warning would need evidence of intent to avoid flagging application attributes such as `data-model-id`, `data-endpoint` or `data-on-ready`. |
| `data-bind-aria-expanded="open"` with only client state | A rendered check reports `UNKNOWN_PROPERTY` and explains the scope. A loader could supply `open`, so source tools leave it alone. |
| `note.titel` in a named slot | With a row, the rendered check suggests `note.title`. With an empty list the expression never runs. Passing that check provides no evidence about the field. |

After the trusted checks, the test adds a file-writing sentinel to the loader. Navigating from `note.title` locates the field in its TypeScript source without executing it. The protocol suite also checks the command guards with a VS Code API stub. The [desktop workflow](../.github/workflows/editor-check.yml) tests the installed package in a real Restricted Mode window for [#54](https://github.com/Kiemlabs/kiem/issues/54).

### Run the packaged desktop check

On Linux with Node 24, Xvfb, `zip` and `unzip`, build the VSIX as above. Use the pinned official desktop release in a disposable directory.

```sh
mkdir "$work/code"
curl -fsSL https://update.code.visualstudio.com/1.106.3/linux-x64/stable -o "$work/code.tar.gz"
tar -xzf "$work/code.tar.gz" --strip-components=1 -C "$work/code"
xvfb-run -a node scripts/editor-desktop.mjs "$work/code"
```

The [driver](../scripts/editor-desktop.mjs) installs the VSIX and a [separate test extension](../test/fixtures/editor-probe.cjs) into fresh directories. It checks the installed client and server bytes against the archive. It launches an ordinary desktop window without extension development or test flags. A loopback debugging connection declines the trust prompt and checks the Restricted Mode indicator. The test extension separately requires `workspace.isTrusted` to stay false.

The probe opens the same blog review page, navigates to the loader field and component, and compares two format-on-save passes with the formatter. It checks the invalid closing tag's range, refuses formatting and waits for undo to clear the error. Both project commands must show their trust warning. Sentinels in the copied project's modules and local CLI must stay untouched. Each run removes its temporary project and profile. With no desktop available, `node scripts/editor-desktop.mjs --prepare-only` checks the fixture and builds the probe without launching VS Code.

### Manual check in a clean VS Code profile

Continue in the same shell with VS Code's `code` command installed.

```sh
cp -R examples/blog "$work/site"
cp -R test/fixtures/editor/src/. "$work/site/src/"
printf '\nimport fs from "node:fs"\nfs.writeFileSync("%s/loader-ran", "ran")\n' "$work" >> "$work/site/src/pages/review.page.ts"
code --user-data-dir "$work/data" --extensions-dir "$work/extensions" --install-extension "$vsix"
code --user-data-dir "$work/data" --extensions-dir "$work/extensions" --new-window "$work/site" "$work/site/src/pages/review.kiem"
```

1. Decline workspace trust. Confirm Restricted Mode and that **Kiem: Check Project** and **Kiem: Why This Route** are unavailable.
2. Use Go to Definition on `title` in `note.title` and on `NoteCard`. Verify the loader field and the component file. Format the document twice. Check the named slot, inline spaces, `pre` text and `count>=2`.
3. Change the closing `</main>` to `</aside>`. Confirm the error, try formatting and undo the invalid edit. The error should clear. In the shell, `test ! -e "$work/loader-ran"` should succeed.

## Component paths

**Decision for [#70](https://github.com/Kiemlabs/kiem/issues/70)** — Keep flat, case-sensitive lookup. Defer nested discovery. Names that describe the feature already work across the scaffolder, editor, dev server and production build. Moving a file into a folder would otherwise introduce another source of ambiguous names, and a case-insensitive conflict policy could reject valid flat projects.

Use one PascalCase name per component or layout, starting with a capital ASCII letter and continuing with letters or digits. Discovery also accepts underscores, but `kiem make` uses the narrower convention. For example, move `src/components/blog/Card.kiem` to `src/components/BlogCard.kiem`, update both opening and closing tags to `BlogCard`, and run `kiem check`. Use `ShopCard` for a second feature and `CardLayout` for the layout.

| Situation | Current behavior | Nested basename alternative considered |
| --- | --- | --- |
| `src/components/Card.kiem` | `<Card />` resolves. | Same. |
| Only `src/components/blog/Card.kiem` | Discovery reports `INVALID_COMPONENT_NAME` on the file. The editor does not index it, so a caller gets `UNKNOWN_COMPONENT`. | Resolve `<Card />` to the unique basename. |
| Add `src/components/shop/Card.kiem` | Each nested file fails separately. | Reject the entire group and report both paths. No first match. |
| Flat component and `src/layouts/Card.kiem` | Discovery reports `DUPLICATE_COMPONENT` on the layout with `src/components/Card.kiem` as a related location. The editor's partial index retains the component. | Reject the shared name across both directories, including nested files. |
| `Card` versus `CARD` | Tag spelling is exact. Avoid case-only file differences for portability. | Keep exact tag spelling, reject case-folded filename collisions and list all paths in lexical order. |
| Move or rename | A new basename requires updating callers. Moving below the root makes the file invalid. | A directory move preserves a unique basename. A rename removes the old definition and requires updating callers. |

[Path tests](../test/component-paths.test.mjs) exercise real discovery and the editor in both file creation orders. A test-only comparison uses path strings to check the alternative in reversed order, including case-only paths on filesystems that cannot store both. No nested resolver ships. Any future implementation should extend [#54](https://github.com/Kiemlabs/kiem/issues/54) to replay the same create, move, rename and collision cases through the CLI, packaged editor, live dev watcher and production build before changing the lookup rule.
