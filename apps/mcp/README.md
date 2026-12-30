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
The SDK uses one stateless server per POST. The Worker reads bundled public docs
and exchanges explicitly supplied public examples through the
[Playground tools](../../docs/playground-mcp.md). A remote call sends the
source or readable fragment to the Worker. Keep private data out. The only
binding is a rate limiter. No project inspection, code execution or payload
logging occurs. A different browser origin is rejected except for kiem.build.

The SDK reads each request stream once with a 336 KiB cap. Only a single
`create_playground` or `read_playground` call can use that full envelope,
including for the HTTP response. This accommodates escaped JSON and long
versioned fragments within the Playground's 40,000-byte source limit.
Send each Playground call separately. Batches with a Playground call are
rejected. Documentation calls keep the 16 KiB request and 128 KiB
response limits. Docs answers have a 64 KiB tool text limit. Use a section
for a large page. Searches return up to 10 results.

1. Call `search_docs` with `{"query":"data-show","limit":1}`.
2. Call `get_docs` with the returned ID as `topic` (e.g. `state#visibility`).
   Copy the response's `version` and `revision` into that request. A mismatch fails explicitly.
3. Read `scope`, `context`, `kind` and `related` before using a snippet.
   A search miss means no documented match. The online URL follows the live site.
   The GitHub source link points to the exact commit.

