<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/kiem-dark.svg">
  <img alt="Kiem" src="brand/kiem.svg" width="238">
</picture>

# Start with HTML. Grow from there.

**0.0.1-alpha** · Build static documents, add state to one element, or render a route on each request. These are independent choices. Kiem handles the frontend itself.

[How Kiem works](docs/internals.md) · [Website and guide](site/README.md) · [Starter](starter/src/pages/index.kiem) · [Node example](examples/node) · [Cloudflare + Tailwind example](examples/cloudflare) · [Brand](brand)

## Monorepo

| Location | Responsibility |
| --- | --- |
| `src/`, `bin/` | The root `kiem` package contains the compiler, client runtime, CLI and adapters. TypeScript emits `lib/`. |
| [packages/create-kiem](packages/create-kiem/) | The generator calls Kiem's scaffolding code. |
| [site](site/README.md) | The `kiem-build` workspace runs the local Kiem CLI for the marketing homepage and the guide at `/guide/`. |
| [starter](starter/) | The project template owns the shared guide, counter and styles. |
| [docs](docs/) and [examples](examples/) | Compiler internals and runnable Node and Cloudflare projects. |

Use `npm run site:dev` for the website. Run `npm run site:check` to enforce static output with 0 B of JS on the guide and a 5 kB homepage budget. Run `npm run site:build` for the Cloudflare assets, Wrangler configuration and `site/dist/preview.html`. These commands all use Kiem from this checkout.

## Run the starter

Use Node.js 22.18+ and npm in this checkout.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. Edit [index.kiem](starter/src/pages/index.kiem) to change the homepage. The guide at `/guide` renders a TypeScript data source at build time. The homepage adds a single counter.

```sh
npm run demo
npm run kiem -- why /
npm run kiem -- why / --js --css
npm run kiem -- why /guide --server
npm run kiem -- inspect /guide --json
npm run kiem -- check /guide --static --max-js 0
npm run kiem -- doctor
npm test
```

`npm run build` compiles the framework. `npm run demo` also builds the starter and writes an offline tour to `starter/dist/preview.html`. The offline file combines two pages for convenience. Measure the independent production pages in `starter/dist/client`.

## Create a site

`kiem` and `create-kiem` are private workspace packages for this alpha. Use the local generator from the repo root after compiling the framework. It links the new project back to this checkout.

```sh
npm run build
node packages/create-kiem/index.mjs my-site
cd my-site
npm install
npm run kiem -- make page about
npm run kiem -- make component Card
npm run dev
```

Throughout this guide, `kiem …` means `npm run kiem -- …` from a generated project or the checkout. For scripts, `npm run --silent kiem -- inspect / --json` prints a single JSON result without npm's banner. The checkout defaults to the starter. Use `--root examples/node` to select another project.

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
- **Markdown** pages under `src/pages` require `kiem add markdown`. Use trusted author content only.

## Add a little state

This is the complete [counter](starter/src/components/Counter.kiem). Each instance owns its state. Remove the component and the starter homepage drops its runtime.

```html
<div class="counter" data-state='{"count":0}'>
  <output data-value="count" aria-label="Count">0</output>
  <button data-on-click="count++">Add one</button>
  <button data-on-click="count = 0">Reset</button>
</div>
```

Use simple, flat JSON values. `data-model` binds text inputs, textareas and checkboxes. `data-show` toggles visibility. Click actions support numeric steps, boolean inversion and assigning a JSON literal of the same type. Kiem parses these operations without evaluating JavaScript strings.

## Choose a deployment target

Static builds need no adapter. Run `kiem build` and serve **only `dist/client/`**. Other files in `dist/` can contain server code or project metadata. `kiem preview` runs the last build locally.

For request rendering, run `kiem add node` or `kiem add cloudflare`. A route opts in through its own loader. Leave the exports off every other page for static output.

```ts
// src/pages/hello.page.ts
export const render = 'request'

export function load({ request }: { request: Request }) {
  return { name: new URL(request.url).searchParams.get('name') || 'world' }
}
```

Pair this with `<h1>Hello, {{ name }}!</h1>` in `src/pages/hello.kiem`. Both examples work from the checkout after `npm run build`.

```sh
npm run kiem -- build --root examples/node
node examples/node/dist/server.mjs
```

The Node server defaults to `127.0.0.1:3000` and accepts `HOST` and `PORT`. Try `/hello?name=Elian`. Stop the process before running the next example.

```sh
npm run kiem -- build --root examples/cloudflare
npm run kiem -- preview --root examples/cloudflare
```

The Cloudflare example submits a plain GET form to `/plant`. Set `"cloudflareDomain": "example.com"` alongside `"cloudflare": true` in `kiem.config.json` to configure a custom hostname. Kiem generates `dist/wrangler.jsonc` and adds `dist/worker.mjs` only for request routes. Preview runs the fetch handler in Node. With Wrangler installed, run `wrangler dev --config examples/cloudflare/dist/wrangler.jsonc` to exercise the Workers runtime locally. Review the generated name before any deployment. Kiem never deploys automatically.

### Tailwind CSS

Run `kiem add tailwind` in a project. Write full utility classes in markup. Kiem scans the source tree, compiles Tailwind v4 and links `/_kiem/tailwind.css`. Put custom `@theme` declarations in `src/styles/tailwind.css`. Kiem handles the base import. See [the example theme](examples/cloudflare/src/styles/tailwind.css).

## CLI reference

| Command | Result |
| --- | --- |
| `kiem create my-site` | Create a local starter in a new directory |
| `kiem add cloudflare tailwind` | Enable features in `kiem.config.json`. Also accepts `node` and `markdown` |
| `kiem make page about` | Create a page without overwriting existing files |
| `kiem make component Card` | Create a reusable component |
| `kiem make loader about` | Add the neighboring TypeScript data loader |
| `kiem dev`, `kiem build`, `kiem preview` | Develop, generate production output or run the last build |
| `kiem routes` | List route paths, rendering modes and JS bytes |
| `kiem inspect /` | Trace a route to its page, loader and components |
| `kiem why`, `kiem why /` | Explain every route or focus on a single page |
| `kiem why / --js` | Trace component paths, the shared client module and authored scripts |
| `kiem why /guide --css` | Show direct stylesheets, inline style blocks and generated Tailwind CSS |
| `kiem why /hello --server` | Explain which page or loader determines the render mode |
| `kiem check /guide --static --max-js 0` | Fail on a rendering or script budget violation |
| `kiem doctor` | Show the active toolchain and feature switches without running project loaders |

Combine filters such as `--js --css`. Run `kiem why --help` for examples. The JSON result includes `routes` with byte counts and `reasons` keyed by path. A failed budget check also suggests a matching `why` command.

Use `--dry-run` on create, add and make. Non-server commands support `--json`. Failed checks exit with status 1. Builds replace Kiem's generated `dist` directory, including any manual edits inside it.

## Alpha boundaries

The template syntax and configuration may change. The compiler checks common structural errors, with no claim of full HTML conformance. The JS budget measures direct scripts before compression. Request-route checks use potential client code and skip calling the request loader. Read the [internals and trade-offs](docs/internals.md) before relying on the output. This checkout has no published release or cross-framework benchmark.

Run `npm run bench` to measure a 500-page build and the compiled Node request handler. The [benchmark notes](docs/internals.md#reproduce-the-first-benchmark) detail the fixture, measurements and exclusions.
