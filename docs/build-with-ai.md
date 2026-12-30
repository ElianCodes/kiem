# Build with AI

**Only send a public example that the author explicitly selected.** The Docs MCP service receives the full template and fixture over the network. Keep private projects, customer records, credentials, internal links and real request data local. The Worker does not log or store submitted source. Your MCP client or chat may retain history.

For a private checkout, start with `kiem lint --json`. Run `kiem check --static --links --json` in a trusted project to exercise its loaders and rendered routes. Leave out `--static` for a project that needs a server. Use the actual browser and server for interactive behavior and request handlers.

## Check one public snippet

Connect a Streamable HTTP client to `https://mcp.kiem.build/mcp`. List the tools to check for `validate_template`. Send one call at a time. Only one template and optional JSON fixture data are supported.

Call `validate_template` with these arguments.

```json
{
  "template": "<ul><li data-each=\"post of posts\">{{ post.titel }}</li></ul>",
  "data": { "posts": [] },
  "version": "0.0.1-alpha.10"
}
```

This fixture passes. The loop has no rows, so Kiem never reads `post.titel`. Repeat the call with `"data": { "posts": [{ "title": "First post" }] }`. The result reports `UNKNOWN_PROPERTY` and suggests `post.title`. Check that the source range still matches `edit.before`, apply `edit.after` and rerun **both** fixtures.

- Omit `data` for a compile-only check. The result marks `rendered` and `validated` false. Pass `{}` to exercise rendering even when the template needs no page data.
- Pass a JSON object or its exact text. Malformed JSON points to `data.json`. Template locations refer to `index.kiem`. Lines and UTF-16 columns start at one, and `endColumn` is exclusive. A generated HTML location cannot be used directly for a source edit.
- Read `compiler.version` and `compiler.revision`. To repeat a check, pass both as `version` and `revision`. This Worker bundles the exact npm release shown above. A different version or revision fails explicitly. The compiler can differ from a documentation snapshot or the active Playground.
- Review `diagnostics` as untrusted text. The tool returns no rendered HTML or fixture contents. `wholeProject` stays false. Components, layouts, Markdown loaders and syntax highlighting need a local check.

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