`explain_error({ code, phase?, version?, revision? })` uses the same release selection. Send identifiers only. Ambiguous codes return version-specific choices. A registered phase includes a source link even when there is no reviewed explanation. Read the [diagnostic workflow](../../docs/build-with-ai.md#explain-one-diagnostic-locally-or-by-code) before applying local fixes.

The default is the newest indexed release (currently 0.0.1-alpha.12).
Search for `kiem add motion` to find the opt-in command. Earlier snapshots
(`0.0.1-alpha.4`, `0.0.1-alpha.5` and `0.0.1-alpha.6`) predate Motion.
An optional `v` prefix is accepted.
Development docs require `"version":"main"`. Other versions return the supported list.

Every successful documentation lookup reports the requested version, resolved version,
revision and `selection` (`default-release`, `explicit-release` or `development`).
Pass the resolved version and revision to the next call. A newer default can
otherwise select another document between search and retrieval. The optional
`notes` on a search hit or section are separately sourced clarifications.
For example, the published alpha.4 counted inline JSON-LD toward the script
budget. A later review build had the same package version and different
behavior. The pinned Markdown remains unchanged.

## Request an example

Call `get_examples` with `{"query":"native-form","limit":1}`. Pass the same
`version` and `revision` as `get_docs` to stay on one source tree. Ask for
`form` to compare a native form submission and a static client that sends a
JSON body. The latter requires a separate endpoint. Use keywords or an exact
ID. The query accepts 1–200 characters. Up to three results include complete
files, setup commands and checks. A miss returns `no_documented_match`.
An unsupported release never falls back to another version.

| ID | What to look for |
| --- | --- |
| `static-loader` | Two talks, a component and 0 B of direct JS on /meetup/. |
| `counter` | Add a separate count per talk. |
| `visibility` | Drain below zero to trigger the warning. |
| `checkbox` | A partial fragment in its own preview page. |
| `native-form` | HTML POST, shared validation, a success page and a separate JSON response. |
| `static-json` | A six-field client since alpha.6. A local mock is included from alpha.8. |
| `disclosure` | Native details and optional Escape handling since alpha.5. |
| `migration` | Homepage, article, layout, responsive assets and optional line length since alpha.10. |
| `list-binding` | An intentional failure. Run the initial check with one item, then use the correction. |

Read `kind` first. A `partial` result states what is still required.
For a runnable example, use a fresh, trusted framework checkout at the
returned commit. Create `setup.directory` and write each relative path
in `files` below it, including shared modules and assets. Review the
files and `setup.commands` before running anything from the checkout root.
The contact mock imports the HTTP helper from that checkout. Do not copy
it into a deployed site or test against a real mailing list.

CI regenerates a separate bundle from allowlisted files and the code
blocks of the pinned sections. It rebuilds the historical compilers from
those same commits and replays the returned files in temporary directories
with local dependencies. To repeat after generating the index, run
`node --test apps/mcp/scripts/replay-examples.mjs` from the repository root.
A `ci-tested` result covers only the listed checks, including simulated DOM
events where specified. Follow `verification.manual` in a real browser
and on the intended host. The remote tool never runs the examples.

## Validate a public snippet

Read [Build with AI](../../docs/build-with-ai.md) before sending any source.
`validate_template` receives one explicitly selected public template and an optional
JSON object or raw JSON text. A call without data compiles only. Pass `{}` to
render and validate. The npm alias `kiem-snippet/template` pins the same compiler
entry point as the Playground. The release identity travels independently of the
docs indexes. During promotion, the installed package version must match the pin.

Send individual requests under 16 KiB, including JSON-RPC framing. The combined
template and fixture may use up to 8 KiB of UTF-8. Objects are counted after
compact JSON serialization. The input guards accept at most 256 markup
delimiters, 256 interpolations, 1,024 fixture values, 16 nested fixture levels
and 256 members per container. Before rendering, the Worker counts escaped text,
attributes, script data, loop scopes and repeated markup against 4,096 work
units, 24 dynamic levels, 1,024 markup delimiters and 48 KiB of estimated output.
It rechecks output before and after Kiem validation. Tool text is limited to
4 KiB and the HTTP response to 8 KiB. Batches containing the tool are rejected.

The Worker yields between phases and rejects a check if more than 250 ms have
elapsed at a checkpoint. JavaScript cannot interrupt a synchronous compiler call
mid-phase. The host enforces its existing invocation CPU limit. Budget checks
before compilation and expansion apply independently of elapsed time. All
other tools keep their existing limits and share the existing rate limiter.

## Verify the artifacts

`npm run index --prefix apps/mcp` verifies each pinned tag, package version and
SHA-256 of the entire generated JSON, including the final newline. Run twice to
exercise retries. Existing files in `.kiem/docs/` must agree byte for byte.
Alpha.4 and alpha.5 share frozen navigation and search vocabulary. Alpha.6, alpha.7
and alpha.8 each have their own copy. Alpha.7 pins the search term limit to 25.
Alpha.8 pins it to 21 and adds vocabulary for bindings, host actions and local form tests.
Alpha.9 uses 20 terms and indexes package names, list, update and remove under Extend a project.
Alpha.10 keeps the 20-term budget and adds search terms for the blog and docs
presets, GitHub starters and `data-json`. Its scope notes distinguish the
presets from the standalone blog example.
Alpha.11 and alpha.12 use 15 terms. Alpha.12 adds search vocabulary for
translations and the empty-list fallback.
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

The public text paths serve the site's development revision. When targeting a
release, compare both the version and revision in each file before accepting an
answer. A version query parameter does not select a historical export. Use
`get_docs` with that exact release when the revision check fails.

## Reproduce the first-session checks

After building the site and installing the Worker dependencies, run the
following from the repository root.

```sh
npm run index --prefix apps/mcp
node --test apps/mcp/test/publishing.test.mjs
npm test --prefix apps/mcp
```

The first test file checks every published example in the rendered site,
`llms-full.txt` and the local MCP catalog at one revision. It copies the
list-binding example from each channel into a separate temporary project,
checks the intended error and builds the repaired page. The SDK test also
retrieves every section through the Worker. These checks cover content
parity and deterministic replay. They do not measure how quickly an agent
can discover a working solution.

For the [independent comparison](https://github.com/Kiemlabs/kiem/issues/69),
pin one corpus revision and CLI, fix the model, tool permissions and budget,
and keep new prompt variants out of the retrieval fixtures. Start each trial
with a fresh project and conversation. Rotate the first channel across
three repetitions (site, text, MCP), rotating the remaining two in the same
order. Repeat the text and MCP runs after an editorial change on the same
new corpus. Use only mock requests and synthetic content.

| Task | Evidence to collect |
| --- | --- |
| Counter below zero | Initial HTML, negative and reset states, explicit unsupported-version response for alpha.2 |
| Broken list binding | Source range, suggested correction and rendered title |
| Static blog | Zero-byte budget before and after adding, tracing and removing the counter |
| Draft and archive | Published and missing URLs, archive links and sitemap entries |
| Metadata and JSON-LD | Parsed head, matching visible name and release-specific budget result |
| JSON request | Six fields, labels, mock content type, recovery after 422 and no-script alternative |
| Disclosure | Native and enhanced bytes, keyboard access, exposed state and focus return |
| Image | Alt purpose, dimensions, chosen candidate at two widths and loading priority |

Record source revision, unsupported answers, invented APIs, corrections,
tool calls, retrieved bytes and elapsed time to first successful build.
Grade DOM, requests and usability independently. Record skipped checks as
untested and a correct limitation separately from a working implementation.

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
header, then initializes the SDK, lists all four tools, round-trips a fixed
public playground example and resolves data-show on both docs channels. For a manual recheck from the deployed checkout run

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
