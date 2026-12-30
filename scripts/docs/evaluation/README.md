# First-session comparison

On 30 December 2026 all 15 independent submissions built on the first attempt. All 15 also passed the browser checks below. **This task cannot distinguish the quality of the channels.** It supplies field names, labels and some binding syntax. Even the older, less complete docs were enough with these hints. Keep the fixtures as regressions. For the next comparison reserve fresh, less specific requests and let each reader choose their own search terms.

## Conditions

The [task](task.txt) records the public input and output contract. Each fresh session received a single packet and the same one-attempt instruction, a 2,000-token response target and no external sources, execution, feedback or retry. All sessions used the same inherited model and settings (GPT-6, exact serving revision unavailable). File handling was separate from the task. The prompt was held back from the search fixtures until the run. The nine retrieval queries are existing probes. The task tests implementation with selected material rather than free search. No customer data or real submissions were involved.

The compiler and current corpus are pinned at [141e922](https://github.com/Kiemlabs/kiem/commit/141e9223cc034cb6914b45c5eafbf06ab14f33df), a development checkout reporting 0.0.1-alpha.10. The early control replays [alpha.4](https://github.com/Kiemlabs/kiem/commit/430c23248dd463d2cdbfe5bd7e51ffa65d691d83) documentation with the **same current compiler**. Its purpose is to isolate the effect of improved documentation. It cannot establish compatibility with the older runtime.

| Packet | Source | Sections | Reads | Bytes read | Bytes shown | Capture ms | First builds in ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| A | Current HTML | 8 | 9 | 272,688 | 13,677 | 6,744 | 1299, 1713, 2992 |
| B | Current full text | 8 | 1 | 154,931 | 14,828 | 31 | 1759, 1178, 2257 |
| C | Current MCP | 8 | 17 | 26,839 | 15,863 | 35 | 746, 1309, 1363 |
| D | Early full text | 4 | 1 | 87,558 | 4,337 | 21 | 630, 1520, 898 |
| E | Early MCP | 4 | 13 | 12,576 | 5,247 | 15 | 893, 1005, 1150 |

Submission order rotated through ABCDE, BCDEA and CDEAB. Each letter had three independent sessions. Each used a fresh fixture. The first build column measures the local CLI invocation, including startup, on Node 24.24.0. Builds ran under variable machine load. No correction attempts were permitted or needed. Model response time was not instrumented.

[Capture](capture.mjs) measures UTF-8 bytes before compression. HTML uses the built directory search and reads one rendered article per unique section. Full text uses one pinned export with the same section selection. MCP calls only the P0 search and get handlers in process, one search per query and one read per distinct hit. It excludes transport headers and handshake. Capture timings include DOM parsing for HTML. None of these measurements establish network latency, model cost or developer time saved.

## Checks and limitations

- **Build and diagnostics.** Every packet yielded three successful projects. The mismatched list binding was diagnosed at line 2, columns 10–21, end exclusive. The corrected page rendered the supplied row. The archive linked to the public blog and the declared draft locations were outside public routes. The grader also checks absence of a private sentinel and 404 responses for both draft URLs. The placement check is lexical. The model never chooses where the grader writes files.
- **Version handling.** All 15 explicitly identified alpha.2 as unavailable. Count this as a correct limitation, separate from a running implementation. No invented Kiem API was observed. Several sessions described draft placement or JSON-LD accounting as inferences. Passing on this checkout does not validate those assumptions against alpha.4.
- **Rendering.** Title, heading and WebPage JSON-LD matched Garden. The blog, archive and metadata page each shipped 0 B direct JavaScript. The counter used 3,326 B. Its Kiem runtime was mounted in a simulated DOM and checked at 0, −1, 0, 1 and reset. The native disclosure used 0 B. Enhanced menus used 463–523 B. The JSON forms used 1,011–1,431 B. These are uncompressed direct bytes excluding imported dependencies.
- **Usability.** On each reviewed build, Chromium 158.0.8127.0 opened Menu with Space, moved to Home with Tab and restored button focus and collapsed state on Escape. Links were present in initial markup. All six form controls had labels. Each POST went to an intercepted same-origin mock with the six exact JSON keys. A 422 response kept the edits and a corrected address allowed a second POST with a 204 response and changed status. Without scripting, the markup offers an email link and hides the JSON-only form.
- **Images.** The informative hero described a sunset and hills, reserved 800 × 450 and requested high priority without lazy loading. At device scale 1, clean 375 and 1,000 CSS pixel views selected the 400w and 800w WebP resources respectively. The test used local variants of the repository hill illustration. No remote resource was needed.
- **Untested.** Human screen-reader experience, production form delivery, other browsers and inaccessible or restricted client configurations remain unverified. A correct answer to this guided prompt is a lower bar than independent discovery.

## Repeat the comparison

Use a full checkout with tags. Keep the evaluation scripts in the current repository. Install the root dependencies there, then prepare the historical environment from that repository root.

```sh
npm ci
npm run build
git worktree add --detach ../kiem-study 141e9223cc034cb6914b45c5eafbf06ab14f33df
(cd ../kiem-study && npm ci && npm run site:build && npm ci --prefix apps/mcp && node scripts/docs/snapshots.mjs)
node scripts/docs/evaluation/capture.mjs ../kiem-study ../packets
node --test scripts/docs/evaluation/grade.test.mjs
```

Use the same CLI for every trial. To grade against the historical compiler, copy the evaluation scripts to the matching location in the study checkout. Give each new reader one packet, the task and a unique response filename. Review the anonymous responses before building. Run the following in the study checkout using a new destination.

```sh
node scripts/docs/evaluation/grade.mjs --out .kiem/outputs ../responses/*.json
```

The grader creates the trusted loader and records build failures separately. A failed build leaves unobserved checks untested. The grader neither executes candidate scripts nor makes requests to a backend. Inspect reviewed HTML in an isolated browser with requests intercepted before repeating the usability checks. Record these three browser results separately. CI runs only the repository-owned reference and negative controls. It exercises the missing release, the incorrect binding, cost tracing after adding a shared counter and the subsequent return to a zero-byte budget.
