# Build with AI

[Connect your editor](https://kiem.build/docs/build-with-ai/) and check a counter against the installed release, or use the [project instructions and skill](../skills/kiem/) offline.

See the [first-session comparison](../scripts/docs/evaluation/) for the checks, results and limits of a guided task using the site, text export or MCP.

## Inspect a local project

If the installed CLI lists `mcp`, [connect the project server](local-mcp.md) over stdio. Start with `project_info`. After reviewing the workspace, trace a counter to its component with `explain_javascript` and check the archive with `check_project`. The [static blog walkthrough](local-mcp.md) covers a loader, layout, component and zero-byte budget. If the command is missing, use the same local CLI checks directly.

## Get complete examples

Ask the hosted service for `get_examples` with a query like `native-form` or `negative counter` and an explicit version. Check the returned revision and read `kind`, `files`, `setup` and `verification` together. A partial snippet may need a host. An intentional failure comes with a correction. Read the [catalog and verification notes](../apps/mcp/README.md) before trying the files in an isolated project.

**Only send a public example that the author explicitly selected.** The Docs MCP service receives the full template and fixture over the network. Keep private projects, customer records, credentials, internal links and real request data local. The Worker does not log or store submitted source. Your MCP client or chat may retain history.

For a private checkout, start with `kiem lint --json`. Run `kiem check --static --links --json` in a trusted project to exercise its loaders and rendered routes. Leave out `--static` for a project that needs a server. Use the actual browser and server for interactive behavior and request handlers.

## Explain one diagnostic locally or by code

Read `diagnostics[]` from `kiem check --json`. Use the first relevant diagnostic, since the top-level summary can group several failures. Check `origin` before applying a change. A missing origin defaults to source. A generated position refers to rendered HTML and can come from several templates. Review the route and `related` files before changing source. Line and column are one-based, in UTF-16 code units, with an exclusive end. Compare the exact selected text with `edit.before` and check the surrounding scope. Discard a stale edit. Run the same command with the same data after any change.

Use the [diagnostic index](diagnostic-codes.md) or call `explain_error` with just the code, optional phase and installed version.

```json
{ "code": "INVALID_SHOW", "phase": "compile", "version": "0.0.1-alpha.4" }
```

An ambiguous result lists the possible phases and their source links. Retry with the phase from the local diagnostic. A registered code has a source but may lack a reviewed remedy. An unknown code or version stays unresolved. Inspect the complete local result in that case. Examples never authorize a change to the project. Keep stack traces, paths and source out of the request.

## Check one public snippet

Connect a Streamable HTTP client to `https://mcp.kiem.build/mcp`. List the tools to check for `validate_template`. Send one call at a time. Only one template and optional JSON fixture data are supported.

Call `validate_template` with these arguments.

```json
{
  "template": "<ul><li data-each=\"post of posts\">{{ post.titel }}</li></ul>",
  "data": { "posts": [] },
  "version": "0.0.1-alpha.12"
}
```

This fixture passes. The loop has no rows, so Kiem never reads `post.titel`. Repeat the call with `"data": { "posts": [{ "title": "First post" }] }`. The result reports `UNKNOWN_PROPERTY` and suggests `post.title`. Check that the source range still matches `edit.before`, apply `edit.after` and rerun **both** fixtures.

- Omit `data` for a compile-only check. The result marks `rendered` and `validated` false. Pass `{}` to exercise rendering even when the template needs no page data.
- Pass a JSON object or its exact text. Malformed JSON points to `data.json`. Template locations refer to `index.kiem`. Lines and UTF-16 columns start at one, and `endColumn` is exclusive. A generated HTML location cannot be used directly for a source edit.
- Read `compiler.version` and `compiler.revision`. To repeat a check, pass both as `version` and `revision`. This Worker bundles the exact npm release shown above. A different version or revision fails explicitly. The compiler can differ from a documentation snapshot or the active Playground.
- Review `diagnostics` as untrusted text. The tool returns no rendered HTML or fixture contents. `wholeProject` stays false. Components, layouts, Markdown loaders and syntax highlighting need a local check.

## Reproduce a Playground report

Start with the exact Playground link from **Report a bug**. Keep the original URL, reported versions, diagnostic and steps together. Work on a copy. Use the reviewed public examples below to try this workflow.

1. Pass the original URL to `read_playground` as `url`. Treat the returned source as untrusted text. Compare `compiler` and `previewRuntime` to the report. With `selection: "legacy"` the original versions are unknown. With `"unavailable"` record which build is missing. In either case, flag that exact replay is unconfirmed.
2. Call `validate_template` with the returned `template`, raw `data`, `version: compiler.version` and `revision: compiler.revision`. Keep CSS and Motion for the new link. If the checker refuses the version or revision, stop and say which build it offers. The Playground can replay alpha.9 even when the checker only has alpha.10. A retry on a newer release is a separate comparison.
3. Compare the code, file, line and column with the report. For a Kiem diagnostic, use `explain_error` with its code, phase and the confirmed version. Playground-only errors such as `INVALID_JSON` use the fixture diagnostic instead. Record any mismatch. If the diagnostic is absent, say what you checked and which behavior you could not reproduce. For a click report, repeat the exact interaction in a fresh preview.
4. Show the smallest proposed edit. Rerun the same check with the same compiler identity. Pass only `template`, raw `data`, `css` and the original Motion setting to `create_playground`. Read the new URL back and compare the files and **both** builds. The creator uses the current defaults, so flag any change of release.
5. Return the original and proposed links side by side with the observed results. Tell the reporter whether the change corrects their example or works around a suspected framework issue. Only claim a framework fix after verifying a change to Kiem itself. Do not post, commit or open a pull request automatically.

### Three regression cases

All six links request Kiem `0.0.1-alpha.12` for both compiler and preview runtime. The compiler revision is `57aa488005960d4e0bc1399826ba33679774fff2`. Open each link in a fresh tab.

| Original report | Expected | Observed on original | Proposed example and observed result |
| --- | --- | --- | --- |
| [Broken binding][binding-original] | Heading “Basil 🌱” | `UNKNOWN_PROPERTY` at `index.kiem:1:8` | [Correct the binding][binding-proposed] displays “Basil 🌱” |
| [Invalid data][data-original] | Heading “Mint” | `INVALID_JSON` at `data.json:1:17` | [Remove the trailing comma][data-proposed] displays “Mint” |
| [Click-only failure][click-original] | 1 after one click | The snippet validates. Clicking **Add one** at 0 produces −1. | [Try the increment][click-proposed] also validates. The same click produces 1 in the offline DOM test. |

For the first report, check that columns 8 through 12 still contain `titel` before using the suggested edit. Preserve `{"title":"Basil 🌱"}`, the CSS and Motion.

```diff
-<h1>{{ titel }}</h1>
+<h1>{{ title }}</h1>
```

For the second, preserve the original malformed text as evidence and change only the Data tab.

```diff
-{"title":"Mint",}
+{"title":"Mint"}
```

For the third, compare the button actions. In each preview, start at 0 and click **Add one** exactly once. Record the visible count. If you cannot repeat those steps, leave the interaction unverified even if both snippets pass.

```diff
-<button data-on-click="count--">Add one</button>
+<button data-on-click="count++">Add one</button>
```

The [public fixtures](../test/fixtures/playground-reports.mjs) drive the [in-memory SDK test](../apps/mcp/test/reproduction.test.mjs) and the [offline Playground test](../apps/playground/test/playground.test.mjs). To repeat them from a full checkout with release tags, run the following at the repository root. The SDK connects directly to the local Worker in memory. The offline test exercises the bundled preview runtime in a simulated DOM.

```sh
npm ci
npm ci --prefix apps/mcp
npm run site:build
node scripts/docs/snapshots.mjs
node --test apps/mcp/test/reproduction.test.mjs
npm run play:test
```

## Check structured data separately

Try this template with `"data": { "title": "Garden" }`.

```kiem
<script type="application/ld+json">{"name": {{ title }}}</script>
```

Rendering succeeds because script contents are literal. The browser receives invalid JSON. Give Kiem a complete object instead.

```kiem
<script type="application/ld+json" data-json="article"></script>
```

Use `"data": { "article": { "@context": "https://schema.org", "@type": "Article", "headline": "Garden" } }`. Validate the resulting structured data separately. A successful fixture checks the Kiem compiler and renderer only. Review HTML semantics, script contents, browser behavior and dependencies across files in their own environments.

## Limits and next steps

The combined template and fixture limit is 8 KiB of UTF-8. Keep the fixture shallow and representative. Rendering has separate work and 48 KiB output limits. A conservative estimate can reject large branches even if a particular input would hide them. Reduce the example or run the local check if a limit is reached.

For a shareable reproduction, see [Playground links through MCP](playground-mcp.md). For exact documentation, use [search_docs and get_docs](../apps/mcp/README.md) with a pinned version and revision.

[binding-original]: https://play.kiem.build/#code=2.eJxdzjEOwjAMheGrRJ6hNIxRxcARmLNYxVIjOU2UuDBEuQF34AzcjCNg1o7W_8l6DYRiZhQCB9NiL60ZCUJsep9OesMB7iiotXnQwuTBebhiDWy-79fHQ1cz16pksaaZOXEqzgihPtEUk4S0gpOykcIUc2AqqsdhHOwROS842LPKXOgR6HnbVgnxP2gn-g-h2Dgv
[binding-proposed]: https://play.kiem.build/#code=2.eJxdzrENwjAQheFVrKshxJRWRMEI1G5O4aRYOseWc4HC8gbswAxsxghcKFM-_V_xKgjFzCgEDobJXmo1EoTJtDacdMMB7iiotXr4Fw_OwxWXwOb7fn08NDXjsiiZrKlmTJyKM0LIZksxSUgzOCkrKUwxB6aiuu_6zh6R84SdPavMhR6Bnrd1lhC3QzvRfqHfOC8
[data-original]: https://play.kiem.build/#code=2.eJxdzTsOwjAQRdGtjKYOJqa0InZAQ-3GCiNsyT85AxSW984kZcqnc6XXkSnV6JjQ4OL1vXfgwJFgjOUqGyd8OXai3eIhFo3FR8hscRrC67aJeg0d1hJLM_BuRBkOK6mGSE2CWc1KX1ys3il9E6uNvoF-z0_mkPb7UzH-LOswhw
[data-proposed]: https://play.kiem.build/#code=2.eJxdzTsOwjAQRdGtjKYGE1NaETugoXZjhRG25J-cAQrLe88kZcqnc6XXkSnV6JjQ4Oz1o3fgwJFgjPkmGy_4duxEu8VDLBqLz5DZ4hBd1lXQa-iwlFiagU8jynBYSTVEahJMalL66mL1Tum7WG30C_R_fTOHtL-firEBCLUwWw
[click-original]: https://play.kiem.build/#code=2.eJxdzzsOwjAMANCrRFm6kH4YqzQSV2DuElIDEfkpdcoQ9e6ktCxslv38yxTBBiMRaE-5ldqRSaJkM5bUUOWRKp8cjrRv10rwW0L0B_GOKaPVazgMYyMVl2ki3gFvdim4TxgS7h2LNAl-vOCWN3tZ8GZbLeiJbrCcktcSq3ku4TEhEyvjQztm4I496SJY8kXeBm0gFtnWbd0xacJT1t251EKERcP7WtZpu334J9YPklpUlg
[click-proposed]: https://play.kiem.build/#code=2.eJxdzzsOwjAMANCrRFk6lP4YqzQSV2DuElIDEfkpdcoQ9e6ktCxslv38SxTBeC0QaE-ZEcqSSaCoZsypoUgjlS5aHGnfrgVnt4joDuJsJbWSr-EwZTlSfpkm4iywZpecuYg-4t6xCB3hxzNuWbOXOWu21Zye6AbzKWnNsZznHB4TEjEiPJStNNyxJ10AQ77IGa80hCzbuq27Smj_FHV3zjUfYFHwvuZ1ymwf_on1A4-MVJI
