# Diagnostics

Trace a failure to the right file, fix a list binding and verify the change in your terminal or a coding agent.

## [Give the page one post](#loader)

In a generated project, create this loader and the page below. Keep at least one post in the list so Kiem renders the loop body.

```ts src/pages/blog.page.ts
export function load() {
  return { posts: [{ title: 'Sow basil' }] }
}
```

## [Find the wrong binding](#scope)

The second line deliberately reads a `title` from the whole list. Run `npm run kiem -- check`. The terminal points to line 2, column 10 and underlines `posts.title`. The error code is `UNKNOWN_PROPERTY`.

```kiem src/pages/blog.kiem
<article data-each="post of posts">
  <h2>{{ posts.title }}</h2>
</article>
```

> The loop calls each item `post`. Change `posts.title` to `post.title` and run the check again. To inspect the failure as JSON, run the next command before making the change.

## [Read diagnostics in CI or an agent](#json)

Parse `stdout` as one JSON object, even when the check exits with status `1`. Verify that `diagnosticsVersion` is `1` and read every entry in `diagnostics`. Use `code` and `phase` to classify errors. A successful check exits with `0` and returns an empty `diagnostics` array.

```shell Terminal
npm run --silent kiem -- check --json
```

> Import the `Diagnostic` and `DiagnosticReport` types from `kiem/types`. The package includes `kiem/diagnostics.schema.json` for other tools. Use `file` and `route` to find the failing page. Follow `related` locations to see where a value came from or where a tag opened. Here the related file is the page loader.

## [Verify a suggested edit](#edit)

Lines and columns start at 1. Columns count UTF-16 code units. The end position is exclusive. For a single line, use `line.slice(column - 1, endColumn - 1)`. In this example `line.slice(9, 20)` should return `posts.title`.

```json Selected fields from diagnostics[0]
{
  "code": "UNKNOWN_PROPERTY",
  "phase": "render",
  "origin": "source",
  "file": "src/pages/blog.kiem",
  "line": 2, "column": 10, "endColumn": 21,
  "edit": { "before": "posts.title", "after": "post.title" }
}
```

> Only apply an edit when `origin` is `source` and `edit` is present. Reopen the file and compare the exact range with `edit.before`. If it matches, replace just that range with `edit.after`. If it differs, skip the edit. Recheck before acting on another diagnostic.

## [Trace generated output](#origin)

When `origin` is `generated`, the position describes output such as rendered HTML. Look up the route and its components, fix the template or loader and rebuild. Changes in `dist` disappear on the next build.

```shell Terminal
npm run kiem -- inspect /blog
```

## [Inspect a development error](#dev)

While the binding is still broken, start `npm run dev` and open `/blog/` to see the failing line in your browser. A client can request JSON for the same failure. Use the port printed by the dev server.

```shell Terminal
curl -H 'Accept: application/json' http://localhost:5173/blog/
```

> A Kiem development error returns HTTP 500. Read diagnostics even on this status.
