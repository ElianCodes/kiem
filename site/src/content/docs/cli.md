# CLI reference

Create files, inspect a route and enforce rendering and JavaScript budgets in CI.

## [Find the right command](#help)

Run `kiem --help` or `kiem -h` for the command list. Every command has its own help page. Both forms below show the same options and examples without opening the project or running a loader.

```shell Terminal · generated project
npm run kiem -- help check
npm run kiem -- check --help
```

> In the examples below, `kiem` is short for `npm run kiem --`. If you type `kiem check --statci`, Kiem suggests `--static` and exits with status `1`. Correct the command and run it again. With `--json`, tools can read the proposed spelling from `diagnostics[0].suggestion`.

## [Create a project](#create)

Run `npm create kiem my-site` in an interactive terminal to choose a template, optional integrations, Git and dependency installation. For scripts, pass flags after npm’s double dash (`--`). The example below requests the demo template with Tailwind and Markdown.

```shell Terminal · parent directory
npm create kiem my-site -- --template demo --add tailwind,markdown --dry-run --json
npm create kiem my-site -- --template demo --add tailwind,markdown --git --install
```

> The first command previews the plan as JSON without writing files. The second creates the project, initializes Git and installs dependencies.

For a scripted setup, choose `--template minimal` or `--template demo`. The `--add` flag accepts one or more names separated by commas, such as `--add tailwind,markdown`. Choose `node` or `cloudflare` for server features. The static host adapters are `netlify` and `vercel`. For [experimental Motion](#motion), use `--add motion`. Use `--add none` for no integrations. Set `--git` or `--no-git` and `--install` or `--no-install` as needed.

Use `--yes` (`-y`) to accept defaults without prompts. CI, non-interactive terminals, `--json` and `--dry-run` also skip prompts. Defaults are `minimal`, no integrations, no Git and no installation. For automation, read the JSON output instead of parsing the terminal display.

For a public GitHub starter, preview the files and commit with `npm create kiem my-site -- --template Kiemlabs/starter-lichtlijn --dry-run --json`. Supply `owner/repo#ref` for a branch, tag or commit. Pin the returned `source.revision` to reproduce that preview. The CLI needs network access and uses no GitHub credentials.

Choose a single project with pages in `src/pages/` and only official Kiem dependencies. The CLI reads integration flags and generates fresh scripts and matching dependencies. Git is opt-in. Omit `--install` and inspect the downloaded code before running any commands in it. Templates can include up to 200 files, 2 MiB per file and 10 MiB overall. Symlinks and submodules are rejected.

## [Extend a project](#extend)

In a project, `kiem add` enables features in `kiem.config.json`. Published builds install matching development dependencies for Tailwind, Markdown and the selected adapter. Repeat calls preserve existing settings. `kiem make` writes files without overwriting existing ones. Preview either command with `--dry-run`.

Run `kiem add tailwind motion --dry-run --json` to see which features Kiem supplies. The `providers` array includes each requested feature once, even if it is already enabled. Each entry gives its `feature`, `kind` and `source`. A `bundled` feature needs no extra package. The preview never installs dependencies, imports project code or writes files. If a separate package is required, review `installPackages` and `packageManager` before running the command without `--dry-run`. Repeating an add skips packages that already resolve to the matching version. A source checkout uses local packages marked `workspace`.

Use `kiem list` for a read-only inventory. The JSON report lists the enabled hosts in `activeAdapters` and every official feature in `providers`. Compare `enabled`, `declared`, `installed` and `compatible` independently. An installed plugin can be disabled. A package resolved from a parent workspace still needs a direct declaration. Compare `version` with `requiredVersion` when diagnosing a mismatch. The report never imports a package or runs a loader. `kiem doctor --json` includes the same inventory when a package is missing.

The `used` field reports evidence from the source tree. An uncertain Node loader export gives `null`. Kiem looks for Markdown pages, template attributes, custom Tailwind CSS and server exports without executing project code. Tailwind generates a stylesheet for every enabled page. Kiem cannot infer which utility classes your design depends on. Check pages visually when changing styles.

### Update or remove a feature

Run a preview first to review the package manager, files and blockers. Omit `--dry-run` to apply the changes.

```shell Terminal
kiem list --json
kiem update markdown tailwind --dry-run
kiem update markdown tailwind
kiem remove markdown --dry-run --json
```

`kiem update` aligns the named providers with the version of Kiem running in the project. It can repair missing packages and replace older exact pins. It leaves Kiem itself and disabled flags alone. Resolve custom dependency ranges and workspace links with your package manager.

`kiem remove markdown` will stop if a page still uses Markdown. Convert or move the page first and replace any `data-markdown` bindings. Check `blockers` in the preview for file and route details. A request route, API, action or unresolved loader export prevents removing the last server adapter. Migrate host-specific settings, redirects and custom themes before disabling their provider.

Removal preserves source files and shared dependencies. Kiem removes a direct exact development pin only when it finds no shared use in project scripts or sources. Review other tools and dynamic imports yourself. Run `kiem check` and `kiem build` after switching features.

When upgrading from a bundled release, keep your existing flags. Run `kiem add tailwind markdown cloudflare` if you use all three, or request only the features you need. Include `node` if you use the Node server. If the project belongs to a workspace, install the matching versions of the selected `@kiemlabs` packages using the workspace manager first. Kiem checks the installed name and version before loading a package. Development, checks and builds never install these packages.

If an install fails, Kiem tries to restore the manifest and lockfiles. Review any recovery message, run your package manager's install command to repair `node_modules`, then repeat `kiem add`. A conflicting version in your manifest needs an explicit edit before you retry.

```shell Terminal
kiem add node markdown --dry-run
kiem make page about
kiem make loader about
kiem make page signup
kiem make action signup
kiem make api signup
kiem make component Note
kiem make layout Shell
kiem make page 'notes/[slug]'
```

> A dynamic page generator also creates its `paths()` loader unless one exists. Use `kiem help make` for all generators.

If `src/pages/about.kiem` already exists, `kiem make page about/index --dry-run` reports a conflict. Both names map to `/about`. The same check runs before writing a page or API endpoint. It also catches routes that differ only by letter case or a parameter name, such as `notes/[slug]` and `notes/[id]`. Run `kiem check` to detect collisions that depend on the values returned by `paths()`.

## [Enable experimental Motion](#motion)

Run `npm run kiem -- version` inside your project. Motion requires `0.0.1-alpha.7` or later. Check [Motion](/motion/) for availability or [try it in the playground](https://play.kiem.build/#motion) without installing anything.

To upgrade a generated alpha.6 project, first check that `npm view @kiemlabs/kiem@0.0.1-alpha.7 version` returns `0.0.1-alpha.7`. Then keep the local `kiem` alias and pin the new version without regenerating your pages.

```shell Terminal · upgrade from alpha.6
npm install --save-dev --save-exact kiem@npm:@kiemlabs/kiem@0.0.1-alpha.7
```

In a compatible project, `kiem add motion` enables the compiler. Add a [scroll effect](/docs/styling/#motion) to the homepage, then inspect its CSS.

```shell Terminal · generated project
npm run kiem -- add motion
npm run kiem -- why / --motion --source
```

The first command sets `experimental.motion` in `kiem.config.json`. This is the complete file if you have no other settings.

```json kiem.config.json
{
  "experimental": {
    "motion": true
  }
}
```

Keep `experimental` an object. Set its `motion` key to `false` or remove the key to opt out. With Motion off, Kiem treats `data-scroll`, `data-reveal`, `data-motion` and `data-place` as ordinary HTML attributes. Check for existing uses of those names before enabling it.

## [Run and build](#serve)

`kiem dev` runs Vite. `kiem build` replaces Kiem’s output in `dist`. `kiem preview` serves the most recent build. Use `--port` (`-p`) to select a different local port and `--root` to work from a different directory.

```shell Terminal
kiem dev --port 5174
kiem build
kiem preview --port 4174
kiem build --root ./my-site
```

### Test on a phone

Dev and preview listen on `127.0.0.1` by default. To test on another device, choose the computer's Wi-Fi address. Replace `192.168.1.20` with that address. A bare `--host` listens on **all IPv4 interfaces**, including wired and VPN connections. A single IPv4 or unscoped IPv6 address selects just that address. Use `--port 0` to let the system choose a free port.

> Other devices can reach the server, read development files and invoke handlers. Use a trusted private network and test data. Stop the server with Ctrl+C when finished. These flags apply only to dev and preview.

1. Connect the phone and computer to the same network. Start `kiem dev` without flags. The computer's Wi-Fi address on port 5173 should be unreachable from the phone. Stop the server.
2. Run `kiem dev --host 192.168.1.20`. Open the printed Wi-Fi URL on the phone. Keep its exact address and port for form submissions. Edit a visible heading in the page template and confirm the phone reloads.
3. For a working [native form](/docs/forms/#start), run `npm run kiem -- dev --root examples/forms --host` from a built framework checkout. Open `/signup/` at the printed Wi-Fi URL, submit `sam@example.org` and check for `/thanks/`. This example sends no email.
4. Stop dev. Run `kiem build` then `kiem preview --host 192.168.1.20` in the same project and repeat the form check at the new port. Preview serves the last build. Rebuild to see edits.

If the phone cannot connect, check local firewall rules and Wi-Fi client isolation. A loopback URL points to the device opening it.

## [Format templates](#format)

Run `kiem fmt` on one file or scan `src` by default. Kiem uses two spaces, preserves literal content and keeps inline text together. Use `--check` to report differences without editing files.

```shell Terminal
kiem fmt src/pages/index.kiem
kiem fmt --check --json
```

> VS Code uses the same formatter with the editor’s indentation settings. Run Format Document or enable `editor.formatOnSave` for the `kiem` language.

## [Review template warnings](#lint)

`kiem lint` catches template errors and warns about missing image alternatives, duplicate IDs and redundant roles. Inside a form, look for [unsupported submit handlers](/docs/forms/#form) and [click buttons that can submit the form](/docs/state/#actions). Use `--fix` to remove redundant roles. Review button types and component spelling suggestions in the editor.

```shell Terminal
kiem lint
kiem lint --fix src/pages
kiem lint --deny-warnings --json
```

> Warnings normally exit with status `0`. `--deny-warnings` makes them fail CI. Template formatting and linting do not execute page loaders.

## [Include JavaScript and TypeScript](#scripts)

In a trusted project, install the optional tools locally. Use `--scripts` to run Oxfmt or Oxlint on `.ts`, `.js` and `.mjs` files alongside Kiem templates.

```shell Terminal
npm install -D oxfmt oxlint
kiem fmt --scripts --check
kiem lint --scripts --deny-warnings
```

> These commands run your project’s tools and configuration. Omit `--scripts` to check only `.kiem` files.

## [Try Kiem in VS Code](#editor)

Run these commands from the framework checkout after `npm ci`. Packaging needs the `zip` command. The second command installs the extension into an isolated profile and opens the starter. Replace `./starter` with your own project directory to work there.

```shell Terminal · repository root
npm run vscode:package
npm run ide -- ./starter
```

> In `src/pages/index.kiem`, use Go to Definition on `CounterDemo`. Change the tag to `CoutnerDemo` to see a diagnostic before saving. Use Quick Fix to restore the name. `Kiem: Check Project` and `Kiem: Why This Route` run the local CLI on saved files in a trusted workspace.

## [Follow a binding to its source](#navigation)

Click a link in the hover, use `F12` or hold `Cmd` on macOS or `Ctrl` on Windows and Linux while clicking a name. On a component tag this opens its `.kiem` file. Try the loop below with a matching `blog.page.ts` loader that returns a `posts` array.

```kiem src/pages/blog.kiem
<ul>
  <li data-each="post of posts">{{ post.title }}</li>
</ul>
```

> Follow `post` in the interpolation to the nearest matching `data-each` declaration. Follow `posts` to the page loader. For literal records, `title` can take you to the field in the first item. Save loader changes before navigating.

## [Connect an LSP client](#lsp)

Register `.kiem` files with the language ID `kiem`. Set the command to the local executable below and pass `--stdio` as its argument. Start it in the project directory. Keep standard input and output available for JSON-RPC.

```shell Terminal · project directory
./node_modules/.bin/kiem-lsp --stdio
```

> The server checks open templates without executing page loaders. It supports completion, hover, definitions, formatting and suggested fixes. Run `kiem check --json` to include actual loader data and rendered output.

## [Follow the output](#why)

`kiem routes` lists every generated path and request pattern. `kiem inspect` reports the source, loader and components. `kiem why` without a filter explains the render mode, scripts and styles. Combine filters, or omit the route to compare every page.

```shell Terminal
kiem routes
kiem inspect / --json
kiem why
kiem why / --js
kiem why / --css
kiem why / --motion --source
kiem why / --server
kiem why / --server --css --js --json
```

> Sizes are direct, uncompressed bytes. Read `clientFeatures` in the JSON report to see which [runtime features](/docs/state/#bundle) the page uses. Static routes report bindings that actually rendered. Request routes show possible template dependencies.

Use `--motion` for preset counts, CSS bytes and template locations. Add `--source` to print the generated rules. With `--json`, read `routes[].motion` and its optional `css` field. [How Kiem selects presets](/docs/styling/#motion-css) explains why a request route reports an upper bound.

You can paste a quoted path like `kiem inspect '/about/?ref=home#team'`. The `inspect`, `why` and `check` commands use only the path and drop the query and fragment from their diagnostics. A missing route returns `ROUTE_NOT_FOUND`. If there is a single close match, Kiem suggests it. Use `kiem routes` to see all paths.

## [Check local links](#links)

Use `--links` to resolve page links, anchors, form actions and direct asset references against production output. Set `site` in `kiem.config.json` to include absolute links to your own origin. The report names the rendered HTML line and omits query values.

```shell Terminal
kiem check --links
kiem why / --links
kiem inspect / --links --json
```

Kiem checks the fallback `img[src]`, width and density candidates in `img[srcset]` and `picture > source[srcset]`, and `meta[property="og:image"]` content. Relative URLs resolve from the public page URL or its base URL. With `trailingSlash: "never"`, `href="info"` on `/shows/next` points to `/shows/info`. Direct script and stylesheet budgets use the same rule. A passing check confirms local references, not image dimensions, descriptor syntax or browser selection.

Links and GET forms need a readable destination. A link to a POST-only API fails with `BROKEN_LINK`. Submit buttons can override `action` and `method` with `formaction` and `formmethod`, including buttons associated by `form="id"`.

A POST form with an empty or omitted action submits to its own page. The checker looks for a Kiem POST handler first. A static page or GET-only endpoint alone fails with `BROKEN_LINK`. An absolute URL on another origin stays outside the check. If your [host forwards the POST](/docs/deployment/#host-actions), declare its exact path in `hostActions` in `kiem.config.json`.

Use literal paths such as `"/api/contact/"`. The resolved pathname must match, including case and the final slash. Use letters A–Z or a–z, digits, dots, underscores, hyphens and tildes within each segment. Omit patterns, encoded characters, query strings and fragments. The declaration applies only to POST. A link, image or GET form pointing to that path still needs its own destination.

In `check --links --json`, look under `routes[].links` for `kind: "host"`, `method: "POST"`, `target` and the generated HTML `line`. Kiem handlers have `kind: "request"`. The checker reads rendered form actions, so a call to `fetch()` alone creates no entry.

> External URLs are never fetched. The whole-project check skips request bodies and cannot validate anchors in them.

## [Check SEO and sharing metadata](#seo)

Run `kiem check --seo` to review the HTML after layouts and loaders have supplied their values. If two articles inherit the same title, `SEO_DUPLICATE_TITLE` names both routes. Pass a page-specific title to the [layout](/docs/layouts/#fill) and run the check again. Selecting one route still compares it with the rest of the site.

```shell Terminal
kiem check --seo
kiem check / --seo
kiem check --links --seo --deny-warnings --json
```

- Check for one nonempty title, a meta description and one absolute HTTP(S) canonical link in the head. A shared canonical can be intentional for duplicate content. Review the routes before changing it.
- `SEO_MISSING_OG` lists the missing Open Graph properties together. Include `og:title`, `og:type`, `og:url` and `og:image`. Make the two URLs absolute and keep `og:url` consistent with the canonical. Pages can share a preview image.
- Kiem parses inline JSON-LD as JSON. It does not validate the vocabulary or require structured data.

Warnings pass by default. Add `--deny-warnings` to fail on them in CI. With `--json`, read `diagnostics` for routes, generated HTML lines and hints. The `seo` field counts checked and skipped routes. Kiem skips request routes, error documents and pages with a robots meta tag specifying `noindex` or `none`. The check cannot see deployment headers or confirm indexing.

## [Run CI checks locally](#ci)

Run these commands from your generated project before pushing. The first two check source files without writing. The last two execute trusted project code to inspect links and the homepage’s production output.

```shell Terminal · generated project
npm run kiem -- fmt --check
npm run kiem -- lint --deny-warnings
npm run kiem -- check --links
npm run kiem -- check / --static --max-js 0
```

> The zero-byte budget fits the minimal template. For the demo counter, use `--max-js 5kb`. Use `npm run --silent kiem -- lint --deny-warnings --json` to collect structured diagnostics.

## [Set budgets](#check)

`kiem check` exits with `1` on a violation. `--static` rejects request rendering, API endpoints and page actions. `--max-js` limits **direct, uncompressed JavaScript per route**. It accepts raw bytes, `kb`, `kib`, `mb` and `mib`.

Suppose your page loads a 21 B module that imports another 5,003 B. The two files contain 5,024 B of source. A 50 B budget passes because the HTML references only the 21 B entry. Kiem counts the whole entry, including any code already bundled into it. It does not follow imports or run the entry to discover scripts inserted at runtime. Compression and browser caching can change actual network transfer.

Use `kiem why / --js` to see the Kiem runtime, direct application scripts and inline handlers. Repeated links to the same script URL count once per page. Each page using that script carries its own budget. A directly referenced external script has an unknown size. Kiem never fetches it and fails the budget check.

On a static page, inline `<script>` blocks with `type="application/json"` or `type="application/ld+json"` contain data. Kiem preserves them in the HTML and excludes them from the JavaScript budget. Executable scripts, inline event handlers and script references with `src` still count. Request pages may emit different scripts for each response, so a budget can fail with `UNMEASURED_JS` even if one response only contains JSON.

> A passing budget says nothing about JSON validity. Use literal JSON or [bind a loader object with data-json](/docs/templates/#bindings). Kiem rejects a JSON script containing only a template interpolation such as `{{ metadata }}`. Parse the rendered block separately to verify its contents.

In `--json` output, read the top-level `jsMeasurement` alongside each route’s `jsBytes`, `scripts` and `unmeasuredScripts`. The scope is `direct`, the unit is `bytes` and compression is `none`. Both `followsImports` and `executesScripts` are `false`. A static route with excluded data includes `dataBlocks` with each block’s media type and byte count. The contents stay in the HTML.

```shell Terminal · demo project
kiem check / --static --max-js 5kb
kiem check / --max-js 0 --json
```

> The counter intentionally fails the final command. Its JSON result includes `violations` and a matching `kiem why` command.

## [Diagnose the project](#doctor)

Run `npm run --silent kiem -- version --json` to identify the installed framework. The `version`, `--version` and `-v` forms all return `command` set to `"version"` and the same package version. These commands work without a project. A source checkout may include changes since the last release, so include its Git commit when reporting an issue.

`kiem doctor` checks the site origin, Cloudflare domain, Markdown setup and adapters. It reads page exports and API filenames without importing handlers. A named POST action or a literal request render mode requires an adapter, even if the page ships zero JavaScript.

In JSON, `serverRequirements` gives each route, source file, reason and follow-up command. An `unknown` reason means a computed mode or indirect export needs a closer look. Use `kiem why /signup --server` on a trusted project to resolve it. Run [`kiem check --static`](/docs/deployment/#requirements) before publishing only the client folder.

The JSON report lists `pages` and `endpoints` relative to `src/pages/`. Check `runtime.name` and `runtime.version` before comparing builds. For scripts, suppress npm’s banner with `--silent`. Use `kiem check` when you are ready to run project code.

```shell Terminal
kiem doctor
npm run --silent kiem -- doctor --json
kiem --version
```
