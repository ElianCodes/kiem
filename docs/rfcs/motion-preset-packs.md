# Motion preset packs · trial result

**Recommendation · 29 December 2026** · [#154](https://github.com/Kiemlabs/kiem/issues/154) · [Package RFC](modular-packages.md)

Keep the default presets and their validation in core. Defer a public preset API. A single additional recipe worked in an isolated process, but installing a package in one project would leave independently built editors and playgrounds with a different catalog.

## Experiment

Run `npm run build` and `node --test test/motion-pack.test.mjs`. The [test host](../../test/fixtures/motion-pack.mjs) adds a fixed `scroll:drift` rule and its description before the compiler and editor index the catalogs. Each host runs in a fresh process. This tests a trusted, preselected recipe. No project configuration, shared URL or npm package can register it in a normal Kiem installation.

| Check | Result on the trial fixture |
| --- | --- |
| Static page | Two paragraphs with `data-scroll="drift"` shared one 463-byte stylesheet containing one keyframes rule. A separate built-in fade-up page kept its original CSS. |
| Node request page | The conditional paragraph linked the same stylesheet only when present. Both routes used 0 B of browser JavaScript. |
| Explanation | `kiem why / --motion --source --json` returned the emitted CSS and the same description shown on hover. The editor suggested the recipe by prefix. |
| Playground | The worker source with a message shim produced identical CSS. This trial did not rebuild the shipped editor extension, hosted playground or offline bundle with the extra recipe. |
| Fallback | The ordinary host rejected the unknown name with Motion enabled. Disabling Motion preserved the paragraphs and removed the generated stylesheet. |

A separate local check in headless Chromium 158 applied the worker CSS to a paragraph below the fold. With no motion preference the initial translation was 12 px. Emulating reduced motion or focusing the paragraph cleared the animation and translation. Removing the stylesheet kept the text visible at full opacity. The automated test checks the media query, feature guard and focus exceptions. Other browser engines and assistive technology remain untested.

## Requirements before another trial

- Replace process-wide mutation with one immutable catalog per project. Refuse duplicate keys, define supported elements and validate recipes before loaders run. A second project opened in the same editor must retain its own vocabulary.
- Derive validation, completions, descriptions, preset counts and CSS from that same catalog. Test switching projects, invalidation after removal, and an incompatible or missing pack.
- Specify a versioned, bounded data format with a trusted source. CSS can load external resources. Avoid importing project code in an editor or fetching arbitrary content from a share link. When a pack cannot be reproduced, tell the reader which preset is unavailable.
- Repeat the [conformance test](../../test/motion-pack.test.mjs) with the packaged editor and offline playground. Verify fallback behavior and reduced motion in additional engines before exposing any installation command.
