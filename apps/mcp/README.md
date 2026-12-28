# Kiem docs MCP · local preview

From a clean full clone with release tags, run these commands at the repository root with Node 24.

```sh
npm ci
npm run site:build
npm ci --prefix apps/mcp
npm test --prefix apps/mcp
npm run dev --prefix apps/mcp
```

Connect a Streamable HTTP client to the local Wrangler origin at `/mcp`.
The SDK uses one stateless server per POST. The Worker reads bundled public docs only.
It has no credentials, bindings, project inspection, query logging or deployment step.
Requests are limited to 16 KiB, answers to 64 KiB of tool text, searches to 10 results.
Use a section for a large page. A different browser origin is rejected except for kiem.build.

1. Call `search_docs` with `{"query":"data-show","limit":1}`.
2. Call `get_docs` with the returned ID as `topic` (e.g. `state#visibility`).
   Copy the response's `version` and `revision` into that request. A mismatch fails explicitly.
3. Read `scope`, `context`, `kind` and `related` before using a snippet.
   A search miss means no documented match. The online URL follows the live site.
   The GitHub source link points to the exact commit.

The default is the newest indexed release (currently 0.0.1-alpha.5).
Use `v0.0.1-alpha.4` or `0.0.1-alpha.4` for the older snapshot.
Development docs require `"version":"main"`. Other versions return the supported list.

## Verify the artifacts

`npm run index --prefix apps/mcp` verifies each pinned tag, package version and
SHA-256 of the entire generated JSON, including the final newline. Run twice to
exercise retries. Existing files in `.kiem/docs/` must agree byte for byte.
The two historical releases share frozen navigation and search vocabulary.
Keep those inputs and hashes fixed. Investigate any drift before adding a release.
For a new published version, verify its tag against the publication commit,
review the generated docs and vocabulary separately, then add its pin and tests.
A new tag alone cannot promote a snapshot.

The site build compares section IDs and links against built HTML before writing
`llms.txt` and `llms-full.txt` to `site/dist/client/`. These describe development
sources at checkout HEAD. Use a clean checkout for revision checks. Serve that
directory and run the following against the static server or a deployed revision.

```sh
node scripts/docs/smoke.mjs http://127.0.0.1:8000 "$(git rev-parse HEAD)"
```

CI bundles with Wrangler in dry-run mode and exercises the bundle through a real
MCP client in Miniflare. Public routing, rate controls, release promotion,
rollback and remote checks are tracked in [#23](https://github.com/Kiemlabs/kiem/issues/23).
