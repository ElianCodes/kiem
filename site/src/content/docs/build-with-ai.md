# Build with AI

Ask an agent to add a warning when a counter drops below zero. Check the answer against the Kiem version in your project, then test the page with and without JavaScript.

## [Find the installed version](#version)

Start in a trusted, installed project. Read the scripts in `package.json` before running them.

```shell Project root
npm run --silent kiem -- version --json
```

Use the exact `version` from that result. The dependency named `kiem` often points to `@kiemlabs/kiem` through an npm alias. In `doctor --json`, `version` identifies Kiem and `runtime.version` identifies Node, Bun or Deno. A linked checkout can differ from a published package with the same version. Compare its source revision and check local behavior before relying on an example.

You can start with one instruction in your project's existing `AGENTS.md`.

```text AGENTS.md
Read the installed Kiem version. Use matching docs and keep my files local.
Run this project's checks. Report what you tested in a browser and what you skipped.
```

For a longer workflow, see the [project template](https://github.com/Kiemlabs/kiem/blob/main/templates/agents/AGENTS.md) and [optional Kiem skill](https://github.com/Kiemlabs/kiem/tree/main/skills/kiem). Both work [offline](#offline).

## [Connect to Docs MCP](#connect)

Choose one client below. The public server uses Streamable HTTP at `https://mcp.kiem.build/mcp`. It needs no API key. Merge just the `kiem-docs` entry with any existing configuration. If that name is already in use, inspect it first. Review any connection or trust prompt yourself.

The server receives the arguments your client sends. Use public search terms with `search_docs`, section IDs with `get_docs`, example names with `get_examples` and diagnostic codes with `explain_error`. Keep file paths, project source and logs on your machine. The optional `read_playground`, `create_playground` and `validate_template` tools transmit the entire shared example or snippet. Only use them for [explicitly selected public examples](https://github.com/Kiemlabs/kiem/blob/main/docs/build-with-ai.md).

The hosted server cannot open your checkout or run your build. If the installed CLI lists `kiem mcp`, you can [configure a separate local server](https://github.com/Kiemlabs/kiem/blob/main/docs/local-mcp.md) for project checks. A coding agent with terminal access can run local commands. Review your client's own data settings before sharing any output.

### Cursor

```json .cursor/mcp.json
{
  "mcpServers": {
    "kiem-docs": { "url": "https://mcp.kiem.build/mcp" }
  }
}
```

Open the project's [MCP settings](https://cursor.com/docs/context/mcp) and inspect the tools for `kiem-docs`. To disconnect, delete just this entry from `mcpServers` and reload the project.

### Claude Code

```json .mcp.json
{
  "mcpServers": {
    "kiem-docs": { "type": "http", "url": "https://mcp.kiem.build/mcp" }
  }
}
```

Start Claude Code in this directory. Review the [project server](https://code.claude.com/docs/en/mcp), open `/mcp` to see its tools and use `claude mcp get kiem-docs` to check the connection. Remove this entry from `mcpServers` and restart to disconnect.

### VS Code

```json .vscode/mcp.json
{
  "servers": {
    "kiem-docs": { "type": "http", "url": "https://mcp.kiem.build/mcp" }
  }
}
```

This is the [editor-managed format](https://code.visualstudio.com/docs/agents/reference/mcp-configuration). Start the server from the configuration file and check the tools available in your chat session. If the session uses a different host, check which configuration it reads. To remove the server, stop it and delete its entry from `servers`.

### Codex

```toml .codex/config.toml
[mcp_servers.kiem-docs]
url = "https://mcp.kiem.build/mcp"
```

Codex uses [project configuration](https://developers.openai.com/codex/mcp/) in trusted projects. Start a session in this project and inspect `/mcp`. To remove the connection, delete only this table and reopen the session.

## [Ask for a counter](#counter)

With the server connected, confirm that the tool list includes `search_docs` and `get_docs`. Try this in a minimal project with an unchanged homepage.

> Add a water counter at /water/. Start at zero and show a warning below zero. Look up data-show for the exact installed Kiem release. Tell me the section and source revision before editing. Keep the homepage at zero bytes of JavaScript.

Here is the lookup for an installation of `0.0.1-alpha.10`. For another release, change the version in both calls and use the revision returned by the first call.

```json search_docs
{ "query": "data-show", "version": "0.0.1-alpha.10", "limit": 1 }
```

```json get_docs
{
  "topic": "state#visibility",
  "version": "0.0.1-alpha.10",
  "revision": "c24d6c44551d707934d12e8dbbe24618fb3a25f2"
}
```

Check that both replies agree on `version` and `revision`. Follow the returned `source` link for that commit. The [live visibility article](/docs/state/#visibility) may have changed. The warning uses `data-show` because its value changes after a click. A render-time `data-if` would leave a false branch out of the page.

```kiem src/pages/water.kiem
<main data-state='{"drops":0}'>
  <h1>Water balance</h1>
  <output data-value="drops" aria-label="Drops">0</output>
  <div role="status">
    <p data-show="drops < 0">Too dry. Add water.</p>
  </div>
  <button type="button" data-on-click="drops--">Drain</button>
  <button type="button" data-on-click="drops++">Add water</button>
</main>
```

## [Verify the result](#verify)

Run the project's own preparation, type checks and build if it defines them. A direct Kiem check can miss generated inputs or extra checks in the project's `check` script.

```shell Project root
npm run --silent kiem -- check --json
npm run kiem -- check / --static --max-js 0
npm run kiem -- why /water --js
npm run dev
```

Expect no diagnostics, a static homepage at 0 B and a [JavaScript explanation](/docs/cli/#why) for the water page. Inspect the built HTML with scripts disabled. The count should be 0 and the warning hidden. Enable scripts, open `/water/`, choose **Drain** and check for −1 and a visible warning. Choose **Add water** to return to 0 and hide it. A successful build alone cannot verify clicks.

## [Work without a connection](#offline)

If DNS fails or the client cannot use Streamable HTTP, skip MCP. Save the directory and full Markdown reference while online. Choose new filenames so you keep any earlier copies.

```shell Download the current exports
curl -fS https://kiem.build/llms.txt -o kiem-index.txt
curl -fS https://kiem.build/llms-full.txt -o kiem-reference.txt
```

Both files identify their source revision at the top. A development export can differ from a release.

With no network, compare the cached revision or use the installed CLI's `--help` and examples in your checkout. Save the water page above and repeat the same local tests. If the server reports `unsupported_version` or `revision_mismatch`, keep the requested version, report the gap and check any proposed syntax locally. Never silently substitute `main` or the latest release.
