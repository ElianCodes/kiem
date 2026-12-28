import { signup } from './signup'

// The same records drive paths(), the index, search, sidebar and next/previous links.
type Section = { id: string; title: string; text: string; file?: string; code?: string; note?: string }
function syntax(label = '', code = '') {
  if (label.startsWith('Terminal')) return 'shell'
  if (code.startsWith('<')) return 'kiem'
  if (code.startsWith('{')) return 'json'
  if (label.startsWith('Examples · one action')) return 'js'
  return label.match(/\.(ts|js|css|json|kiem)$/)?.[1] ?? 'text'
}
const part = (id: string, title: string, text: string, file?: string, code?: string, note?: string) =>
  ({ id, title, text, file, code, note, syntax: syntax(file, code), anchor: '#' + id })
function topic(group: string, slug: string, title: string, description: string, sections: Section[]) {
  return { group, slug, title, description, sections, href: '/docs/' + slug + '/' }
}

export function meta(title: string, description: string, path: string) {
  return {
    title, description, canonical: 'https://kiem.build' + path,
    home: null, guide: null, docs: path.startsWith('/docs/') ? 'page' : null,
    examples: path === '/examples/' ? 'page' : null,
  }
}

export const topics = [
  topic('First steps', 'getting-started', 'Getting started', 'Create a project with npm, edit the homepage and check the production HTML.', [
    part('install', 'Create your project', 'Use Node.js 22.18 or newer and npm. Run this in the parent directory of your new site. Omit my-site to choose a name at the prompt.',
      'Terminal · parent directory', `npm create kiem@alpha my-site`,
      'Choose minimal for one static homepage or demo for a counter. Add Tailwind, Markdown, Node or Cloudflare if you need them. Decide whether to initialize Git and install dependencies.'),
    part('start', 'Start the dev server', 'If you skipped installation or the generator showed no prompts, run npm install inside my-site before npm run dev. Open the URL Vite prints.',
      'Terminal · parent directory', `cd my-site
npm run dev`,
      'If npm cannot find the generator, check npm view create-kiem@alpha version or follow the source checkout instructions below.'),
    part('edit', 'Edit the homepage', 'Replace the contents of the file below and save. You should see your new heading after a reload. Kiem supplies a document shell when you write a fragment.',
      'src/pages/index.kiem', `<main>
  <h1>Field notes</h1>
  <p>Small experiments in the garden.</p>
  <a href="https://kiem.build/guide/">Read the guide</a>
</main>`),
    part('structure', 'Where files go', 'Create components in src/components, full document shells in src/layouts and routes in src/pages. Files in public are copied to the root of your site. A loader sits next to the page it feeds.',
      'A small site', `src/pages/index.kiem
src/pages/index.page.ts
src/components/Entry.kiem
src/layouts/Shell.kiem
public/style.css
kiem.config.json`,
      'The config file is optional. Commands such as kiem add markdown create it when needed.'),
    part('verify', 'Check the result', 'Run these commands in a second terminal in my-site. The edited homepage should be static with 0 B JS. The preview serves the most recent build.',
      'Terminal · my-site', `npm run kiem -- why /
npm run kiem -- check / --static --max-js 0
npm run build
npm run preview`,
      'In this reference, kiem means npm run kiem -- in a generated project. Use npm run kiem -- doctor to check the installed version and runtime.'),
    part('checkout', 'Start from a source checkout', 'If the npm tag is unavailable or you want to contribute to Kiem, run these commands from the framework repository. This generator links the project to the local checkout. Keep the two directories together.',
      'Terminal · repository root', `npm ci
npm run build
node packages/create-kiem/index.mjs my-site --yes --install
cd my-site
npm run dev`,
      'At the repository root, npm run build compiles Kiem. In my-site it builds your site.'),
  ]),
  topic('Write pages', 'templates', 'Templates & components', 'Bind loader data to HTML, render a list, pass typed values to a component and keep ordinary HTML intact.', [
    part('data', 'Supply page data', 'A page can be plain HTML. When it needs data, add a matching loader. Its return value provides the template names. Compute derived values in the loader.',
      'src/pages/notes.page.ts', `export function load() {
  const notes = [
    { title: 'Sow basil', url: '/basil/', ready: true },
    { title: 'Thin carrots', url: null, ready: false },
  ]
  return { notes, total: notes.length }
}`),
    part('repeat', 'Repeat and conditionally render', 'Use data-each to repeat an element. The item is in scope on that element and its children. An empty array creates no rows. A falsy data-if skips the element before its bindings are read.',
      'src/pages/notes.kiem', `<h1>{{ total }} notes</h1>
<ul>
  <li data-each="note of notes">
    <strong data-text="note.title"></strong>
    <a data-if="note.url" data-bind-href="note.url">Read</a>
    <span data-if="note.ready">Ready to plant</span>
  </li>
</ul>`),
    part('bindings', 'Text and attributes', 'Double braces interpolate an escaped property path. data-text replaces the contents of one element. data-bind-* replaces an attribute, including a literal preview value. A false boolean removes a boolean HTML attribute. Use null to omit an ordinary attribute.',
      'HTML with preview values', `<a href="/sample/" data-bind-href="note.url"
   data-text="note.title">Sample title</a>
<input type="checkbox" data-bind-checked="note.ready">`,
      'Keep expressions, calls and HTML strings out of bindings. Kiem rejects dynamic event attributes, inline style bindings and unsafe URL schemes.'),
    part('syntax', 'Show code with syntax highlighting', 'Use data-syntax on a code element. Bind the example as text so the tags and double braces appear as source. Kiem creates colored spans during rendering. The source stays copyable and a static page ships no JavaScript for highlighting.',
      'src/components/Example.kiem', `<pre tabindex="0"><code data-syntax="kiem" data-text="props.source"></code></pre>`,
      'Choose kiem, html, ts, js, json, css or shell. A filename such as welcome.page.ts also works. Style the tok-* classes in your CSS. See starter/public/style.css in the Kiem repository for the full palette.'),
    part('props', 'Extract a component', 'Use a PascalCase filename and the matching tag. A literal attribute passes a string. data-bind-item passes the object itself. Inside the component, values live under props. The caller supplies the slot contents.',
      'src/components/Note.kiem', `<article>
  <h2>{{ props.item.title }}</h2>
  <slot />
</article>`),
    part('use', 'Keep the caller in scope', 'Both the bound prop and the slot can read the loop variable. Component internals use their own scope.',
      'src/pages/notes.kiem', `<Note data-each="note of notes" data-bind-item="note">
  <span data-if="note.ready">Ready</span>
</Note>`,
      'Run kiem inspect /notes to see the page, its loader and the components it reaches.'),
  ]),
  topic('Write pages', 'layouts', 'Layouts & slots', 'Share the head, navigation and footer across pages while keeping each page in control of its content.', [
    part('shell', 'Create a layout', 'Run kiem make layout Shell. A layout is a complete document with one default slot in the body. Replace the generated file with this shell to add an optional named slot.',
      'src/layouts/Shell.kiem', `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ props.title }} · Field notes</title>
    <slot name="head" />
  </head>
  <body>
    <nav><a href="/">Home</a></nav>
    <main><slot /></main>
  </body>
</html>`),
    part('fill', 'Fill a named slot', 'Use the layout as the only root element of the page. A direct template child with a slot attribute supplies content for the named outlet. Everything else goes in the default slot.',
      'src/pages/about.kiem', `<Shell title="About">
  <template slot="head">
    <meta name="description" content="How we grow basil in Ghent.">
  </template>
  <h1>About the garden</h1>
</Shell>`,
      'The template wrapper disappears from the output. Use data-bind-title="title" to read a title from the page loader.'),
    part('fallback', 'Provide a fallback', 'A component can also have named slots. Give an outlet children to use when the caller omits it. Slot content sees the caller’s variables, while the fallback sees the component’s props.',
      'src/components/Notice.kiem', `<aside>
  <h2><slot name="heading">Good to know</slot></h2>
  <slot />
</aside>`),
    part('trace', 'Trace a shared dependency', 'A layout participates in the same component graph as its pages. If it contains an interactive component, every page that renders that component needs the shared runtime.',
      'Terminal', `kiem inspect /about
kiem why /about --js
kiem check /about --static --max-js 0`,
      'Layouts and components share one namespace. Give every file a unique PascalCase name.'),
  ]),
  topic('Write pages', 'state', 'Local state & form fields', 'Add browser behavior to one part of a page. Each instance has its own state and shares one runtime with the other instances.', [
    part('scope', 'Start a scope', 'data-state holds a flat JSON object of strings, booleans and finite numbers. data-value updates text content. Each directive reads the closest scope. Write an initial value in the HTML for the first paint.',
      'src/components/Counter.kiem', `<div data-state='{"count":0}'>
  <output data-value="count">0</output>
  <button type="button" data-on-click="count++">Add one</button>
  <button type="button" data-on-click="count = 0">Reset</button>
</div>`),
    part('model', 'Bind a form field', 'Use a string for text, search, email, tel, url, textarea, a single-select dropdown or radio buttons with explicit values. Use a boolean for a checkbox and a number for number or range inputs.',
      'A live estimate', `<form data-state='{"seats":2,"room":"Hall"}'>
  <label>Seats
    <input type="range" min="1" max="8" value="2" data-model="seats">
  </label>
  <label>Room
    <select data-model="room">
      <option>Hall</option><option>Garden</option>
    </select>
  </label>
  <p><span data-value="room">Hall</span> ·
    <output data-value="seats">2</output> seats</p>
  <button type="reset">Reset estimate</button>
</form>`,
      'Controls bound to one key stay in sync. Reset restores the initial data-state values of this form’s bound controls. Clearing a number field keeps its last valid value until a new number is entered.'),
    part('visibility', 'Toggle a section', 'data-show toggles the hidden attribute in the browser. data-if decides at render time whether the element appears in the HTML. Use native details for simple disclosures that need no shared state.',
      'A checkbox and a conditional field', `<div data-state='{"extra":false}'>
  <label><input type="checkbox" data-model="extra"> Add a guest</label>
  <p hidden data-show="extra">Bring one extra chair.</p>
</div>`),
    part('actions', 'Choose an action', 'Clicks accept a numeric increment or decrement, a boolean inversion or a JSON literal of the same type. Arbitrary JavaScript expressions are rejected. Use a normal module script for custom logic.',
      'Examples · one action per data-on-click', `count++
count--
open = !open
name = "Guest"
count = 0`,
      'A page with no rendered state scopes omits Kiem’s browser module. Check your own scripts with kiem why / --js.'),
  ]),
  topic('Write pages', 'routing', 'Routes & loaders', 'Turn files into URLs, generate one page per record and handle missing pages.', [
    part('files', 'Map a filename to a URL', 'Use .kiem or .html in src/pages. A terminal index segment maps to the containing directory. The loader can end in .page.ts, .page.js or .page.mjs. Use one loader per page.',
      'Examples', `src/pages/index.kiem         /
src/pages/notes/index.kiem   /notes/
src/pages/notes/[slug].kiem  /notes/basil/
src/pages/404.kiem           /404.html`),
    part('generate', 'Enumerate dynamic paths', 'Run kiem make page \'notes/[slug]\'. For a static route, paths() returns one object per URL. Values are non-empty strings made of letters, digits, underscores or hyphens. Kiem calls load() for each entry.',
      'src/pages/notes/[slug].page.ts', `const notes = [
  { slug: 'basil', title: 'Sow basil' },
  { slug: 'peas', title: 'Support climbing peas' },
]
export function paths() {
  return notes.map(({ slug }) => ({ slug }))
}
export function load({ params }: { params: { slug: string } }) {
  const note = notes.find((item) => item.slug === params.slug)
  if (!note) throw new Error('Missing note ' + params.slug)
  return { note }
}`),
    part('render', 'Read a record', 'A single template produces both pages. Run kiem routes to confirm the concrete URLs. Inspect /notes/basil to find its source file and loader.',
      'src/pages/notes/[slug].kiem', `<article>
  <h1>{{ note.title }}</h1>
  <a href="/">All notes</a>
</article>`),
    part('missing', 'Handle missing pages', 'Create a static 404.kiem page to emit 404.html. The dev server and Node preview return it with HTTP status 404 for unmatched page URLs. On a static host, select this file as the error document.',
      'src/pages/404.kiem', `<h1>We could not find this note.</h1>
<a href="/">Browse the garden</a>`,
      'When a request route matches but a record is missing, return a Response with status 404 from that loader.'),
  ]),
  topic('Write pages', 'rendering', 'Static & request rendering', 'Choose when a route runs. Keep other pages static and return HTML, JSON, redirects or an error response.', [
    part('static', 'Start at build time', 'By default Kiem calls load() during the build. Static loaders receive params. They can fetch data and calculate fields without sending the loader to the browser. The build, routes, why, inspect and check commands all execute static loaders.',
      'src/pages/weather.page.ts', `export async function load() {
  return { updated: new Date().toISOString() }
}`,
      'Run analysis commands only in trusted projects. Keep loader modules free of top-level side effects.'),
    part('request', 'Render a request', 'Enable one adapter with kiem add node or kiem add cloudflare. Put <h1>Hello, {{ name }}!</h1> in src/pages/hello.kiem. Use the standard Request object in its loader. Try /hello/?name=Ada.',
      'src/pages/hello.page.ts', `import type { RequestContext } from 'kiem/types'

export const render = 'request'
export function load({ request, headers }: RequestContext) {
  const name = new URL(request.url).searchParams.get('name')
  headers.set('X-Rendered-By', 'Kiem')
  return { name: name?.trim() || 'world' }
}`,
      'Rendered HTML defaults to Cache-Control: private, no-store. To set headers on that HTML, edit headers in load().'),
    part('response', 'Return a Response', 'A request loader may return a Web Response directly. The response supplies its own status, body and headers. This bypasses the template. Keep a matching page file to register the route. Page loaders handle GET and HEAD. Export POST alongside the loader to handle a form.',
      'src/pages/lookup.page.ts', `import type { RequestContext } from 'kiem/types'

export const render = 'request'
export function load({ request }: RequestContext) {
  const key = new URL(request.url).searchParams.get('key')
  if (key === 'old') return new Response(null, {
    status: 308, headers: { Location: '/notes/' }
  })
  if (key !== 'basil') return new Response('Missing', { status: 404 })
  return Response.json({ title: 'Basil' })
}`,
      'Do not return a Response from a build-time loader. Request reports describe potential template output. They cannot measure arbitrary response bodies.'),
    part('check', 'Verify the boundary', 'A request route with no interactive components can still ship 0 B JS. That does not make the route static. Check both properties when you need both guarantees.',
      'Terminal', `kiem why /hello --server --js
kiem check /hello --max-js 0
kiem check /hello --static`,
      'The last command deliberately fails for the hello request route.'),
  ]),
  topic('Write pages', 'forms', 'Forms & API routes', 'Keep a Markdown blog static and check a newsletter address on the server. Submit a native HTML form without browser JavaScript or return JSON from a separate endpoint. This demo saves no addresses and sends no email.', [
    part('start', 'Run the example', 'After building Kiem, run these commands from the framework checkout. Open the URL printed by Vite. Follow the link from the Markdown homepage and submit sam@example.org. You should land on /thanks/.',
      'Terminal · repository root', `npm run kiem -- why /signup --server --root examples/forms
npm run kiem -- check /signup --max-js 0 --root examples/forms
npm run kiem -- dev --root examples/forms`,
      'GET serves prebuilt HTML. POST executes a handler. The zero-byte check passes, but kiem check /signup --static fails because a static host alone cannot process the form.'),
    part('create', 'Add the form to your own project', 'Run these commands in a generated project. Use cloudflare in place of node for Workers. The action generator creates signup.page.ts beside signup.kiem. If you already have this loader, add POST to it by hand and keep load().',
      'Terminal · generated project', `npm run kiem -- add node markdown
npm run kiem -- make page signup
npm run kiem -- make action signup
npm run kiem -- make page thanks`),
    part('form', 'Submit ordinary HTML', 'Replace the signup page with this form. Link to /signup/ from your Markdown posts. The browser sends the field named email. Use data-model only if you also want a live preview or other local state.',
      'src/pages/signup.kiem', signup['pages/signup.kiem']),
    part('validate', 'Check the address on the server', 'Create this shared helper. Accept one address from a URL-encoded or multipart form. Reject missing, repeated and malformed values. This simple format check cannot verify mailbox ownership.',
      'src/shared/signup.ts', signup['shared/signup.ts']),
    part('action', 'Handle POST beside the page', 'Replace the generated action with this handler. A failed check returns 422. A successful check redirects to a separate GET, so refreshing the result will not resubmit the form.',
      'src/pages/signup.page.ts', signup['pages/signup.page.ts'],
      'For a real newsletter, await your storage or mailing list operation before issuing the redirect. In a Worker handler, read configured bindings from env.'),
    part('thanks', 'Give the redirect a destination', 'Replace the generated thanks page. Start the project with npm run dev and try /signup/ with JavaScript disabled. Check for a 303 response followed by a GET for /thanks/.',
      'src/pages/thanks.kiem', signup['pages/thanks.kiem']),
    part('api', 'Return JSON to API clients', 'Run npm run kiem -- make api signup, then replace the generated GET with this POST. The endpoint accepts the same form fields at /api/signup/ and needs no template. The HTML form still posts to /signup/.',
      'src/pages/api/signup.ts', signup['pages/api/signup.ts'],
      'API modules can export GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS. GET supplies HEAD by default. An unsupported method returns 405 with an Allow header. Use a bracketed segment such as [id].ts and read params.id for dynamic routes.'),
    part('verify', 'Test both responses', 'With the dev server running, inspect a redirect, a validation error and a JSON result in a second terminal. Substitute the host and port that Vite printed.',
      'Terminal', `curl -i -d 'email=sam@example.org' http://127.0.0.1:5173/signup/
curl -i -d 'email=invalid' http://127.0.0.1:5173/signup/
curl -i -d 'email=sam@example.org' http://127.0.0.1:5173/api/signup/`,
      'Handlers receive request, params, headers and env. Bodies over 1 MiB return 413. Kiem rejects writes marked cross-site and checks the Origin header when present. Your application remains responsible for authorization and abuse prevention.'),
  ]),
  topic('Write pages', 'styling', 'CSS, assets & Markdown', 'Use ordinary stylesheets, generate utilities with Tailwind or add a Markdown page.', [
    part('public', 'Link public files', 'Place the stylesheet at public/style.css. Use a root-relative path so nested pages still find it. Files in public keep their filenames. The /_kiem/ directory belongs to Kiem.',
      'Inside the document head', `<link rel="stylesheet" href="/style.css">
<link rel="icon" href="/mark.svg" type="image/svg+xml">`,
      'Run kiem why / --css to see direct links, inline style sizes and the generated Tailwind stylesheet.'),
    part('tailwind', 'Add Tailwind CSS', 'Run kiem add tailwind. Kiem scans the source tree, compiles Tailwind v4 with Oxide and inserts a link to /_kiem/tailwind.css. Write complete utility names so the scanner can find them. A custom theme is optional.',
      'src/styles/tailwind.css', `@theme {
  --color-leaf: #2a6847;
}`,
      'Use class="text-leaf" in your markup. Kiem supplies the Tailwind import.'),
    part('markdown', 'Write a Markdown page', 'Run kiem add markdown. Every .md file under src/pages becomes a route. The example below builds to /notes/. Use trusted content. Markdown supports raw HTML and renders inside a main element.',
      'src/pages/notes.md', `# Notes

Plant **basil** after the last frost.

[Back home](/)`,
      'Use a .kiem page for bindings. Double braces in Markdown stay literal.'),
  ]),
  topic('Tools', 'cli', 'CLI reference', 'Create files, inspect a route and enforce rendering and JavaScript budgets in CI.', [
    part('create', 'Create a project', 'Pass generator options after npm’s --. Choose --template minimal or --template demo. Use --add with a comma-separated list of tailwind, markdown, node and cloudflare, or use --add none. Choose --git or --no-git and --install or --no-install to answer the remaining questions up front.',
      'Terminal · parent directory', `npm create kiem@alpha my-site -- --template demo --add tailwind,markdown --dry-run --json
npm create kiem@alpha my-site -- --template demo --add tailwind,markdown --git --install`,
      'The first command previews the plan without writing files or starting Git or installation. The second runs it. Use --yes (-y) to skip prompts. CI, non-interactive terminals, --json and --dry-run also skip prompts. Defaults are minimal, no integrations, no Git and no installation.'),
    part('extend', 'Extend a project', 'In a project, add enables features in kiem.config.json. Repeat calls preserve existing settings. make writes files without overwriting existing ones. Preview either command with --dry-run.',
      'Terminal', `kiem add node markdown --dry-run
kiem make page about
kiem make loader about
kiem make page signup
kiem make action signup
kiem make api signup
kiem make component Note
kiem make layout Shell
kiem make page 'notes/[slug]'`,
      'A dynamic page generator also creates its paths() loader. Run kiem --help to see the available commands.'),
    part('serve', 'Run and build', 'dev runs Vite. build replaces Kiem’s output in dist. preview serves the most recent build. Use --port to select a different local port and --root to work from a different directory.',
      'Terminal', `kiem dev --port 5174
kiem build
kiem preview --port 4174
kiem build --root ./my-site`),
    part('format', 'Format templates', 'Run fmt on one file or scan src by default. Kiem uses two spaces, preserves literal content and keeps inline text together. Use --check to report differences without editing files.',
      'Terminal', `kiem fmt src/pages/index.kiem
kiem fmt --check --json`,
      'VS Code uses the same formatter with the editor’s indentation settings. Run Format Document or enable editor.formatOnSave for the kiem language.'),
    part('lint', 'Review template warnings', 'Lint catches template errors and warns about missing image alternatives, duplicate IDs and redundant roles. Use --fix to remove redundant roles. Kiem leaves component spelling suggestions for you to review in the editor.',
      'Terminal', `kiem lint
kiem lint --fix src/pages
kiem lint --deny-warnings --json`,
      'Warnings normally exit with status 0. --deny-warnings makes them fail CI. Template formatting and linting do not execute page loaders.'),
    part('scripts', 'Include JavaScript and TypeScript', 'In a trusted project, install the optional tools locally. Use --scripts to run Oxfmt or Oxlint on .ts, .js and .mjs files alongside Kiem templates.',
      'Terminal', `npm install -D oxfmt oxlint
kiem fmt --scripts --check
kiem lint --scripts --deny-warnings`,
      'These commands run your project’s tools and configuration. Omit --scripts to check only .kiem files.'),
    part('editor', 'Try Kiem in VS Code', 'Run these commands from the framework checkout after npm ci. Packaging needs the zip command. The second command installs the extension into an isolated profile and opens the starter. Replace ./starter with your own project directory to work there.',
      'Terminal · repository root', `npm run vscode:package
npm run ide -- ./starter`,
      'In src/pages/index.kiem, use Go to Definition on CounterDemo. Change the tag to CoutnerDemo to see a diagnostic before saving. Use Quick Fix to restore the name. Kiem: Check Project and Kiem: Why This Route run the local CLI on saved files in a trusted workspace.'),
    part('navigation', 'Follow a binding to its source', 'Click a link in the hover, use F12 or hold Cmd on macOS or Ctrl on Windows and Linux while clicking a name. On a component tag this opens its .kiem file. Try the loop below with a matching blog.page.ts loader that returns a posts array.',
      'src/pages/blog.kiem', `<ul>
  <li data-each="post of posts">{{ post.title }}</li>
</ul>`,
      'Follow post in the interpolation to the nearest matching data-each declaration. Follow posts to the page loader. For literal records, title can take you to the field in the first item. Save loader changes before navigating.'),
    part('lsp', 'Connect an LSP client', 'Register .kiem files with the language ID kiem. Set the command to the local executable below and pass --stdio as its argument. Start it in the project directory. Keep standard input and output available for JSON-RPC.',
      'Terminal · project directory', `./node_modules/.bin/kiem-lsp --stdio`,
      'The server checks open templates without executing page loaders. It supports completion, hover, definitions, formatting and suggested fixes. Run kiem check --json to include actual loader data and rendered output.'),
    part('why', 'Follow the output', 'routes lists every generated path and request pattern. inspect reports the source, loader and components. why without a filter explains the render mode, scripts and styles. Combine filters, or omit the route to compare every page.',
      'Terminal', `kiem routes
kiem inspect / --json
kiem why
kiem why / --js
kiem why / --css
kiem why / --server
kiem why / --server --css --js --json`,
      'Sizes are direct, uncompressed bytes. Static routes report bindings that actually rendered. Request routes show possible template dependencies.'),
    part('links', 'Check local links', 'Use --links to resolve page links, anchors, form actions and direct asset references against production output. Set site in kiem.config.json to include absolute links to your own origin. The report names the rendered HTML line and omits query values.',
      'Terminal', `kiem check --links
kiem why / --links
kiem inspect / --links --json`,
      'External URLs are never fetched. Links to request routes are matched by path. The whole-project check skips request bodies and cannot validate anchors in them.'),
    part('ci', 'Run CI checks locally', 'Run these commands from your generated project before pushing. The first two check source files without writing. The last two execute trusted project code to inspect links and the homepage’s production output.',
      'Terminal · generated project', `npm run kiem -- fmt --check
npm run kiem -- lint --deny-warnings
npm run kiem -- check --links
npm run kiem -- check / --static --max-js 0`,
      'The zero-byte budget fits the minimal template. For the demo counter, use --max-js 5kb. Use npm run --silent kiem -- lint --deny-warnings --json to collect structured diagnostics.'),
    part('check', 'Set budgets', 'check exits with 1 on a violation. --static rejects request rendering, API endpoints and page actions. --max-js accepts raw bytes, kb, kib, mb and mib. An unknown external script size fails the check. A zero-byte budget includes your own scripts.',
      'Terminal · demo project', `kiem check / --static --max-js 5kb
kiem check / --max-js 0 --json`,
      'The counter intentionally fails the final command. Its JSON result includes violations and a matching why command.'),
    part('doctor', 'Diagnose the project', 'doctor reads configuration and file names without running loaders. Check runtime.name and runtime.version in the JSON before comparing builds. For scripts, suppress npm’s banner with --silent.',
      'Terminal', `kiem doctor
npm run --silent kiem -- doctor --json
kiem --version`),
  ]),
  topic('Tools', 'diagnostics', 'Diagnostics', 'Trace a failure to the right file, fix a list binding and verify the change in your terminal or a coding agent.', [
    part('loader', 'Give the page one post', 'In a generated project, create this loader and the page below. Keep at least one post in the list so Kiem renders the loop body.',
      'src/pages/blog.page.ts', `export function load() {
  return { posts: [{ title: 'Sow basil' }] }
}`),
    part('scope', 'Find the wrong binding', 'The second line deliberately reads a title from the whole list. Run npm run kiem -- check. The terminal points to line 2, column 10 and underlines posts.title. The error code is UNKNOWN_PROPERTY.',
      'src/pages/blog.kiem', `<article data-each="post of posts">
  <h2>{{ posts.title }}</h2>
</article>`,
      'The loop calls each item post. Change posts.title to post.title and run the check again. To inspect the failure as JSON, run the next command before making the change.'),
    part('json', 'Read diagnostics in CI or an agent', 'Parse stdout as one JSON object, even when the check exits with status 1. Verify that diagnosticsVersion is 1 and read every entry in diagnostics. Use code and phase to classify errors. A successful check exits with 0 and returns an empty diagnostics array.',
      'Terminal', `npm run --silent kiem -- check --json`,
      'Import the Diagnostic and DiagnosticReport types from kiem/types. The package includes kiem/diagnostics.schema.json for other tools. Use file and route to find the failing page. Follow related locations to see where a value came from or where a tag opened. Here the related file is the page loader.'),
    part('edit', 'Verify a suggested edit', 'Lines and columns start at 1. Columns count UTF-16 code units. The end position is exclusive. For a single line, use line.slice(column - 1, endColumn - 1). In this example line.slice(9, 20) should return posts.title.',
      'Selected fields from diagnostics[0]', `{
  "code": "UNKNOWN_PROPERTY",
  "phase": "render",
  "origin": "source",
  "file": "src/pages/blog.kiem",
  "line": 2, "column": 10, "endColumn": 21,
  "edit": { "before": "posts.title", "after": "post.title" }
}`,
      'Only apply an edit when origin is source and edit is present. Reopen the file and compare the exact range with edit.before. If it matches, replace just that range with edit.after. If it differs, skip the edit. Recheck before acting on another diagnostic.'),
    part('origin', 'Trace generated output', 'When origin is generated, the position describes output such as rendered HTML. Look up the route and its components, fix the template or loader and rebuild. Changes in dist disappear on the next build.',
      'Terminal', `npm run kiem -- inspect /blog`),
    part('dev', 'Inspect a development error', 'While the binding is still broken, start npm run dev and open /blog/ to see the failing line in your browser. A client can request JSON for the same failure. Use the port printed by the dev server.',
      'Terminal', `curl -H 'Accept: application/json' http://localhost:5173/blog/`,
      'A Kiem development error returns HTTP 500. Read diagnostics even on this status.'),
  ]),
  topic('Tools', 'runtimes', 'Node, Bun & Deno', 'Run Kiem under a specific executable and distinguish runtime compatibility from package installation.', [
    part('node', 'Node and npm', 'Use Node.js 22.18 or newer and npm. In your generated project, check which runtime the CLI is using and verify the production output.',
      'Terminal · generated project', `npm run kiem -- doctor
npm run check
npm run build
npm run preview`),
    part('scripts', 'pnpm and Yarn Classic', 'Run npm install in a generated project. These script runners use that existing installation. The pnpm 12 option prevents a second dependency installation.',
      'Terminal · generated project', `pnpm --config.verifyDepsBeforeRun=false run build
pnpm --config.verifyDepsBeforeRun=false run check
yarn run build
yarn run check`,
      'Choose one script runner.'),
    part('bun', 'Bun (experimental)', 'Run these commands in the generated project after installing dependencies. Use --bun to ensure that the CLI runs on Bun, even when Node is installed.',
      'Terminal · generated project', `bun --bun run kiem doctor
bun --bun run check
bun --bun run build
bun --bun run dev`,
      'A fresh bun install needs access to registry package metadata. You can also use npm install and run the scripts with Bun.'),
    part('deno', 'Deno (experimental)', 'Run the generator under Deno to get native tasks in deno.json. If prompted, skip Git and dependency installation to avoid granting subprocess permissions. Review loader code and dependencies before granting file, environment or native module access.',
      'Terminal · parent directory', `deno run --allow-read --allow-write npm:create-kiem@alpha my-site
cd my-site
deno install
deno task kiem doctor
deno task build
deno task check`),
    part('checkout', 'Test a framework checkout', 'Contributors can compare the same source tree under each runtime. Use npm ci at the repository root first. Deno 2.9.10 failed to import a bundled dependency from the root npm lockfile during a clean deno install.',
      'Terminal · repository root', `npm ci
npm run build
node scripts/runtime-smoke.mjs node
bun scripts/runtime-smoke.mjs bun
deno run --allow-read --allow-write --allow-env --allow-ffi scripts/runtime-smoke.mjs deno`),
    part('output', 'Choose a deployment target separately', 'Your build tool runs on your machine. Static pages can be served by a file host. For request rendering, form actions and API routes, the Node adapter emits a server and the Cloudflare adapter emits a Worker.',
      'Terminal · inspect a generated site', `kiem routes
kiem check --static
kiem why / --server`),
  ]),
  topic('Ship', 'deployment', 'Build & deploy', 'Pick the output that fits your host. Serve only public files and keep server code and manifests private.', [
    part('static', 'Static hosting', 'Run the checks below in a generated project. Upload only dist/client to a static host. Configure directory indexes and use 404.html as the error document if you created a 404 page.',
      'Terminal', `kiem check --static
kiem build
kiem preview`,
      'Preview runs a local server. No command here changes a deployment or DNS.'),
    part('site', 'Sitemaps and robots', 'Set a production origin to generate sitemap.xml and robots.txt at build time. Kiem lists concrete static URLs and excludes request routes and the 404 page. Existing files in public take priority.',
      'kiem.config.json', `{
  "site": "https://example.com"
}`,
      'Use an origin with http or https, without a path. Put canonical links in your layout.'),
    part('node', 'Node server', 'For a project with request routes, enable Node and rebuild. Deploy the entire dist directory to the server. Keep dist/client as the only public directory.',
      'Terminal', `kiem add node
kiem build
node dist/server.mjs`,
      'The server uses 127.0.0.1:3000 by default. Configure HOST and PORT for your platform. A fully static build needs no server entry.'),
    part('cloudflare', 'Cloudflare', 'Use kiem add cloudflare. Kiem writes dist/wrangler.jsonc and an assets directory. A request route, page action or API endpoint adds dist/worker.mjs. Use Web APIs in Worker loaders. To request a custom hostname, set cloudflareDomain in the config.',
      'kiem.config.json', `{
  "cloudflare": true,
  "cloudflareDomain": "example.com",
  "site": "https://example.com"
}`,
      'With Wrangler installed, run wrangler dev --config dist/wrangler.jsonc after building. Review the generated name and custom domain before deploying.'),
  ]),
  topic('Ship', 'troubleshooting', 'Troubleshooting', 'Narrow a failure down to the project, a template binding, a loader or a browser asset.', [
    part('project', 'No pages or command not found', 'Open the generated project directory containing package.json and src/pages. Install its dependencies, then check the project root and route list. If npm could not find create-kiem, check the npm tag with npm view create-kiem@alpha version.',
      'Terminal · generated project', `npm install
npm run kiem -- doctor
npm run kiem -- routes`,
      'For a project linked to a source checkout, run npm run build in the framework repository if lib is missing.'),
    part('property', 'Unknown property', 'Check spelling and scope. Loaders return objects. Loops introduce a local item. Components see props, while a slot sees the caller. For an optional link, check the last property with data-if before binding it.',
      'Guard an optional link', `<a data-if="talk.slides" data-bind-href="talk.slides">Slides</a>`,
      'A missing intermediate object still fails. Check it on a parent element first.'),
    part('paths', 'Missing route or duplicate output', 'Match each bracketed filename with a paths() key. Values must be strings. Check for another file that maps to the same URL, such as /notes.kiem and /notes/index.kiem.',
      'Terminal', `kiem routes --json
kiem inspect /notes/basil
kiem why /notes/basil --server`),
    part('budget', 'Unexpected browser JavaScript', 'A state scope in a shared component or layout can add a runtime to many pages. Inspect the path reported for each binding. Check external scripts separately when the size is unknown.',
      'Terminal', `kiem why / --js
kiem check / --max-js 0 --json`,
      'To keep a page static and interactive, use --static without a zero-byte limit. Static refers to when HTML is generated.'),
    part('response', 'A page needs an adapter', 'A loader exporting render = "request" needs Node or Cloudflare. Choose one and rebuild. If every visitor sees the same content, remove the request setting and return plain data at build time.',
      'Terminal', `kiem add node
kiem build
kiem preview`),
  ]),
]

export function groups(active = '') {
  return [...new Set(topics.map((item) => item.group))].map((title) => ({
    title,
    topics: topics.filter((item) => item.group === title).map((item) => ({
      ...item, current: active === item.slug ? 'page' : null,
      terms: [...new Set([item.title, item.description, ...item.sections.flatMap((s) => [s.title, s.text, s.code, s.note])]
        .join(' ').toLowerCase().split(/\s+/))].join(' '),
    })),
  }))
}
