# Kiem docs MCP · operations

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
The only binding is a rate limiter. No project inspection or payload logging.
Requests are limited to 16 KiB, answers to 64 KiB of tool text, searches to 10 results.
The HTTP response cap is 128 KiB. Use a section for a large page. A different browser origin is rejected except for kiem.build.

1. Call `search_docs` with `{"query":"data-show","limit":1}`.
2. Call `get_docs` with the returned ID as `topic` (e.g. `state#visibility`).
   Copy the response's `version` and `revision` into that request. A mismatch fails explicitly.
3. Read `scope`, `context`, `kind` and `related` before using a snippet.
   A search miss means no documented match. The online URL follows the live site.
   The GitHub source link points to the exact commit.

The default is the newest indexed release (currently 0.0.1-alpha.9).
Search for `kiem add motion` to find the opt-in command. Earlier snapshots
(`0.0.1-alpha.4`, `0.0.1-alpha.5` and `0.0.1-alpha.6`) predate Motion.
An optional `v` prefix is accepted.
Development docs require `"version":"main"`. Other versions return the supported list.

## Verify the artifacts

`npm run index --prefix apps/mcp` verifies each pinned tag, package version and
SHA-256 of the entire generated JSON, including the final newline. Run twice to
exercise retries. Existing files in `.kiem/docs/` must agree byte for byte.
Alpha.4 and alpha.5 share frozen navigation and search vocabulary. Alpha.6, alpha.7
and alpha.8 each have their own copy. Alpha.7 pins the search term limit to 25.
Alpha.8 pins it to 21 and adds vocabulary for bindings, host actions and local form tests.
Alpha.9 keeps 21 terms and indexes package names, list, update and remove under Extend a project.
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

## Publish and verify

The **Docs MCP** workflow owns the separate `kiem-docs-mcp` Worker. Pull requests
exercise a Wrangler dry run, the exact bundle with bundling disabled, and SDK
calls against Miniflare. Run `npm run dry-run --prefix apps/mcp` to rehearse both
build steps locally. Local dev disables route-based origin inference so that
Wrangler keeps the loopback host when testing over HTTP.

On a push to main or a manual run on main in Kiemlabs/kiem, the workflow
also checks each pinned release on GitHub and both exact npm versions.
The development index follows the tested commit. A release only changes when
its reviewed pin changes. No floating tag or automatic release promotion.
The same artifact contains both channels for atomic rollback. The Cloudflare
job receives only the tested bundle, config and revision. It compares the
digest with the build job, repeats the dry run and rejects a superseded main
before deploying. The site and playground have independent jobs and targets.

The maintainer of the Kiemlabs Cloudflare environment owns the kiem.build zone.
Before first deployment check that mcp.kiem.build is available and the deployment
token can manage this Worker and its custom domain. Resolve any existing record
with the zone owner. Never replace another service. The route in wrangler.jsonc
is the only intended binding. Cloudflare provisions DNS and TLS on deployment.

After deployment the smoke job checks DNS, negotiated HTTPS and the revision
header, then initializes the SDK, lists both tools and resolves data-show on
both channels. For a manual recheck from the deployed checkout run

```sh
npm run smoke --prefix apps/mcp -- "$(git rev-parse HEAD)"
```

## Observe and recover

Use the Worker Metrics dashboard for aggregate response status counts (403,
413, 429, 503) and runtime failures by version. A tool-level error can use
HTTP 200 and is outside these counts. Compare the deployment message to the
`X-Kiem-Revision` header. Keep invocation logs and traces disabled. Never log
query text, submissions, headers or client addresses. Rate limiting uses
the edge-provided client IP as a transient key, 120 POSTs per minute per
location. Shared networks share a bucket. The limit is approximate. Retry a
429 after 60 seconds. A missing limiter fails closed with 503.

- Failed verification leaves the previous deployment intact. Check tag, package
  publication and snapshot digest. Fix the source or wait for publication,
  then start a **new full run** of Docs MCP on current main.
- A failed remote smoke may follow a successful publish. Check DNS and TLS
  before deciding to revert. Record the last working Cloudflare version ID
  and corresponding commit. From apps/mcp run
  `npx --no-install wrangler rollback <version-id> --config wrangler.jsonc`
  with deployment access. This restores code and bundled snapshots together.
  Check the domain separately, then repeat the smoke from that version's
  checkout. Revert the faulty change in Git before the next deployment.

Track first live verification in [#23](https://github.com/Kiemlabs/kiem/issues/23).
