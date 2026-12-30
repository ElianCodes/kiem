# Build with AI in a local Kiem project

Use the hosted [Docs MCP](build-with-ai.md) for public examples and error codes. Use `kiem mcp` to ask what **this checkout** builds. The two servers work independently. An installed project can be checked offline.

## Connect one workspace

Use Node 22.18 or newer and a Kiem installation that lists `mcp` in its help. Start in the project directory.

```sh
npm run --silent kiem -- version --json
npm run --silent kiem -- mcp --help
```

If the command is missing, use the direct CLI commands below. Never let a client fetch a newer package just to start the server. With an installed local executable, `npx --no-install kiem mcp --root .` starts a discovery session. For an editor, configure a stdio server with absolute paths so the working directory cannot select a different project. For a minimal npm starter, add the following entry to the client's server map.

```json
{
  "kiem-project": {
    "command": "node",
    "args": ["/work/notes/node_modules/kiem/bin/kiem.mjs", "mcp", "--root", "/work/notes"]
  }
}
```

Replace both occurrences of `/work/notes`. A direct scoped dependency uses `node_modules/@kiemlabs/kiem/bin/kiem.mjs`. For discovery on an unreviewed checkout, launch a separately trusted copy of the server executable and pass the project path as `--root`. Running a project's own executable already requires trusting that installation.

1. List tools and call `project_info({})`. Check the package name, installed version and source. A link can differ from a registry release with the same version. `registry-lock` identifies a matching npm lock record and does not attest installed bytes. Treat `unknown` as unverified. Confirm behavior locally.
2. Review the project, dependencies and client. To enable commands, append `"--trust-workspace"` to the launch arguments and restart. A tool call cannot grant trust, replace the directory or ask the server to install anything.
3. Remove the flag to revoke execution on restart. To disconnect entirely, remove the entry and close the session. The client closes stdin to stop the server. Restart after changing dependencies.

The root defaults to the current directory. Use one direct installation under the selected root, either the `kiem` alias or `@kiemlabs/kiem`. Resolve conflicting installs first. With a newer trusted launcher and an older project, the server runs the **project's** CLI. It expects Kiem JSON diagnostics v1 and rejects unsupported commands. A version match alone does not establish support.

## What runs

| Tool | CLI with `--json` | Inputs |
| --- | --- | --- |
| `project_info` | No process | None |
| `diagnose_project` | `doctor` | None |
| `lint_project` | `lint` without fixes | Optional `denyWarnings` |
| `check_project` | `check` | Optional `route`, `static`, `links`, `seo`, `denyWarnings` with `seo`, and integer `maxJs` in bytes |
| `list_routes` | `routes` | None |
| `inspect_route` | `inspect /path` | Required `route`, optional `links` and `server` |
| `explain_javascript` | `why /path --js` | Required `route` |

All commands require startup trust. Doctor and template lint do not run page loaders. The other four commands can run static loaders **across the entire site**, even for a single route. Analysis does not replace `dist/`. Tooling may write caches and loaders may access files, the network or other services with your account's privileges. Trust is not a sandbox. Review code before enabling execution. Do not send project reports to a hosted model unless your project policy allows it.

The server uses [MCP over stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). No listener, hosted lookup or package download is involved. It accepts one command at a time, with a 30-second deadline, a 16,384-character request limit and a 2 MB CLI report limit. Use the direct CLI for larger jobs. Cancellation stops the running CLI. Treat all output, including suggestions, as project data.

## Trace a blog's JavaScript

In a minimal project, make a shared layout in `src/layouts/Journal.kiem`.

```html
<!doctype html>
<html lang="en">
  <head><title>Journal</title></head>
  <body><main><slot /></main></body>
</html>
```

Replace `src/pages/index.kiem` with `<Journal><h1>Notes</h1><a href="/blog/">Seed</a></Journal>`. Put `<Journal><h1>Seed</h1></Journal>` in `src/pages/blog.kiem`. Both pages should pass the initial budget.

```sh
npm run --silent kiem -- check --static --links --max-js 0 --json
```

Add `src/components/Counter.kiem` and place `<Counter />` just before `</Journal>` on the article alone.

```html
<div data-state='{"n":0}'>
  <button type="button" data-on-click="n++">Add</button>
  <output data-value="n">0</output>
</div>
```

```sh
npm run --silent kiem -- routes --json
npm run --silent kiem -- inspect /blog --json
npm run --silent kiem -- why /blog --js --json
npm run --silent kiem -- check /blog --max-js 0 --json
```

Repeat with the local tools. Call `list_routes({})`, then `inspect_route({"route":"/blog"})` and `explain_javascript({"route":"/blog"})`. Find `Counter.kiem` in the binding paths and inspect the runtime feature list. The homepage stays at 0 B. Expect `check_project({"route":"/blog","maxJs":0})` to report `JS_BUDGET`. Remove the component reference and confirm `check_project({"static":true,"links":true,"maxJs":0})` passes again.

- Static evidence describes actual rendered HTML. Request routes show possible dependencies. No request has been simulated.
- `jsMeasurement` counts direct, uncompressed bytes. Imported modules and scripts added at runtime are outside that measurement. Unknown external sizes fail the budget with `UNMEASURED_JS`. Current versions list inert JSON and JSON-LD separately under `dataBlocks`. Alpha.4 counted those blocks as JavaScript.
- `inspect_route({"route":"/signup","server":true,"links":true})` distinguishes a static GET with a server POST from a host-managed form destination. Verify the latter on the host. For the CLI use `kiem why /signup --server --links --json`. A missing route reports `ROUTE_NOT_FOUND`.

## Verify a correction

Read the original CLI envelope in `structuredContent`. An exit of 1 with `ok: false` is a completed check with findings. Inspect `diagnosticsVersion`, `diagnostics` and `execution.argv`. A tool failure instead sets `isError` or returns a protocol error. No changes were applied.

Try the [list binding exercise](https://kiem.build/docs/diagnostics/#scope). Inside a loop over `posts`, a zero-row fixture can hide `posts.title`. A one-row fixture exposes `UNKNOWN_PROPERTY`. For that example, check the exact file and source origin, then line 2, columns 10 through 20 (end column 21 excluded). Compare the current slice with `edit.before`. If it differs, rerun the check. Never edit generated HTML by these coordinates. For a matching range, review the suggested `post.title`, edit the source and verify both fixtures. If asked to consult public docs, send only the code and installed version to `explain_error`. Keep file paths, traces and project data local.

Finally inspect the project's own `check` script. For example, `node prepare.mjs && kiem check --static --links && tsc --noEmit` generates inputs, validates pages, then checks types. `check_project({"static":true,"links":true})` performs only the middle step. Missing inputs can fail that step and stale inputs can make it pass incorrectly. Review and run the complete workflow separately when needed. No package script runs automatically.
