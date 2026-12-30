# Kiem playground

This private workspace builds the Kiem app for `play.kiem.build`. The marketing site and docs live in `site/` and link to it. They can build independently. npm shares the lockfile and can hoist packages during a workspace install.

Run these commands from the repository root with Node.js 22.18+ and npm.

```sh
npm ci
npm run play:dev
```

Open the URL printed by the dev server (port 5174 by default). In **Water a seedling**, click **Drain** to take the balance below zero, **Add water** twice to reach one and **Reset** to return to zero. The preview updates as you click. The HTML tab shows the initial output, including `hidden` on the two inactive messages.

Edit a template, its JSON data and CSS. Select **Fix a binding** and use the suggested edit to see a compiler error clear. The AST tab shows the Kiem render plan.

### Replay a shared build

Each new link records the compiler and preview runtime releases independently. The playground shows the requested versions above the editor. Expand **Running compiler** to change either version and compare the same inputs. **Copy link** captures the running pair and leaves the original link intact. Older links with no release information show the original versions as unknown and open on the current defaults.

The current default is `0.0.1-alpha.12`. The [release list](browser/builds.js) also retains `0.0.1-alpha.11`, `0.0.1-alpha.10` and `0.0.1-alpha.9` so older pinned reports still open. Try `<script type="application/ld+json">{{ graph }}</script>` with each compiler. Alpha.9 reaches the playground's script restriction. Alpha.10 through alpha.12 reject the literal interpolation during compilation. None of the previews executes the script.

If either release is missing, the inputs remain editable and the playground pauses before compiling. **Retry on current** explicitly runs both current releases. The report lists any difference between requested and running versions. A saved offline HTML file contains only the releases shipped with that file. It cannot download another release.

### Compare a proposed fix

Open a shared link, make your edits and select **Fork example**. Your current inputs become the starting point of a separate editable copy, even when the JSON is invalid. **View original** shows the inputs from the link. **Return to fork** brings back your copy. Browser Back and Forward also switch between the two views. **Reset** affects only the visible side, restoring its starting inputs.

Use **Copy link** on the fork to send your changes. The address bar keeps the original URL. The new link contains only the visible inputs and Motion setting. Both drafts live in this tab, so copy the links you want to keep before leaving. The playground asks before discarding uncopied changes when switching examples. Browsers may also warn when you leave or reload the page.

### Share a reproduction

1. Make the smallest edit that reproduces the problem. Choose **Report a bug** below the editor. For compiler errors, **Copy reproduction** opens the same review. Both buttons work with Tab and Enter. Press Escape to return to the editor.
2. Inspect the inputs and remove any private data, credentials or sensitive diagnostics before sharing. Anyone with the link can read the entire example. Keep suspected vulnerabilities out of public issues.
3. Add the clicks and values needed to reproduce a runtime problem. In **What happened instead?**, describe what you saw. This optional note accompanies any compiler diagnostic. The preview starts from the original inputs, so clicks and live state do not travel with the link.
4. Review the Markdown and choose **Copy Markdown** to share it yourself. If the clipboard is unavailable, copy the selected text manually. **Open editable GitHub draft** sends the details to GitHub. Complete the form, including expected behavior, and decide whether to submit it.

The review uses the current template, data, CSS and Motion setting, even with invalid JSON. It waits for the matching compiler result and includes both release identities. It always links to the hosted playground, including in the offline build. The hosted release list can differ from an older offline file.

The draft requests **Website and playground**. Check the area in GitHub and change it if needed. If GitHub ignores a field, use the blank bug form and paste the Markdown. The playground skips automatic prefill when the encoded GitHub URL exceeds 4,096 bytes. The share link stays intact. For source above the 40,000-byte share limit, the Markdown includes all inputs as JSON instead. Reduce the example if needed.

### Try experimental Motion

Select **Motion · Scroll prints** or append `#motion` to the local playground URL or offline HTML file. Scroll inside the preview and reverse direction as a leaf enters. Reduced motion and older browsers leave the prints still.

1. Open **Motion CSS** to see the one rule set shared by all the prints. **Copy output** copies the generated sheet. The editable **CSS** tab still holds your own styles.
2. Change `data-scroll="fade-up"` to `data-scroll="zoom-in"` and check the new CSS and its byte count. The preview needs 0 B of JavaScript for either effect.
3. Delete the attribute. The Motion CSS count drops to 0 B. Reset restores the initial draft.

Select **Motion · Stacking cards** or open `#stack` and scroll the Ghent itinerary. In **Data**, add `"Portus Ganda"` as a seventh stop. The list grows while the generated CSS stays the same. Remove `data-scroll="stack"` from the `ol` to compare with the plain list.

