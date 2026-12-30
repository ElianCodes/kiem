# A three-page consumer upgrade

[Release rehearsal #55](https://github.com/Kiemlabs/kiem/issues/55) · 30 December 2026 · Linux x64, Node 24.24.0

**Keep the beta decision open.** Both framework archives built identical public files after normalizing the generator version. The local interaction exercises a deliberately small, anonymous site. It cannot establish field performance, hosting behavior or assistive technology support.

## Alpha.11 to the alpha.12 candidate

For this comparison the [pull request check](../.github/workflows/upgrade-check.yml) downloaded the published alpha.11 installer and framework, verified both SHA-512 digests and packed the checkout. If the checkout still uses the baseline version, the job bumps its disposable copy to the next alpha so npm can perform an upgrade. It never publishes packages. The seven-day artifact records both revisions, archive digests, environment, CLI results, performance samples, automated accessibility results and screenshots.

We ran the lab locally against [proposal f731868](https://github.com/Kiemlabs/kiem/commit/f73186833932c43b348b3d592425fab44442a57b). Its core integrity was `sha512-dpJCv75sB7d14+ULAPyWAoTplt0EFVjF1D4mxsVRkK5RUXgS6n57O5qriBkr3Zf0GlAksIL6zTGKPt8tCKr7cA==`. Both starters upgraded in place with unchanged routes, output apart from the generator version, and line-2 `UNKNOWN_COMPONENT` diagnostics. Minimal kept 0 B and demo 2,359 B direct JS. The content fixture retained the three route budgets and rendered data below.

Two local passes used Chromium 158.0.8127.0, four alternating rounds per viewport and the same network settings as the historical run. All 64 navigations had zero CLS and five cold or one warm requests, with transfer sizes matching the earlier table. These are medians in milliseconds, always alpha.11 → alpha.12.

| Measurement | First pass | Repeat with freshly installed packages |
| --- | ---: | ---: |
| 390 px cold LCP | 300 → 280 | 152 → 160 |
| 390 px warm LCP | 110 → 116 | 102 → 142 |
| 1366 px cold LCP | 178 → 176 | 158 → 242 |
| 1366 px warm LCP | 118 → 126 | 100 → 114 |
| Core build, baseline first | 57.71 → 77.36 | 105.52 → 107.13 |
| Core build, candidate first | 148.22 → 57.89 | 120.04 → 173.36 |

The repeat showed a slower wide cold paint and higher build times in both orders. The first pass did not reproduce that pattern. Identical output and substantial baseline variation leave attribution open. Repeat on dedicated hardware before setting thresholds. No mobile or desktop field p75 LCP, CLS or INP was available.

After timing, axe-core 4.10.3 checked both versions at 320 and 1366 CSS pixels. Seven states per width covered the initial, invalid, corrected and dark contact form, both home themes and the archive. Both passes reported zero violations and zero incomplete rules across 28 scans each. The replay also compared the accessibility snapshots for every state and found no differences. The 320 px screenshots show a visible focus ring on the invalid field and the submit button after recovery. The keyboard test also verifies the skip link, accessible error message, status text, theme switch and reflow. Accessibility snapshots cannot establish what a screen reader actually announces.

### Interactive keyboard and reflow check

I stepped through the installed candidate’s contact page with individual keyboard commands in Chromium 158.0.8127.0 on Linux and inspected the rendered page between steps. At 1,050 px, Tab exposed the skip link with a focus ring. Enter moved focus to the main element. Tab reached the reply field. At 320 CSS pixels, the content fit without horizontal scrolling. An empty submission returned focus to the input. The error appeared beneath it. Entering a valid address, then pressing Tab and Enter, cleared the error and displayed the success message.

Space on the theme button switched to dark mode. Shift+Tab twice returned to the input. Submitting an incomplete address showed the error and yellow focus outline. Replacing the value and pressing Enter restored the success message. The fixture checks the address locally. This was an agent-driven visual review, with no person or assistive technology involved in this particular pass.

The [first Orca run](https://github.com/Kiemlabs/kiem/actions/runs/52786264811/job/163387688179) with Chrome 158 and Orca 46.1 recorded the error three times despite the clean automated scans. The contact fixture combined an alert with a description and a focus change. Removing the alert alone [still gave two error announcements](https://github.com/Kiemlabs/kiem/actions/runs/52786807863). A live fallback alongside `aria-errormessage` [also duplicated the announcement](https://github.com/Kiemlabs/kiem/actions/runs/52787943212). The revised fixture gives the field a stable address example. A single alert names the field and explains the correction. Focus returns to the invalid field, and a separate status confirms success. CSS still reserves error space. The transfer figures above describe the original fixture.

See the separate [Orca speech check](screen-reader.md) for the actual screen reader output.

## Reproduce the upgrade

The current check starts from the published alpha.12 installer and framework. Both digests are [pinned alongside the previous baselines](../scripts/compatibility/upgrade.mjs). To reproduce the earlier alpha.11 to alpha.12 trial, use the [alpha.12 checkout](https://github.com/Kiemlabs/kiem/tree/v0.0.1-alpha.12) and the commands in that revision.

In a disposable checkout, run `npm ci --ignore-scripts` and `npm ci --prefix scripts/compatibility/lab/tools --ignore-scripts`. Install Chromium separately or use the pinned Playwright installer from the workflow. Prepare the npm cache and archives once with network access. The site, Node and Worker examples passed with the installed candidate and its matching integration packages. The workflow tests these separately using local handlers.

```sh
mkdir -p .kiem/baseline
npm pack --ignore-scripts --pack-destination .kiem/baseline \
  @kiemlabs/kiem@0.0.1-alpha.12 create-kiem@0.0.1-alpha.12
# Only if package.json still matches the published baseline.
if [ "$(node -p "require('./package.json').version")" = 0.0.1-alpha.12 ]; then
  npm run release:version -- alpha
fi
npm run release:pack
OLD="$PWD/.kiem/baseline/kiemlabs-kiem-0.0.1-alpha.12.tgz"
NEW="$PWD/.kiem/artifacts/kiemlabs-kiem-$(node -p "require('./package.json').version").tgz"
npm install --prefix .kiem/warm --ignore-scripts --no-audit --no-fund \
  "baseline@file:$OLD" "candidate@file:$NEW"
```

The [fixture](../scripts/compatibility/lab/site/) and browser checks can now run offline. Set `CHROMIUM` to an executable path to override Playwright's browser.

```sh
node scripts/compatibility/upgrade.mjs .kiem/baseline .kiem/artifacts --measure
lab=scripts/compatibility/lab
work=$(node "$lab/compare.mjs" "$OLD" "$NEW")
reverse=$(node "$lab/compare.mjs" "$NEW" "$OLD")
node "$lab/web.mjs" "$work"
node "$lab/summary.mjs" "$work" "$reverse"
```

Each run leaves isolated builds under `.kiem/web-lab/`. `comparison.json` includes wall times and the build process's user plus system CPU milliseconds, excluding child processes. `browser.json` stores request, transfer, paint, layout, long-task and interaction samples. `accessibility.json` includes rule results and accessibility snapshots. Check incomplete rules manually. Save these reports and `focus-error.png` and `reflow.png` before replaying the browser command.

For a human check, serve the candidate on loopback with `python3 -m http.server 8765 --bind 127.0.0.1 --directory "$work/candidate"`. Open `http://127.0.0.1:8765/contact/` with the screen reader active. Tab to **Skip to content**, press Enter, Tab twice, then press Enter on the empty form. Confirm the label, error announcement and visible focus on the input. Type `reader@example.test`, Tab and press Enter. Confirm the success announcement and absence of stale errors. Repeat at 320 CSS pixels and check for clipping. Record OS, browser, assistive technology versions and observed speech.

## Historical alpha.10 to alpha.11 rehearsal

For these original inputs follow [the earlier package setup](upgrade-alpha11.md) and substitute its archives above. The measurements below used three rounds before the axe checks were added.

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
