# Upgrading an existing Kiem site to alpha.11

**30 December 2026 · [Release evidence for #55](https://github.com/Kiemlabs/kiem/issues/55)**

Both generated sites kept their source, public files, static route and JavaScript budget when the pinned `kiem` alias changed from `0.0.1-alpha.10` to `0.0.1-alpha.11`. The built HTML changed only in the framework version inside the generator tag. No source migration was needed for either starter.

## Evidence and limits

The baseline used the [alpha.10 release tag](https://github.com/Kiemlabs/kiem/commit/c24d6c44551d707934d12e8dbbe24618fb3a25f2). Repacked `create-kiem` and `@kiemlabs/kiem` matched the published SHA-512 integrity values from npm's cached registry metadata. The [alpha.11 proposal](https://github.com/Kiemlabs/kiem/commit/50e8d15e486f9c779f4d19b353be50397378d315) and [merged release](https://github.com/Kiemlabs/kiem/commit/1fd61c10707d86d85b768e5bea5778032370f1fb) have the same [parent](https://github.com/Kiemlabs/kiem/commit/6a12b2e2e9af2f86584066607303b66aa89e6142) and Git tree `65840fbf0421788fbe52b38baebbc9199345192a`. The candidate here came from packing the proposal locally. All eight versioned npm archives matched the reviewed SHA-512 digests on 30 December 2026. See the [release workflow](https://github.com/Kiemlabs/kiem/actions/runs/52768100233) for hosted checks and tag promotion.

The [upgrade check](../scripts/compatibility/upgrade.mjs) starts a loopback npm registry. It runs the published installer for each template, installs the generated manifest, then runs `npm install --save-dev --save-exact` in the same project with the new alias. It verifies the framework integrity recorded in both lockfiles and runs the installed CLI on each side.

| Existing starter | Route | Direct JS, alpha.10 → alpha.11 | Budget | Built files |
| --- | --- | ---: | ---: | --- |
| Minimal | Static `/` | 0 → 0 B | 0 B | `index.html` |
| Demo | Static `/` | 2,359 → 2,359 B | 3,000 B | `index.html`, `style.css`, `_kiem/client-66be16c46519.js` |

Both `check --static --links` runs included the indicated budget and returned empty diagnostics on each version. The runner compares complete build route reports, the measurement definition and all files under `dist/client` after replacing the two verified generator version values in the report and HTML. It also introduces a temporary unknown component on line 2. Both versions exit 1 with matching `UNKNOWN_COMPONENT` diagnostics and error summaries. The runner removes that file and compares the original source and public trees byte for byte.

## Runtime and server checks

The [packed runtime comparison](../scripts/packed-runtime.mjs) exercises a **fresh** demo with an additional static page. It checks the runtime identity and compares route reports, HTML, scripts and the invalid component diagnostic. The [CI matrix](../.github/workflows/ci.yml) also runs other suites. This table covers the packed comparison on Linux x64.

| CLI runtime | Support | Demo `/` | `/about` | Invalid component |
| --- | --- | ---: | ---: | --- |
| Node 22.18.0 | Required | 2,359 B | 0 B | Line 2 |
| Node 24.24.0 | Required | 2,359 B | 0 B | Line 2 |
| Bun 1.5.0 | Experimental | 2,359 B | 0 B | Line 2 |
| Deno 2.9.10 | Experimental | 2,359 B | 0 B | Line 2 |

Using the packed framework and adapters, the [HTTP fixture](../scripts/adapter-probe.mjs) passed 45 requests per target on standalone Node, local workerd via Miniflare 5.20261217.1 and the two corresponding previews. The 180 requests covered GET, HEAD and POST across static files, request rendering, an API, a form action, redirects, invalid paths and error handling. A separate slow request finished during Node shutdown. Conflicting adapters and successive rebuilds back to static output passed too.

On Node 24.24.0, the [runtime smoke test](../scripts/runtime-smoke.mjs) exercised the site and both server examples. The Node greeting escaped a query value. The Worker rendered a seed name and served Tailwind CSS through the asset binding. The HTTP fixture used loopback, and the examples called the built handlers directly. No hosted deployment was exercised here.

## Demo build and edit times

Five samples per version on the same shared Linux x64 host, Node 24.24.0 and npm 11.21.3. We ran alpha.10 first, then alpha.11 in the upgraded demo directory.

| Measurement | Version | Samples in order (ms) | Median (ms) |
| --- | --- | --- | ---: |
| CLI build | alpha.10 | 1744, 5492, 4342, 3372, 4847 | 4,342 |
| CLI build | alpha.11 | 1596, 1912, 4820, 6558, 1724 | 1,912 |
| Edit to dev response | alpha.10 | 181, 227, 115, 53, 684 | 181 |
| Edit to dev response | alpha.11 | 37, 27, 19, 21, 20 | 21 |

Each build timed a new CLI process after one untimed build, including startup, compilation, rendering, writes and reading its JSON result. For edits, the runner warmed a single dev server per version, changed the heading five times and waited for each changed response body over loopback. It restored the original source before comparing files. These measurements exclude installation, browser rendering and interaction latency.

The candidate had lower medians and the slowest single build. Other jobs shared the machine, the order was fixed and timings varied widely. Repeat on an idle host with alternating runs before attributing a speedup or a regression to the release.

## Reproduce from a clean checkout

Use Node 24.24.0, npm 11.21.3, Git and tar. Start at the root of a checkout containing the upgrade script and the release commit. The preparation step needs registry access or a populated npm cache. It uses a separate directory for the candidate so the checkout can stay on a newer revision.

```sh
npm ci
mkdir -p .kiem/alpha10
npm pack --ignore-scripts --pack-destination .kiem/alpha10 \
  @kiemlabs/kiem@0.0.1-alpha.10 create-kiem@0.0.1-alpha.10
candidate=$(mktemp -d)
git archive 1fd61c10707d86d85b768e5bea5778032370f1fb | tar -x -C "$candidate"
(cd "$candidate" && npm ci && npm run release:pack)
node scripts/compatibility/upgrade.mjs .kiem/alpha10 "$candidate/.kiem/artifacts" --measure
```

Omit `--measure` for the functional comparison alone. The runner expects one candidate framework archive and the two named baseline archives. It serves packages from the local npm cache and the supplied archives, with a separate temporary cache for each rehearsal. Keep the checkout's lockfile and npm cache together for an offline repeat. A missing tarball requires warming the cache again.

From the candidate directory, repeat `node scripts/packed-runtime.mjs node` on each required Node version. See [runtime setup](runtime-portability.md#packed-starter) for Bun and Deno. Run `node scripts/runtime-smoke.mjs node` and [the local adapter commands](redirects.md#compare-packed-adapters-locally) with the matching archives. Keep Miniflare in a separate tools directory.

## Upgrade and rollback

After verifying the target version is available, make the change in the existing project. Pin any official integration or adapter to the same exact version. For example, a project with Markdown can preview `npm run kiem -- update markdown --dry-run` after changing the core alias, then run `npm run kiem -- update markdown` before checking.

```sh
npm install --save-dev --save-exact kiem@npm:@kiemlabs/kiem@0.0.1-alpha.11
npm run kiem -- list
npm run kiem -- check --links
npm run kiem -- build
```

Keep the previous manifest and lockfile together. To roll back, restore both from the same revision, run `npm ci` and rebuild. The two starters used core alone. Additional features, deployment settings and browser behavior need their own checks.

**Recommendation.** The starter and local server results support this alpha upgrade. Keep beta approval separate pending more stable [mixed-site measurements](upgrade-web.md), a manual accessibility check and hosting verification. This rehearsal has no field data.

## Artifact inventory

The compressed framework grew by 15,272 B, from 192,769 to 208,041 B. The 13 additional files are six JavaScript modules with their declarations for content inspection, agent setup and local MCP, plus an opt-in instructions template. Core runtime dependencies stayed the same. The [release allowlist](../scripts/release-packages.json) checks the required archive contents.

| Archive | Bytes | Files | SHA-512 integrity |
| --- | ---: | ---: | --- |
| `create-kiem-0.0.1-alpha.10.tgz` | 5,392 | 5 | `sha512-kZjNnSEdim+LG7c27rt4LmDj/gJjPQki7wNFnBDl2svqEZa/0S6QDD1NNxxGcDHGYlzhAeXTp8lufG+jJ2K5yQ==` |
| `kiemlabs-kiem-0.0.1-alpha.10.tgz` | 192,769 | 147 | `sha512-PvnXECSMgjGBuc/uIYAQY18QL1vYahhOo8KYAMhNvpeyyIj6DcWtl3A0bcBtxDS1TMTRgDiB5N9QUPiPrSVZ4A==` |
| `create-kiem-0.0.1-alpha.11.tgz` | 6,512 | 5 | `sha512-dIwrIAYSBpZhqznPlsAN1cWRS2rlH463JjrV/Ys7f1IKPbY4IH/EOqmqlxtdWzVRWbCnED8WPYwp+wbh79g5kw==` |
| `kiemlabs-cloudflare-0.0.1-alpha.11.tgz` | 3,616 | 5 | `sha512-qtST8SV0C/p0ALWCeJf4TIUGmxW0NSmzR7KYQ7D5js+0cQjdWmEF/DCl+RsC+E7WaplJ+LhPwpbVvt0mX/hiww==` |
| `kiemlabs-kiem-0.0.1-alpha.11.tgz` | 208,041 | 160 | `sha512-NK2lfZbNaK3s/15CCddMwzB0/lVv5+WaUpCDi505BMLnPegOOHejVQDf+OKUf0Zl75pfjAX3DL+NDYYR0gNhTA==` |
| `kiemlabs-markdown-0.0.1-alpha.11.tgz` | 3,226 | 5 | `sha512-l6Ri80X5BHuq4n49Q19oxvdxKWmBeC3c5laeR8lbMUf6jp8trwU9CPfXWWcc9X9IY1WChs4GDHm7XsPov8EUvw==` |
| `kiemlabs-netlify-0.0.1-alpha.11.tgz` | 2,422 | 5 | `sha512-/BY8zI0tu0rSWvMD4JXZHVeVsUo7hqqagpoMuL5G9bzSWpFCgpSK7qvCJpYmeA7vJnj/CsP8qmxfl2qC7Mrt3Q==` |
| `kiemlabs-node-0.0.1-alpha.11.tgz` | 2,929 | 5 | `sha512-18cnrNkZc/SejC3LIadYT2wdTKZQXGZitocSgMlxozlyX9pKgO9mxxhZP1BG0fwDcMhZpCHi3XiWPv7xQJgIRg==` |
| `kiemlabs-tailwind-0.0.1-alpha.11.tgz` | 2,307 | 5 | `sha512-RuZnQR81SNERZa87oBisYr3e34k3v6oyQr4/s49p8Rk+p2afkSOe/oL80KgdVaY9ihL6nJnLVjwgeZpbmOhwTw==` |
| `kiemlabs-vercel-0.0.1-alpha.11.tgz` | 2,581 | 5 | `sha512-0Z25KkMyNBKO38ncU4kzcMeo5/BBqP66yfhWxaf0fbvwmuYPvNxCXH55qJ7ooPO4ULRzq+NM10/7fAoqeI1HZQ==` |