Open **Settings** beside the source tabs and check **Motion** to try the experimental compiler on any draft. Your template, data and CSS stay editable. Turning it off hides the **Motion CSS** tab and removes generated styles from the preview. The compiler leaves authored CSS alone. **Reset** restores the starting files and setting.

Ordinary examples and existing links default to Motion off, even when they contain `data-scroll`. The two Motion examples start with it on. **Copy link** saves the current setting with the three source files. Offline, **Copy fragment** does the same. Both fragment versions require an explicit `motion: true` to enable the feature on import. The setting belongs to the project and never carries over to another example.

### Build and test

Run `npm run play:test` to build and test the app. Open `apps/playground/dist/playground.html` for the self-contained version. The production assets live in `apps/playground/dist/client/` and the generated Cloudflare configuration lives in `apps/playground/dist/wrangler.jsonc`. Building leaves the live host and DNS untouched.

The workspace install also runs `npm ci` in the private [replay directory](replay/package.json). Its own lockfile pins four published releases. The install disables their scripts and executable links, so the workspace CLI still runs from the checkout. If you installed with `--ignore-scripts`, run `npm run postinstall --workspace apps/playground` once before building. The build works offline after installation.

Alpha.9 preserves the older script diagnostic. Alpha.10 and alpha.11 share one compiler implementation. Alpha.12 uses a separate compiler for object-valued state bindings and initial HTML. The build bundles the worker with each release and compares the emitted bytes, including transitive dependencies. It also checks the shared helpers, Motion and all four preview runtimes. Each version keeps its own revision and can be selected independently for the compiler and runtime.

When promoting a new default, verify the published archive against the reviewed release. Update the exact npm aliases and replay lockfile, the [revision list](browser/builds.js), [bundle paths](bundle.mjs) and [worker selection](browser/worker.js). Verify each compiler on the same input. A release with a different implementation needs a separate bundled entry. Removing a release makes that version unavailable on the next deployment. No fragment can supply a module or network URL.

## How it works

The page is written in Kiem. A Web Worker runs the framework’s TypeScript compiler compiled to JavaScript, using the same `kiem/template` entry as local builds. The editor uses `kiem/highlight`. The preview loads the Kiem client for interactive examples in a sandboxed iframe. The JavaScript count in the status bar covers that preview runtime. The playground bundle itself also includes the compiler and editor.

Examples are limited to one template, JSON data and CSS (40,000 bytes combined). Use a local Kiem project for multiple components, loaders, databases and arbitrary scripts. The worker limits output and loop sizes.

**Copy link** encodes the files in the URL fragment. Anyone with the link can read them. Keep credentials and private data out of examples. When opened from disk, **Copy fragment** copies only the fragment. Append it to another playground URL to reopen the project.

### Link sizes and fallback

The browser, offline build and [MCP tools](../../docs/playground-mcp.md) use the same [codec](browser/share.js). It encodes the UTF-8 project JSON with base64url. It chooses the zlib-compressed `#code=2.` form only when smaller, otherwise it keeps `#code=1.`. Existing links still open. Compression happens locally wherever the codec runs, without a storage service or link shortener.

Run `node apps/playground/measure-links.mjs` from the repository root to reproduce these measurements. Both encodings include the compiler and preview runtime pins for 0.0.1-alpha.12. Values include the full HTTPS URLs in bytes. The GitHub columns include the issue template, both versions, the encoded inner fragment and the steps “Open Data & CSS 🌱”. A diagnostic or more steps change the total.

| Example | Source bytes | Playground v1 | Playground now | GitHub v1 | GitHub now |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tiny template | 6 | 168 | 148 | 399 | 379 |
| Water a seedling | 2,354 | 3,440 | 1,570 | 3,671 | 1,801 |
| Repeated CSS | 19,006 | 26,168 | 300 | 26,399 | 531 |
| Distinct Unicode characters in JSON | 39,999 | 53,498 | 36,064 | 53,729 | 36,295 |

The playground tests its own GitHub prefill budget at 4,096 encoded bytes. The final row exceeds it. Other apps may cut off shorter links. If a link fails or reopens with different text, **copy the source** from each of the Template, Data and CSS tabs into separate code blocks or attachments. Include the Motion setting. Preserve invalid JSON as text. Review each file for private information before sharing.

The reader accepts fragments up to 325,000 characters, including older links with escaped control characters. Version 2 limits the compressed input to 50,000 bytes and inflates into a fixed buffer. The JSON envelope allows up to 240,256 bytes for escaping, keys and version pins. Both formats enforce the same 40,000-byte limit on the three decoded files.

## Deployment

The [production workflow](../../site/README.md#deploy-kiembuild-and-playkiembuild) publishes this workspace to `play.kiem.build` before updating `kiem.build` on a successful push to `main`. Run `npm run deploy:check` from the repository root to rehearse both deployments locally.
