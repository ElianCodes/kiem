# Getting *started.*

Build a meetup schedule with two talks, a counter for each speaker and a page for every talk. Use [`kiem why`](#why) to find out which pages need JavaScript.

## [Create a project](#start)

Already have a project? Skip to [creating a page](#pages). Otherwise, use Node.js 22.18 or newer and npm. Start in a directory where `my-site` does not yet exist.

Choose **minimal** for this tutorial. It starts with one page and no browser JavaScript. Choose **demo** if you want to try a counter first. You can skip all integrations for now. Git is optional.

<fieldset class="install">
<legend>Choose your tools</legend>
<input id="setup-npm" type="radio" name="setup" checked>
<label for="setup-npm">npm</label>
<input id="setup-pnpm" type="radio" name="setup">
<label for="setup-pnpm">pnpm</label>
<input id="setup-yarn" type="radio" name="setup">
<label for="setup-yarn">Yarn</label>
<input id="setup-bun" type="radio" name="setup">
<label for="setup-bun">Bun</label>
<input id="setup-deno" type="radio" name="setup">
<label for="setup-deno">Deno</label>

<div class="setup-npm">

```shell
npm create kiem my-site
```

Accept dependency installation. If you skip it or your version has no prompts, run `npm install` inside `my-site` before starting the server.

```shell
cd my-site
npm run dev
```

</div>

<div class="setup-pnpm">

Skip the installation prompt to install dependencies separately.

```shell
npm create kiem my-site
cd my-site
npm install
pnpm --config.verifyDepsBeforeRun=false run dev
```

Use pnpm 12 to run scripts after npm installs the project. The flag keeps pnpm from reinstalling dependencies. Try `pnpm --config.verifyDepsBeforeRun=false run check` in a second terminal.

</div>

<div class="setup-yarn">

Skip the installation prompt to install dependencies separately.

```shell
npm create kiem my-site
cd my-site
npm install
yarn run dev
```

Use Yarn Classic with npm’s local `node_modules`. Run `yarn run build` and `yarn run check` to verify the generated project.

</div>

<div class="setup-bun">

Skip the installation prompt to install dependencies separately.

```shell
npm create kiem my-site
cd my-site
bun install
bun --bun run dev
```

**Experimental.** Bun runs the compiler and CLI. The new project needs registry access or a populated cache. If installation fails, run `npm install` in `my-site` and then `bun --bun run dev`.

</div>

<div class="setup-deno">

Skip Git and installation if prompted. This command runs without subprocess permissions.

```shell
deno run --allow-read --allow-write npm:create-kiem@alpha my-site
cd my-site
deno install
deno task dev
```

**Experimental.** Run the generator with Deno to include native tasks in `deno.json`. These tasks allow environment access and native modules, so use a trusted project. Try `deno task kiem routes` in a second terminal.

</div>

</fieldset>

If npm cannot find the generator, check `npm view create-kiem@alpha version` or try the [source checkout](#checkout).

<details id="checkout">
<summary>Start from a Kiem source checkout</summary>

Run these commands at the repository root. This version of the generator links `my-site` to the local framework using a relative `file:` dependency. Keep the two directories together.

```shell
npm ci
npm run build
node packages/create-kiem/index.mjs my-site --yes --install
cd my-site
npm run dev
```

To work directly on the bundled starter, run `npm ci` and `npm run dev` at the repository root. Paths in the tutorial are then relative to `starter/`. The checkout uses `npm run build` to compile Kiem itself.

</details>

Open the address Vite prints, usually `http://127.0.0.1:5173/`. Leave the server running and open a second terminal in `my-site` for the next steps.

Edit `src/pages/index.kiem` to change the homepage. Keep this guide open alongside your project. Check your toolchain and look for the `/` route in the second terminal.

```shell
npm run kiem -- doctor
npm run kiem -- routes
```

The examples below use `npm run kiem --` to run the local CLI. For Bun use `bun --bun run kiem`. For a Deno starter use `deno task kiem` for CLI commands and `deno task dev` or `deno task preview` to start a server with network access.

<aside class="note offline">

**Reading the offline preview?** You can browse the entire guide here. The example routes appear in your dev server as you create them. The preview bundles the home page and guide together. The standalone `/guide` ships 0 B of JavaScript.

</aside>

## [Create a page](#pages)

```shell
npm run kiem -- make page meetup
```

Replace the generated file with this fragment. Kiem supplies the document shell, including the viewport and title. You can also write a complete HTML document when you want to control the head.

```kiem src/pages/meetup.kiem
<main>
  <h1>Meetup in Gent</h1>
</main>
```

Visit `/meetup/`. You should see “Meetup in Gent”. Edit the heading and save to see the page reload.

Directories become URL segments. Both `.kiem` and `.html` work. An `index` file maps to its parent, so `src/pages/about/index.kiem` serves `/about/`. Keep one page per URL.

## [Load the schedule](#data)

A loader is a file next to the page with the same base name. Generate one, then replace its contents with the two talks below.

```shell
npm run kiem -- make loader meetup
```

```ts src/pages/meetup.page.ts
export const talks = [
  { slug: 'html', title: 'HTML first', start: '18:00', lab: true },
  { slug: 'css', title: 'CSS grids', start: '19:00', lab: false }
]

export function load() {
  return { city: 'Gent', talks }
}
```

Replace the page with this list. Each key that `load()` returns is available by name. We also export `talks` so we can reuse the list for [the individual talk pages](#paths).

```kiem src/pages/meetup.kiem
<main>
  <h1>Meetup in {{ city }}</h1>
  <article data-each="talk of talks">
    <h2 data-text="talk.title"></h2>
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
    <strong data-if="talk.lab">Workshop</strong>
  </article>
</main>
```

Refresh `/meetup/`. You should see two talks, with a Workshop label on the first one only.

| Binding | What it does |
| --- | --- |
| `{{ city }}` | Insert escaped text. A dotted path like `talk.start` reads a nested value. |
| `data-each` | Repeat the element once per item in an array. An empty array creates no elements. |
| `data-text` | Replace the element’s contents with escaped text. |
| `data-bind-*` | Set an attribute from data. A boolean such as `disabled` disappears when its bound value is `false`. |
| `data-if` | Keep the element only if the value is truthy. Kiem checks the condition before reading its children. |

Use property paths in markup. Put calculations and fetching in `load()`, which can be `async`. Kiem accepts one loader per page in `.page.ts`, `.page.js` or `.page.mjs`. By default it runs at build time and sends the resulting HTML to visitors.

## [Pass props and fill a slot](#components)

Move the shared talk markup into a component. Kiem resolves a PascalCase tag to a file in `src/components/` without an import.

```shell
npm run kiem -- make component Talk
```

```kiem src/components/Talk.kiem
<article>
  <h2>{{ props.item.title }}</h2>
  <strong data-if="props.item.lab">Workshop</strong>
  <slot />
</article>
```

```kiem src/pages/meetup.kiem
<main>
  <h1>Meetup in {{ city }}</h1>
  <Talk data-each="talk of talks" data-bind-item="talk">
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
  </Talk>
</main>
```

`data-bind-item="talk"` passes the current object to `Talk`. Inside the component, read it as `props.item`. A plain attribute like `item="talk"` would pass the word “talk”.

The `<slot />` is where the page inserts the time. That markup still sees `talk.start` from the loop. The page now uses a reusable component and still ships 0 B of JavaScript.

```shell
npm run kiem -- check /meetup --static --max-js 0
```

## [Add a little state](#state)

Let an organizer count raised hands for each talk. Create the component below. If you chose the demo, you can reuse its existing counter.

```kiem @src/components/Counter.kiem
```

| Binding | What it does |
| --- | --- |
| `data-state` | Start a new scope with a flat JSON object. Here `count` starts at zero. Keys can hold strings, numbers or booleans. |
| `data-value` | Keep the text of the `output` in sync with `count`. The literal `0` is visible before the script loads. |
| `data-on-click` | `count++` adds one. `count = 0` resets the value. You can also decrement a number, toggle a boolean or assign a JSON literal of the same type. |

Put the counter inside the loop, alongside the time. Each copy gets its own state and both use the same browser module.

```kiem src/pages/meetup.kiem
<main>
  <h1>Meetup in {{ city }}</h1>
  <Talk data-each="talk of talks" data-bind-item="talk">
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
    <Counter />
  </Talk>
</main>
```

> **Try it.** Click **Add one** twice for HTML first and once for CSS grids. Reset the first counter. You should see 0 and 1. Reloading clears both counts. You can also [try one counter on the home page](/#counter).

Run the previous check again. The zero-byte budget now fails, even though the page is still static. Run `npm run kiem -- why /meetup --js` to trace the change to `Counter.kiem`.

To show a reminder when several people raise their hands, put this line inside the counter’s `<div>`. Click **Add one** three times, then **Reset**. The reminder appears at three and disappears at zero.

```kiem Inside Counter.kiem
<p data-show="count >= 3">Leave time for questions.</p>
```

Kiem sets `hidden` in the initial HTML and updates it in the browser. Try a negative number in [Water a seedling](https://play.kiem.build/). Click **Drain** once to see `data-show="drops < 0"` take effect.

<details>
<summary>Bind an input and toggle a badge</summary>

Try this fragment inside the page’s `<main>`. Type your name and press **Toggle badge**. Edit the field again while the badge is visible.

```kiem src/pages/meetup.kiem
<div data-state='{"name":"","open":false}'>
  <label>Name <input data-model="name"></label>
  <button type="button" data-on-click="open = !open">
    Toggle badge
  </button>
  <p data-show="!open">Your badge is hidden.</p>
  <p data-show="open">
    Hello, <span data-value="name"></span>!
  </p>
</div>
```

`data-model` binds the name field to a string. `open` and `!open` show opposite messages. Both elements stay in the DOM. Use `data-if` to omit an element when Kiem renders the HTML. All client bindings use the closest `data-state` scope.

Match the initial value to the control. Use a string for a text field, single select or radio button with a value, a number for `number` or `range` inputs and a boolean for checkboxes.

</details>

## [Give each talk a URL](#paths)

Use square brackets for a route parameter. Quote the name so your shell passes the brackets through. This command creates both files.

```shell
npm run kiem -- make page 'talks/[slug]'
```

Replace the loader first. For static pages, `paths()` returns one object per URL. Kiem calls `load()` with the matching parameters for each one.

```ts src/pages/talks/[slug].page.ts
import { talks } from '../meetup.page'

export function paths() {
  return talks.map(({ slug }) => ({ slug }))
}

export function load({ params }: { params: { slug: string } }) {
  const talk = talks.find(item => item.slug === params.slug)
  if (!talk) throw new Error('Unknown talk')
  return { talk }
}
```

```kiem src/pages/talks/[slug].kiem
<main>
  <a href="/meetup/">All talks</a>
  <h1>{{ talk.title }}</h1>
  <p>Starts at {{ talk.start }}</p>
</main>
```

Replace just the heading in the component with a link to the new page.

```kiem src/components/Talk.kiem
<h2><a href="/talks/{{ props.item.slug }}/">{{ props.item.title }}</a></h2>
```

Run `npm run kiem -- routes`. Follow the links from `/meetup/` to `/talks/html/` and `/talks/css/`. Both detail pages are static and need no client module.

## [Share a document layout](#layouts)

Give the schedule and talk pages a common title format, stylesheet and navigation. Create the `public` directory and stylesheet below, or append the rules if the stylesheet already exists.

```css public/style.css
.frame {
  max-width: 42rem;
  margin: 3rem auto;
  padding: 0 1rem;
  font: 1.125rem/1.5 system-ui, sans-serif;
}
```

Generate a layout and replace its contents with the full document below.

```shell
npm run kiem -- make layout Shell
```

```kiem src/layouts/Shell.kiem
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ props.title }} · Gent meetup</title>
    <link rel="stylesheet" href="/style.css">
    <slot name="head" />
  </head>
  <body>
    <main class="frame">
      <a href="/meetup/">All talks</a>
      <slot />
    </main>
  </body>
</html>
```

Replace each page’s outer `<main>` with `<Shell>`. The layout already has a main landmark. Keep the page loader files from the previous steps.

```kiem src/pages/meetup.kiem
<Shell title="Schedule">
  <h1>Meetup in {{ city }}</h1>
  <Talk data-each="talk of talks" data-bind-item="talk">
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
    <Counter />
  </Talk>
</Shell>
```

```kiem src/pages/talks/[slug].kiem
<Shell data-bind-title="talk.title">
  <template slot="head">
    <meta name="description" content="{{ talk.title }} starts at {{ talk.start }}">
  </template>
  <h1>{{ talk.title }}</h1>
  <p>Starts at {{ talk.start }}</p>
</Shell>
```

The layout receives the title through `props.title`. Its default slot keeps access to the page data, just like the slot in `Talk`. The talk page fills the named `head` slot with a description, while the schedule leaves it empty.

Open `/talks/html/` and check the browser tab for “HTML first · Gent meetup”. Follow **All talks** back to the schedule.

```shell
npm run kiem -- why /talks/html --css
npm run kiem -- check /talks/html --static --max-js 0
```

> **Checkpoint.** The detail page uses the shared stylesheet and ships 0 B JS. Only the schedule renders a counter. Removing `<Counter />` from the schedule brings that page back to 0 B too.

## [Explore `kiem why`](#why)

Start with `kiem why` to compare every route. Give it a path to focus on one page. These examples use the schedule and talk pages you just built.

<fieldset class="why">
<legend>What do you want to trace?</legend>
<input id="all" type="radio" name="trace" checked>
<label for="all">Overview</label>
<input id="js" type="radio" name="trace">
<label for="js">--js</label>
<input id="css" type="radio" name="trace">
<label for="css">--css</label>
<input id="server-trace" type="radio" name="trace">
<label for="server-trace">--server</label>
<input id="links" type="radio" name="trace">
<label for="links">--links</label>

<div class="all">

### What does the schedule ship?

```shell
npm run kiem -- why /meetup
```

Kiem builds `meetup.kiem` ahead of time. The counters share one client module. The stylesheet comes from `public/style.css`. A static page can still be interactive.

Set `"generator": "name"` in `kiem.config.json`. Run `npm run kiem -- inspect /meetup --json` and find `routes[0].generator`. Its `htmlBytes` counts the 38 UTF-8 bytes of `<meta name="generator" content="Kiem">`. The browser JavaScript total stays the same. Try `false` and inspect again. Kiem adds zero bytes and keeps any generator tag you wrote. For request pages the report shows possible HTML without calling the loader.

</div>

<div class="js">

### Which component added JavaScript?

```shell
npm run kiem -- why /meetup --js
npm run kiem -- why /talks/html --js
```

Trace the module to `Counter.kiem` on the schedule. The HTML talk’s detail page uses the same layout but has no active state and needs 0 B of JS.

</div>

<div class="css">

### Where do the styles come from?

```shell
npm run kiem -- why /meetup --css
```

Look for `/style.css` and its size. Kiem traces direct stylesheet links, inline `style` blocks and generated Tailwind CSS. External or missing files have unknown sizes. Nested CSS imports and `style` attributes are outside this report.

</div>

<div class="server">

### Does a loader require a server?

```shell
npm run kiem -- why /meetup --server
```

`meetup.page.ts` runs at build time. For a request route, the report points to the loader that exports `render = 'request'`. Try it on [the welcome page](#server) below.

</div>

<div class="links">

### Where does a link go?

```shell
npm run kiem -- why /meetup --links
npm run kiem -- check --links
```

Follow local links to pages, anchors, assets or request routes. To see the error message, temporarily change a link to `/meetup/#missing-section`. Run the check, find the broken anchor in its HTML line and restore the link.

</div>

</fieldset>

Combine filters to narrow the explanation. For scripts, use npm’s silent mode to get clean JSON. Read `routes` for measurements and `reasons` for explanations keyed by path.

```shell
npm run kiem -- why /meetup --js --css
npm run --silent kiem -- why --server --json
npm run kiem -- why --help
```

Analysis imports project modules and runs static loaders. Only run it on projects you trust. Kiem skips calling request loaders and reports possible client code for those pages. Authored styles can depend on the response.

## [Check your build](#checks)

Start with the source files. The first command checks formatting without writing. The second catches template errors and treats lint warnings as failures. Neither command executes loaders.

```shell
npm run kiem -- fmt --check
npm run kiem -- lint --deny-warnings
```

Run `npm run kiem -- fmt` to format all templates under `src/`. In VS Code, use Format Document on a single template. Try Go to Definition on `talk` in a binding to find the nearest `data-each` declaration.

Use `inspect` to locate the source files, `why` to explain the output and `check` to enforce a rule. Run these from your project root or in CI.

```shell
npm run kiem -- inspect /talks/html
npm run kiem -- check /talks/html --static --max-js 0
npm run kiem -- check /meetup --static --max-js 5kb
npm run kiem -- check --links
```

The talk page must stay static and ship zero JS. The schedule may use up to 5,000 bytes. `--static` rejects request rendering, form actions and API routes. `--max-js` checks direct script bytes before compression, including inline code and local scripts.

A failed check exits with status `1` and suggests a `why` command. An unknown script size also fails a JS budget. The check cannot follow every dynamic import. Vite’s development reload client is separate from the production measurement.

## [Render a page on request](#server)

To greet visitors by name from the URL, enable a server adapter and create a new page. This example uses Node. Substitute `add cloudflare` to target Workers.

```shell
npm run kiem -- add node
npm run kiem -- make page welcome
npm run kiem -- make loader welcome
```

```ts src/pages/welcome.page.ts
export const render = 'request'

export function load({ request }: { request: Request }) {
  const url = new URL(request.url)
  return { name: url.searchParams.get('name') || 'guest' }
}
```

```kiem src/pages/welcome.kiem
<main>
  <h1>Welcome, {{ name }}!</h1>
  <a href="/meetup/">See the schedule</a>
</main>
```

Visit `/welcome/?name=Elian`, then change the name in the URL. The server reads a fresh Web `Request` each time. The greeting needs no browser JS. Other pages keep their existing render mode.

```shell
npm run kiem -- why /welcome --server
npm run kiem -- check /welcome --max-js 0
```

For a parameterized request route, read `params` inside `load()`. You can skip `paths()` because Kiem matches the URL at request time.

<details>
<summary>Return data instead of a page</summary>

Try `/welcome/?name=Elian&format=json` with the loader below. The JSON branch returns a complete Web `Response`. For every other request, Kiem uses the same HTML template as before. Check the `Content-Language` header on the HTML response.

```ts src/pages/welcome.page.ts
export const render = 'request'

export function load({ request, headers }: { request: Request, headers: Headers }) {
  const query = new URL(request.url).searchParams
  const name = query.get('name') || 'guest'
  if (query.get('format') === 'json') return Response.json({ name })
  headers.set('Content-Language', 'en')
  return { name }
}
```

Use a request loader for these branches. Static loaders must return page data. Page loaders handle `GET` and `HEAD` requests.

</details>

<details>
<summary>Submit a form from a static page</summary>

Keep the server adapter enabled. Generate a page and a matching `POST` handler, then replace the page with the form below. The browser sends the field named `email` to the same URL.

```shell
npm run kiem -- make page signup
npm run kiem -- make action signup
```

```kiem
<form method="post" action="/signup/">
  <label>Email <input type="email" name="email" required></label>
  <button type="submit">Check address</button>
</form>
```

Visit `/signup/` and submit an address. The generated handler checks for a nonempty value and saves nothing. Run `npm run kiem -- why /signup --server` to see why `GET` stays static while `POST` runs on the server.

For a separate JSON endpoint, run `npm run kiem -- make api signup`. Open `/api/signup/` to try the generated `GET` handler.

</details>

## [CSS and Markdown](#integrations)

### Link a public file

Kiem copies files from `public/` to the site root. The shared layout already includes this line in its head. Pages outside the layout can include it in their own head too.

```kiem src/layouts/Shell.kiem
<link rel="stylesheet" href="/style.css">
```

Use `/style.css` for `public/style.css`. Keep `/_kiem/` free for generated assets.

### Enable Tailwind or Markdown

```shell
npm run kiem -- add tailwind markdown --dry-run
npm run kiem -- add tailwind markdown
```

Choose either feature or both. The first command previews the changes to `kiem.config.json`. The second applies them. Running it again leaves enabled features alone.

**Tailwind v4** scans `src/` for complete class names and links a generated stylesheet on each page. Builds use `/_kiem/tailwind-<hash>.css` so a CSS change gives browsers a new URL. Try `class="text-3xl font-bold"` on the meetup heading. Put custom theme rules in `src/styles/tailwind.css`. Kiem handles the base import.

**Markdown** turns `src/pages/notes.md` into `/notes/`. Start it with `# Meetup notes`. Use trusted content because Markdown can include raw HTML.

## [Build and preview](#deploy)

```shell
npm run kiem -- check
npm run kiem -- build
npm run kiem -- preview
```

Open the local preview, usually `http://127.0.0.1:4173/`. It serves the last successful build. Rebuild after edits. Kiem replaces its generated `dist/` directory on each build.

| Target | Deployment |
| --- | --- |
| Static hosting | For an entirely static site, publish only `dist/client/`. The manifest in `dist/kiem-manifest.json` lists the routes and their source files. |
| Node | For request rendering, form actions or API routes, keep the full build together and run `node dist/server.mjs`. The server defaults to `127.0.0.1:3000`. Set `HOST` and `PORT` to change it. |
| Cloudflare | Find the assets configuration in `dist/wrangler.jsonc`. Request rendering, form actions and API routes add `dist/worker.mjs`. Use Web APIs in loaders. With Wrangler installed, run `wrangler dev --config dist/wrangler.jsonc` to test the Workers runtime locally. |

Set `"cloudflareDomain": "example.com"` alongside `"cloudflare": true` in `kiem.config.json` to include a custom domain in the generated Wrangler configuration. Use your own hostname without a scheme or path.

Local preview selects the Node adapter when both adapters are present. For a Cloudflare-only build it calls the Worker’s `fetch` handler locally. Building never deploys your site.

<details>
<summary>Add a missing page and a sitemap</summary>

Run `npm run kiem -- make page 404` and replace the generated page with this layout. A link back to the schedule gives visitors a way to recover.

```kiem src/pages/404.kiem
<Shell title="Page missing">
  <h1>We couldn’t find that page.</h1>
  <p>Use the All talks link to get back to the schedule.</p>
</Shell>
```

Add `"site": "https://example.com"` to the existing `kiem.config.json` using your own production origin. Keep the existing feature flags. Rebuild and restart preview, then open a missing URL. Check for HTTP status 404 and the custom message.

Look inside `dist/client/` for `404.html`, `robots.txt` and `sitemap.xml`. The sitemap includes static talk pages and skips the missing page and request routes.

</details>

## [CLI reference](#commands)

Use `npm run kiem --` in place of `kiem` to run the local binary. Add `--root <dir>` to choose a project or `--json` for machine-readable output on commands other than `dev` and `preview`. Use `--dry-run` with `create`, `make` or `add`.

| Command | Use it to |
| --- | --- |
| `kiem create my-site` | Choose a template, integrations, Git and dependency installation. Use `--yes` for a minimal project without prompts. |
| `kiem dev --port 5173` | Develop with Vite. Save a page or component to reload it. |
| `kiem make page meetup` | Create `src/pages/meetup.kiem`. Use a quoted name like `'talks/[slug]'` to generate a parameterized route and loader. |
| `kiem make loader meetup` | Create a matching `.page.ts` file with a `load()` function. |
| `kiem make action signup` | Create a `POST` handler for a signup page that has no loader yet. If it has a loader, add `POST` in that file. |
| `kiem make api signup` | Create `src/pages/api/signup.ts` with a `GET` handler that returns JSON. API routes and form actions need Node or Cloudflare. |
| `kiem make component Talk` | Create a PascalCase component with a default slot. |
| `kiem make layout Shell` | Create a document with a `title` prop and a slot in `src/layouts/Shell.kiem`. |
| `kiem add tailwind markdown` | Enable one or more features in `kiem.config.json`. Node and Cloudflare use the names `node` and `cloudflare`. |
| `kiem routes` | List discovered routes, render modes and browser JS sizes. |
| `kiem inspect /` | Find the page file, loader and components. Add `--js`, `--css` or `--server` for explanations. |
| `kiem why /` | Explain the render mode, scripts and styles. Omit the route to compare all pages. |
| `kiem check /talks/html --static --max-js 0` | Fail if the talk page needs a server or exceeds the JS budget. Omit both constraints for basic validation. |
| `kiem check --links` | Check local destinations in static HTML. Use `kiem why / --links` to follow individual references. |
| `kiem fmt --check` | Report templates that need formatting. Omit `--check` to write the changes. |
| `kiem lint --deny-warnings` | Fail on template errors or warnings. Run `kiem lint --fix` to remove redundant roles. |
| `kiem lsp --stdio` | Start the language server for an editor. The VS Code extension starts its bundled server automatically. |
| `kiem doctor` | Report the project root, tools and feature flags without executing page modules. |
| `kiem build` | Generate production files in `dist/` and report the cost per route. |
| `kiem preview --port 4173` | Serve the last build. Rebuild to pick up source edits. |

For all project setup options, see the [CLI reference on kiem.build](https://kiem.build/docs/cli/#create).

## [Troubleshooting](#fixes)

<details>
<summary>How do I read a diagnostic?</summary>

Run `npm run kiem -- check`. Follow the file, line and underline. For example, inside `data-each="post of posts"`, an `UNKNOWN_PROPERTY` error on `posts.title` means you should read the current item with `post.title`. Run the check again to verify the fix.

For a coding agent, run `npm run --silent kiem -- check --json`. Read `diagnostics` even when the command exits with `1`. Check the source still matches `edit.before` before applying a suggested edit. For generated HTML, trace the route back to its template.

</details>

<details>
<summary>The CLI can’t find my page</summary>

Run `npm run kiem -- doctor` to verify the root. Use `npm run kiem -- routes` to check the URL. For a static parameterized page, make sure `paths()` returns the slug you tried.

</details>

<details>
<summary>I get “unknown property” or “expected a property path”</summary>

Check that the matching loader returns the key. Inside a component, read `props.item.title`. Inside its caller’s loop, use `talk.title`. Move calls and arithmetic into the loader.

</details>

<details>
<summary>The counter doesn’t change</summary>

Check that the page includes `<Counter />` and that you opened the dev server or a built preview. Use valid JSON with double-quoted keys. Keep the output and buttons in the same state scope. Use a number such as `0` for numeric actions.

</details>

<details>
<summary>The layout is missing or the title is empty</summary>

Save the full document as `src/layouts/Shell.kiem`. Give the layout a unique PascalCase name, supply its `title` prop and place one `<slot />` where the page content belongs. Use the layout as the outermost element of the page.

</details>

<details>
<summary>A JS budget failed</summary>

Run `npm run kiem -- why / --js` with the failing path. Check for active state, inline handlers and script tags. Remove unnecessary scripts or make their sizes measurable. Use `inspect` to locate the component.

</details>

<details>
<summary>A request route fails to build</summary>

Run `npm run kiem -- doctor` to check the adapter flags. Enable Node or Cloudflare, or remove `render = 'request'` and supply the data at build time. For a static parameterized route, add `paths()` too.

</details>
