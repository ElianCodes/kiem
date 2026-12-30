# A three-page consumer upgrade

[Release rehearsal #55](https://github.com/Kiemlabs/kiem/issues/55) · 30 December 2026 · Linux x64, Node 24.24.0

**Keep the beta decision open.** Both framework archives built identical public files after normalizing the generator version. The local interaction exercises a deliberately small, anonymous site. It cannot establish field performance, hosting behavior or assistive technology support.

## Reproduce offline

Use the [fixture](../scripts/compatibility/lab/site/) with the checkout's development dependencies, an npm cache containing the locked framework dependencies, both tarballs, Playwright 1.62.1 and a local Chromium executable. Playwright is a separate lab dependency. The scripts do not install browser binaries. Run from the repository root with `OLD` and `NEW` pointing to the two trusted archives.

```sh
# Run the setup in docs/upgrade-alpha11.md first, in this shell.
OLD="$PWD/.kiem/alpha10/kiemlabs-kiem-0.0.1-alpha.10.tgz"
NEW="$candidate/.kiem/artifacts/kiemlabs-kiem-0.0.1-alpha.11.tgz"
lab=scripts/compatibility/lab
work=$(node "$lab/compare.mjs" "$OLD" "$NEW")
CHROMIUM=/path/to/chromium node "$lab/web.mjs" "$work"
reverse=$(node "$lab/compare.mjs" "$NEW" "$OLD")
node "$lab/summary.mjs" "$work" "$reverse"
```

Repeat the browser command to sample the same saved pages again. Copy the first browser report before rerunning to retain both passes. The runner writes isolated outputs under `.kiem/web-lab/`. The first run tests the upgrade. The reverse order is a separate control for timing variation. `comparison.json` records versions, SHA-512 integrity, paths, direct bytes and raw build samples. `browser.json` records requests, transfer sizes, paint and layout observations, long tasks and keyboard interaction timing. `focus-error.png` and `reflow.png` are available for visual review. Only the two output copies and evidence remain after a successful run.

| Archive | Exact source | SHA-512 integrity |
| --- | --- | --- |
| @kiemlabs/kiem 0.0.1-alpha.10 | [Release tag](https://github.com/Kiemlabs/kiem/commit/c24d6c44551d707934d12e8dbbe24618fb3a25f2), rebuilt with the published digest | `sha512-PvnXECSMgjGBuc/uIYAQY18QL1vYahhOo8KYAMhNvpeyyIj6DcWtl3A0bcBtxDS1TMTRgDiB5N9QUPiPrSVZ4A==` |
| @kiemlabs/kiem 0.0.1-alpha.11 | [Proposal 50e8d15](https://github.com/Kiemlabs/kiem/commit/50e8d15e486f9c779f4d19b353be50397378d315) from [main 6a12b2e](https://github.com/Kiemlabs/kiem/commit/6a12b2e2e9af2f86584066607303b66aa89e6142) | `sha512-NK2lfZbNaK3s/15CCddMwzB0/lVv5+WaUpCDi505BMLnPegOOHejVQDf+OKUf0Zl75pfjAX3DL+NDYYR0gNhTA==` |

## What survives the upgrade

Install the first archive under the project's `kiem` alias, keep the same source and lockfile, then run `npm install --offline --ignore-scripts --no-audit --no-fund "kiem@file:$NEW"`. The runner checks npm's locked integrity against each archive. The project build filters out a draft and creates two SVG widths before invoking Kiem. A bare `kiem build` on those prepared inputs produced the same route reports and files. Run the project's preparation again after changing the original entries or artwork. The CLI has no knowledge of that project-specific step.

Both versions emitted three HTML files, one stylesheet, two scripts and two images. Head titles and descriptions were present, and no public file contained the draft. The static 3,000 B direct-JS check passed, as did a separate 0 B limit on the archive.

| Route | Direct JS, both versions | Independent check |
| --- | ---: | --- |
| `/` | 391 B | Shared theme preference |
| `/archive` | 0 B | Parsed the 64 B JSON block. Both public titles, including the ampersand, matched the visible list. |
| `/contact` | 879 B | Shared preference plus a 488 B page module |

## Build and edit timings

The harness discards one warm-up and takes three samples per operation. Preparation runs the project's module in the same Node process. Core build times cover the installed framework's `buildSite` call. Edit time runs from writing the page template until a loopback request to the running dev server returns the changed text. These exclude installation, CLI startup and browser rendering.

| Run order | Archive | Preparation, ms | Core build, ms | Edit to response, ms |
| --- | --- | ---: | ---: | ---: |
| Upgrade | alpha.10 | 1.17 | 126.42 | 85.22 |
| Upgrade | alpha.11 | 43.42 | 1,884.90 | 61.54 |
| Reverse control | alpha.11 | 2.32 | 569.24 | 135.52 |
| Reverse control | alpha.10 | 13.73 | 458.64 | 127.16 |

These are medians on a busy shared host. The candidate's core build took longer in both orders. The gap fell from about 1,758 ms to 111 ms in the control. Even the unchanged preparation module varied from under a millisecond to 155 ms across individual samples. Contention is a plausible contributor. The size of any framework regression remains unresolved. Repeat the paired runs on an idle, dedicated runner before treating this as a release threshold.

## Browser evidence

Chromium 158.0.8127.0 ran headless over loopback. Each round visited the existing build at `/contact/`, first in a fresh context and then in the same context after a blank navigation. The server used no compression, no HTML storage and one-hour caching for assets. The browser used a device scale of 1, reduced motion, blocked service workers, 20 ms simulated latency, 2 MB/s down and 1 MB/s up. The two versions alternated order across three rounds per viewport. The narrow viewport is a desktop browser at a smaller width.

The browser reported identical transfer sizes for both versions. Five cold requests fetched the document, stylesheet, two scripts and one image. A warm visit fetched only the document. Chromium's Resource Timing `transferSize` includes a 300 B allowance per network response. The two JavaScript responses therefore account for 1,479 B here and 879 B of direct file content in the CLI. The image was 400 px wide on the narrow viewport and 800 px on the wide viewport.

| Cache | HTML, B | CSS, B | JS, B | Fonts, B | Images, B |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cold | 1,700 | 1,160 | 1,479 | 0 | 553 |
| Warm | 1,700 | 0 | 0 | 0 | 0 |

All 48 measured navigations across two passes had a maximum layout-shift session score of zero. The second pass reused the saved pages and timed event dispatch from capture through bubbling. Each LCP value below is the median of three navigations. The two interaction columns are medians across six submits in the second pass. All times are milliseconds. Each pair reads alpha.10 → alpha.11.

| Viewport | Cache | First LCP | Replay LCP | Submit dispatch | Submit to two animation frames |
| --- | --- | ---: | ---: | ---: | ---: |
| 390 × 844 | Cold | 592 → 300 | 600 → 212 | 1.15 → 1.15 | 21.05 → 27.75 |
| 390 × 844 | Warm | 140 → 204 | 124 → 196 | 1.55 → 0.65 | 28.50 → 24.35 |
| 1366 × 768 | Cold | 280 → 860 | 312 → 352 | 1.90 → 3.35 | 25.05 → 19.20 |
| 1366 × 768 | Warm | 224 → 320 | 476 → 116 | 0.85 → 0.90 | 19.05 → 22.40 |

The first cold, wide-screen candidate samples ranged from 240 to 1,336 ms. The 580 ms gap in the first median fell to 40 ms on replay. The scripts, stylesheet and images match byte for byte. The measurements show substantial run-to-run variation, so attributing the difference to the release would be premature. The trace records individual event timings above the browser threshold, long tasks and two submits per page. The two-frame interval includes scheduler delay and approximates visible response. It does not measure INP.

### Accessibility and field coverage

The fixture-specific scan checks document language and title, one main landmark and H1, unique IDs, names, labels, descriptions, alternative text and horizontal overflow. The keyboard sequence tabs to **Skip to content**, activates it, tabs through the email field to the submit button, submits an empty address, checks returned focus and the error announcement region, then enters a test address and checks the success region. It verifies outline styles at each focus stop and repeats the flow at 320 CSS pixels.

Visual review of the candidate screenshots confirmed the error text and visible focus ring at 390 px and the recovered form at 320 px. This is a scripted keyboard path with screenshot review. A human keyboard walkthrough, a screen-reader spot check and a full accessibility audit remain unrun. The form only validates locally. No hosting provider or real message delivery was tested. No representative mobile or desktop field data was available for p75 LCP, CLS or INP.
