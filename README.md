<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/kiem-dark.svg">
  <img alt="Kiem" src="brand/kiem.svg" width="238">
</picture>

# Start with HTML. Grow from there.

[![Sponsor ElianCodes on GitHub](https://img.shields.io/badge/Sponsor-ElianCodes-143d30?logo=githubsponsors&logoColor=ea6d9e&labelColor=253e35)](https://github.com/sponsors/ElianCodes)

Kiem builds static HTML by default. Share a layout across pages, add state to a single component or render one route per request. Use `kiem why` to see which choices send JavaScript to the browser.

[Start a project](packages/create-kiem/README.md) · [Meetup tutorial](https://kiem.build/guide/) · [Motion](https://kiem.build/motion/) · [CLI](https://kiem.build/docs/cli/) · [Website](site/README.md) · [Design principles](docs/design-principles.md) · [Compiler internals](docs/internals.md) · [Markdown blog](examples/blog) · [Forms and APIs](examples/forms) · [Node](examples/node) · [Cloudflare + Tailwind](examples/cloudflare)

## Create a site

Use **Node.js 22.18+** and npm. Run this in the parent directory of your new site.

```sh
npm create kiem my-site
```

To select the release channel explicitly, run `npm create kiem@alpha my-site`.

Use the arrow keys to choose **Minimal** for a static homepage or **Demo** for a working counter. Toggle integrations with **Space** and confirm with **Enter**. Press **Esc** to go back or **Ctrl+C** to cancel. Choose whether to initialize Git and install dependencies. If you skip installation, run `npm install` inside `my-site` before starting the dev server.

```sh
cd my-site
npm run dev
```

Open the URL Vite prints. Edit `src/pages/index.kiem` and save to see the result. The [meetup guide](https://kiem.build/guide/) and [CLI reference](https://kiem.build/docs/cli/) live on kiem.build.

The generator pins [@kiemlabs/kiem](https://www.npmjs.com/package/@kiemlabs/kiem) under the local name `kiem`. To add Kiem to an existing project, run `npm install --save-dev kiem@npm:@kiemlabs/kiem@alpha`. If npm cannot find the generator, check `npm view create-kiem@alpha version` or use the [source checkout](#run-from-a-source-checkout).

Inspect the homepage in a second terminal inside `my-site`. The minimal template sends 0 B of JavaScript. The demo adds a small module for the counter. Kiem removes unused bindings from each production page and reuses the same file across pages that need the same features.

```sh
npm run kiem -- why / --js --css
npm run kiem -- inspect / --json
npm run kiem -- check / --static
npm run kiem -- doctor
npm run build
```

Try the generators to add an about page, a component and a layout.

```sh
npm run kiem -- make page about
npm run kiem -- make component Card
npm run kiem -- make layout Shell
```

Throughout this guide, `kiem …` means `npm run kiem -- …`. Try `kiem help make` or `kiem check --help` for command-specific examples. For scripts, `npm run --silent kiem -- inspect / --json` prints a single JSON result without npm's banner.

## One file at a time

Start with `src/pages/index.kiem`. A complete HTML document works too. Kiem wraps fragments in a basic document.

```html
<main>
  <h1>Talks in {{ city }}</h1>
  <ul>
    <li data-each="talk of talks">
      <a data-bind-href="talk.url">{{ talk.title }}</a>
    </li>
  </ul>
</main>
```

Place data beside it in `src/pages/index.page.ts`. JavaScript and MJS loaders work too.

```ts
export function load() {
  return { city: 'Gent', talks: [{ title: 'HTML first', url: '/talks/hello' }] }
}
```

Run `kiem make page 'talks/[slug]'` to generate that route and its `paths()` loader. A static route with parameters needs one object per path, such as `[{ slug: 'hello' }]`.

- **Markup** lives in `src/pages/*.kiem` or `.html`. Directories become URL segments, and `index` maps to the parent. Close non-void tags explicitly.
- **Bindings** use property paths. Text and attribute substitutions are escaped. Add `data-if="visible"` for a condition, `data-text="title"` for text replacement or `data-bind-disabled="busy"` for a boolean attribute.
- **Components** live in `src/components/Name.kiem`. Use `<Card title="Hello">Body</Card>` with `<article><h2>{{ props.title }}</h2><slot /></article>` inside Card. Use `data-bind-title="talk.title"` for a computed prop. Props stay in the component. Slot content keeps the caller's data.
- **Assets** in `public/` are copied to the site root. Reference them with root-relative URLs. Kiem reserves `/_kiem/`.
- **Markdown** pages under `src/pages` require `kiem add markdown`. A static loader can also return `markdown(source)` for a `data-markdown` container. Use trusted author content only. [See the example](site/src/content/docs/styling.md).

## Reuse a layout

`kiem make layout Shell` creates a full HTML document in `src/layouts/Shell.kiem`. It reads `{{ props.title }}` and includes one default `<slot />` in the body. Add `<slot name="head" />` just before `</head>` to accept optional metadata. Then replace `src/pages/about.kiem` with this page.

```html
<Shell title="About">
  <template slot="head">
    <meta name="description" content="Meet the team behind our events.">
  </template>
  <h1>About our meetup</h1>
  <p>We meet in Gent on the first Thursday of every month.</p>
</Shell>
```

Use the layout as the only root element of a page. Named slots also work in components. Put fallback content inside a slot, such as `<slot name="label">Details</slot>`. The [documentation layout](site/src/layouts/DocsShell.kiem) and [docs index](site/src/pages/docs/index.kiem) use a named slot to load search only on the index.

## Add a little state

This is the complete [counter](starter/src/components/Counter.kiem). Each instance owns its state. In the demo, remove the component from the homepage to drop its runtime.

```html
<div class="counter" data-state='{"count":0}'>
  <output data-value="count" aria-label="Count">0</output>
  <button data-on-click="count++">Add one</button>
  <button data-on-click="count = 0">Reset</button>
</div>
```

Use flat JSON state. `data-value` updates text. Put `<p data-show="count >= 3">Leave time for questions.</p>` inside the counter to show a reminder at three. Kiem sets the initial visibility in HTML and updates it on each click. [Visibility conditions](https://kiem.build/docs/state/#visibility) accept a key, its negation or one comparison with a literal.

Click actions support numeric steps, boolean inversion and assigning a JSON literal of the same type. Kiem parses these operations without evaluating JavaScript strings.

For two-way input, bind `data-model` to a key of the matching type. See the [interactive workshop pass](site/src/components/GuestPass.kiem) for a complete example.

| State value | Controls |
| --- | --- |
| String | Text, search, email, telephone and URL inputs, textarea, single select, radio with an explicit value |
| Number | Number and range inputs |
| Boolean | Checkbox |

## Try Motion (experimental)

[Open the prints in the playground](https://play.kiem.build/#motion). Scroll until the second print starts to appear. Stop, then scroll back up. The print follows you. Switch off **Settings → Motion** to see the same page without the effect.

Motion is off by default. In a project with Kiem `0.0.1-alpha.7` or later, run `npm run kiem -- add motion`. This sets `experimental.motion` to `true` in `kiem.config.json`. [Check your installed version or upgrade](https://kiem.build/docs/cli/#motion) if the command is missing.

Add `data-scroll="fade-up"` to a figure below the first screen of your homepage.

```html
<figure data-scroll="fade-up">
  <img src="/graslei.jpg" alt="Boats moored along the river">
  <figcaption>Graslei, Ghent</figcaption>
</figure>
```

Put your photo in `public/graslei.jpg`. Run `npm run kiem -- why / --motion --source` to inspect the CSS. On a static page, one photo and a hundred photos share the same rule. Remove the last use and the rule disappears. Motion adds no browser JavaScript. The photo stays visible with reduced motion or without support for scroll timelines.

[Explore the presets](https://kiem.build/docs/styling/#presets) or [add a seventh stop to the Ghent walk](https://play.kiem.build/#stack).

## Choose a deployment target

For a static host, run `kiem check --static`, then `kiem build` and serve **only `dist/client/`**. Request rendering, form submissions handled by Kiem and API endpoints need the Node or Cloudflare adapter. Keep server code and project metadata outside the public directory. Use `kiem preview` to try the last build locally.

- Create a static `src/pages/404.kiem` to generate `dist/client/404.html`. Configure your static host to serve it for missing paths with status 404. See [Error pages](https://kiem.build/docs/error-pages/) for a complete template, host settings and 404 or 500 responses from request loaders.
- Create a static `src/pages/500.kiem` to generate `dist/client/500.html`. Node and Workers return it with HTTP 500 for uncaught request page errors. Development still shows diagnostics. [Test a failing loader](https://kiem.build/docs/error-pages/#test-500).
- Add `"site": "https://example.com"` to `kiem.config.json` for a sitemap of static URLs and a `robots.txt` pointing to it. Request routes and error pages are excluded. Your own files in `public/` take precedence. See the [website configuration](site/kiem.config.json).

For a static Netlify site, run `kiem add netlify` and use `dist/client/` as the publish directory. For static Vercel output, run `kiem add vercel`. The build stages the prebuilt project under `dist/.vercel/output/`. See [the adapter guide](site/src/content/docs/deployment.md) for limitations.

### Render on request

For request rendering, run `kiem add node` or `kiem add cloudflare`. A route opts in through its own loader. Leave the exports off every other page for static output.

```ts
// src/pages/hello.page.ts
import type { RequestContext } from 'kiem/types'

export const render = 'request'

export function load({ request, headers }: RequestContext) {
  const query = new URL(request.url).searchParams
  const name = query.get('name') || 'world'
  if (query.get('format') === 'json') return Response.json({ name })
  headers.set('Cache-Control', 'private, no-store')
  return { name }
}
```

Pair this with `<h1>Hello, {{ name }}!</h1>` in `src/pages/hello.kiem`. Visit `/hello/?name=Ada` for HTML and `/hello/?name=Ada&format=json` for JSON. GET and HEAD call the request loader. Returning data renders the page with the headers you set. Returning a Web `Response` bypasses the template and supplies its own status, headers and body. HEAD omits the body.

### Handle a form on a static page

Keep a blog static and handle a signup on the same URL. In a generated project, run `kiem add node` (or `kiem add cloudflare`), `kiem make page signup` and `kiem make action signup`. Add this to the body of `src/pages/signup.kiem`.

```html
<form method="post">
  <label>Email <input type="email" name="email" required></label>
  <button type="submit">Sign up</button>
</form>
```

GET serves the generated HTML. POST calls the exported `POST` function in `src/pages/signup.page.ts`. The generated handler reads `request.formData()`, rejects an empty email with status 422 and returns a Web `Response`. Add your own storage before confirming a subscription. If the page already has a loader, add the export there. The generator leaves existing files intact.

For a separate JSON endpoint, `kiem make api status` creates `src/pages/api/status.ts` with a `GET` handler. Visit `/api/status` to see `{"ok":true}`. Each method returns a `Response`. A standalone API needs no template.

Try the [signup page](examples/forms/src/pages/signup.kiem), [page action](examples/forms/src/pages/signup.page.ts) and [API](examples/forms/src/pages/api/signup.ts) from the framework checkout. The page action redirects to `/thanks/` on success. The API accepts the same form data at `/api/signup` and responds with JSON. Both validate input without saving addresses.

```sh
npm run kiem -- why /signup --server --root examples/forms
npm run kiem -- check /signup --max-js 0 --root examples/forms
npm run kiem -- dev --root examples/forms
```

Open `/signup/` on the printed URL. The form works with browser JavaScript disabled. A zero-byte JS budget passes. A `--static` check fails because POST still needs a server.

### Run the adapter examples

Both projects below work from the framework checkout after `npm run build`.

```sh
npm run kiem -- build --root examples/node
node examples/node/dist/server.mjs
```

The Node server defaults to `127.0.0.1:3000` and accepts `HOST` and `PORT`. Try `/hello?name=Elian`. Stop the process before running the next example.

```sh
npm run kiem -- build --root examples/cloudflare
npm run kiem -- preview --root examples/cloudflare
```

The Cloudflare example submits a plain GET form to `/plant`. Set `"cloudflareDomain": "example.com"` alongside `"cloudflare": true` in `kiem.config.json` to configure a custom hostname. Kiem generates `dist/wrangler.jsonc` and adds `dist/worker.mjs` for request rendering, APIs or page actions. Preview runs the fetch handler locally. With Wrangler installed, run `wrangler dev --config examples/cloudflare/dist/wrangler.jsonc` to exercise the Workers runtime locally. Review the generated name before any deployment. Kiem never deploys automatically.

### Tailwind CSS

Run `kiem add tailwind` in a project. Write full utility classes in markup. Kiem scans the source tree, compiles Tailwind v4 and links `/_kiem/tailwind-<hash>.css` in production. Run `kiem why / --css` to see the generated URL and size. Put custom `@theme` declarations in `src/styles/tailwind.css`. Kiem handles the base import. See [the example theme](examples/cloudflare/src/styles/tailwind.css).

### Upgrade a project using optional packages

A plain install keeps Tailwind, Markdown and deployment adapters out of the dependency tree. When upgrading an earlier project, keep its config and request all the features you use, including `node` or `cloudflare` if enabled. For example, to migrate both together, run

```sh
npm run kiem -- add tailwind markdown --dry-run
npm run kiem -- add tailwind markdown
npm run kiem -- doctor
```

The preview shows the matching versions. The second command installs missing packages and preserves existing settings. In a workspace, use its package manager to add the matching versions of `@kiemlabs/tailwind` and `@kiemlabs/markdown` to the project before repeating the command. Read the [CLI guide](https://kiem.build/docs/cli/#extend) for recovery steps.

## CLI reference

| Command | Result |
| --- | --- |
| `kiem create my-site` | Choose a template and answer yes or no for each integration, Git and dependency installation |
| `kiem create my-site --yes --template demo --add tailwind --install` | Set up a demo with Tailwind and dependencies without prompts |
| `kiem list --json` | Inspect enabled features, declared packages, installed versions and active adapters |
| `kiem update markdown` | Align a provider with the installed framework. Preview with `--dry-run` |
| `kiem remove markdown` | Disable an unused feature and remove its pin. Check blockers with `--dry-run` |
| `kiem add cloudflare tailwind` | Enable features in `kiem.config.json`. Also accepts `node`, `netlify`, `vercel`, `markdown` and `motion` |
| `kiem add motion` | Enable experimental Motion for this project |
| `kiem make page about` | Create a page without overwriting existing files |
| `kiem make component Card` | Create a reusable component |
| `kiem make layout Shell` | Create a document shell with a title prop and a default slot |
| `kiem make loader about` | Add the neighboring TypeScript data loader |
| `kiem make action signup` | Create a POST handler for an existing `.kiem` or `.html` page with no loader |
| `kiem make api status` | Create a JSON endpoint at `/api/status` |
| `kiem dev`, `kiem build`, `kiem preview` | Develop, generate production output or run the last build |
| `kiem routes` | List route paths, rendering modes, declared methods and JS bytes |
| `kiem inspect /` | Trace a route to its page, loader and components |
| `kiem why`, `kiem why /` | Explain every route or focus on a single page |
| `kiem why / --js` | Trace component paths, runtime features and authored scripts |
| `kiem why / --css` | Show direct stylesheets, inline style blocks and generated Tailwind CSS |
| `kiem why / --motion --source` | Show the selected presets, template locations, byte count and generated CSS |
| `kiem why / --server` | Explain which page or loader determines the render mode |
| `kiem why / --links` | List local destinations from generated HTML with line numbers |
| `kiem check --links` | Fail on broken local links, anchors or referenced files in static pages |
| `kiem check --seo` | Warn about missing or repeated titles and canonicals, empty descriptions, incomplete Open Graph previews and invalid JSON in JSON-LD scripts |
| `kiem check / --seo --deny-warnings` | Fail on warnings for one route while comparing it with the other static pages |
| `kiem check / --static --max-js 0` | Require a static homepage with zero direct JS, as in the minimal template |
| `kiem fmt --check` | Report unformatted templates without writing files |
| `kiem lint --deny-warnings` | Fail on template warnings as well as errors |
| `kiem lsp --stdio` | Start the Kiem language server on standard input and output |
| `kiem doctor` | Show the active toolchain and feature switches without running project loaders |

Combine filters such as `--js --css`. Run `kiem why --help` for examples. The JSON result includes `routes` with byte counts and `reasons` keyed by path. A failed budget check also suggests a matching `why` command.

Use `--dry-run` on create, add and make. Non-server commands support `--json`. Run `npm run --silent kiem -- version --json` to identify your installed version. Failed checks exit with status 1. Builds replace Kiem's generated `dist` directory, including any manual edits inside it.

The [JS budget](https://kiem.build/docs/cli/#check) counts direct, uncompressed scripts on each page. Imports and code inserted at runtime can add more bytes. Look for `jsMeasurement` in the report to check what the CLI measured.

### Format and lint

`kiem fmt` rewrites `.kiem` files under `src/`. Narrow the selection with paths, for example `kiem fmt src/pages/index.kiem src/components`. The formatter keeps inline text boundaries, quoted values and whitespace-sensitive blocks such as `<pre>` intact.

`kiem lint` checks templates without running page loaders. It warns about missing image alt text, repeated literal IDs and redundant roles. `kiem lint --fix` removes redundant roles where safe. Review component name suggestions in the editor. Warnings pass by default. For CI, run `kiem fmt --check` and `kiem lint --deny-warnings`.

To include `.ts`, `.js` and `.mjs` files, install the optional tools in the project and opt in with `--scripts`. These commands run project-local tools and their configuration.

```sh
npm install -D oxfmt oxlint
npm run kiem -- fmt --scripts --check
npm run kiem -- lint --scripts
```

Remove `--check` to format files. Add `--fix` to lint to apply fixes. Use `kiem check` to verify loader data and rendered markup.

### Diagnostics for people and agents

[Build with AI](https://kiem.build/docs/build-with-ai/) connects Cursor, Claude Code, VS Code or Codex to the matching docs and walks through a local check. Use the [Kiem skill and project instructions](skills/kiem/) independently. The [Playground walkthrough](docs/build-with-ai.md) shows how to check one explicitly selected public template and JSON fixture with `validate_template`. You can also [create or read a Playground link through MCP](docs/playground-mcp.md). These tools receive the source remotely. Keep private data in your local project.

[Local MCP tools](docs/local-mcp.md) can read diagnostics, inspect routes and explain JavaScript costs over stdio. Start with `kiem mcp --help` to check availability. Running project code requires explicit workspace trust.

Run `npm run kiem -- check` to see the error code, file and highlighted range. For example, if `UNKNOWN_PROPERTY` underlines `posts.title` inside `data-each="post of posts"`, use `post.title` to read the current item.

Run `npm run --silent kiem -- check --json` for one JSON object on stdout. A failed check exits with 1. Read every entry in `diagnostics` when `diagnosticsVersion` is 1. Follow `related` locations to inspect the loader or template. A passing check exits with 0 and an empty array. A successful `lint --json` can still contain warnings. The `fmt` and `lint` reports list selected files in `files` and actual writes in `changed`.

TypeScript integrations can import `Diagnostic` and `DiagnosticReport` from `kiem/types`. The [JSON Schema](diagnostics.schema.json) is packaged at `kiem/diagnostics.schema.json`. A failed constraint check keeps the summary code `CONSTRAINT`. Read the individual diagnostics for codes such as `JS_BUDGET` and `BROKEN_LINK`.

Source positions use one-based lines and UTF-16 columns with an exclusive end. If `origin` is `source` and an `edit` is present, verify the current range matches `edit.before` before replacing it with `edit.after`. Recheck after each change. For `generated` output, fix the source and rebuild. In development, request `Accept: application/json` to inspect a failing route. See [Diagnostics](https://kiem.build/docs/diagnostics/) for a worked example.

## Community

- [Ask a question](https://github.com/Kiemlabs/kiem/discussions/new?category=q-a) about a project or share a small [playground](https://play.kiem.build/) example.
- [Discuss an idea](https://github.com/Kiemlabs/kiem/discussions/new?category=ideas) or [show what you built](https://github.com/Kiemlabs/kiem/discussions/new?category=show-and-tell).
- [Search issues](https://github.com/Kiemlabs/kiem/issues?q=is%3Aissue) or [open a report](https://github.com/Kiemlabs/kiem/issues/new/choose) for a bug, a documentation problem or a specific feature request.

## Run from a source checkout

To try the latest generator before its npm release, start at the repository root. The [local generator](packages/create-kiem/README.md) links your project to that checkout with a relative `file:` dependency. Keep the two directories together.

```sh
npm ci
npm run build
node packages/create-kiem/index.mjs my-site --yes --install
cd my-site
npm run dev
```

In `my-site`, `npm run build` builds your site. In the repository root it compiles Kiem itself. The checkout defaults to the bundled starter. Run `npm run dev` there to skip generation, or use `npm run kiem -- dev --root examples/node` after building to select an example.

Run `npm test` at the repository root for the framework suite. `npm run demo` builds the starter and writes an offline tour to `starter/dist/preview.html`. Measure the independent production pages in `starter/dist/client`. Each push to `main` updates the [release PR](docs/releasing.md). Merging that PR triggers publication.

### Choose the runtime

After `npm ci`, run these commands from the repository root. Bun and Deno are experimental. The [runtime notes](docs/internals.md#runtime-checks) cover permissions and remaining installation limits.

| Runtime | Compile Kiem | Start the starter | Verify the actual runtime |
| --- | --- | --- | --- |
| Node | `npm run build` | `npm run dev` | `npm run kiem -- doctor` |
| Bun | `bun --bun run build` | `bun --bun run dev` | `bun --bun run kiem doctor` |
| Deno | `deno task build` | `deno task dev` | `deno task kiem doctor` |

## Test the editor locally

Run `npm run vscode:package` and `npm run ide -- ./starter` from the framework checkout after installing dependencies. This opens a separate VS Code profile. Try Go to Definition on `CounterDemo` in the homepage and change the name to `CoutnerDemo` to see a Quick Fix.

The [VS Code extension](packages/vscode/README.md) includes the language server, syntax highlighting and snippets. Try **Format Document** or Cmd-click a component (Ctrl-click on Windows or Linux). In `{{ post.title }}`, follow `post` to the loop declaration or click the hover link to open the saved loader. A literal `title` can link directly to the key in the first item. In a trusted workspace, **Kiem: Check Project** and **Kiem: Why This Route** use the local CLI on saved files and can execute loaders.

Other editors can start `./node_modules/.bin/kiem-lsp --stdio` in an installed project. Register `.kiem` with language ID `kiem`. The server provides completion, navigation, formatting, diagnostics and Quick Fixes on unsaved documents without executing loaders.

## Work on kiem.build

The [website](site/README.md) runs the framework in this monorepo. Use `npm run site:dev` to browse the homepage, `/guide/`, `/docs/` and `/examples/`. Use `npm run site:check` to verify static rendering and the JS budgets. `npm run site:build` writes the production files and `site/dist/preview.html`.

| What to edit | Source |
| --- | --- |
| Browser playground for play.kiem.build | [Separate Kiem app](apps/playground/README.md) |
| VS Code extension and language server | [Extension](packages/vscode/) and [LSP](src/lsp.ts) |
| Compiler, CLI, runtime and adapters | [src](src/) and [bin](bin/) |
| Generator and project templates | [create-kiem](packages/create-kiem/) and [templates](templates/) |
| Shared guide and snippets | [Markdown tutorial](starter/src/content/guide.md) and [guide.page.ts](starter/src/pages/guide.page.ts) |
| Marketing and live examples | [Homepage](site/src/pages/index.kiem) and [examples](site/src/pages/examples.kiem) |
| Searchable documentation and topic pages | [Markdown articles](site/src/content/docs/), [templates](site/src/pages/docs/) and [navigation](site/src/shared/reference.ts) |

Run `npm run build` after editing shared starter files. The [sync script](scripts/site.mjs) refreshes the generated copies used by the website.

## Current limitations

The template syntax and configuration may change. The compiler checks common structural errors, with no claim of full HTML conformance. The JS budget measures direct scripts before compression. Request-route checks use potential client code and skip calling the request loader. Read the [internals and trade-offs](docs/internals.md) before relying on the output. The [cross-framework measurements](docs/benchmarks.md) describe their test fixture and build snapshot.

Run `npm run bench` to measure a 500-page build and the compiled Node request handler. The [benchmark notes](docs/internals.md#reproduce-the-benchmarks) detail the fixture, measurements and exclusions.

## License

[MIT](LICENSE)
