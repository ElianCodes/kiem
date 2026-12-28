import counter from '../components/Counter.kiem?raw'

// Pass snippets to <Example> as text. They stay copyable without becoming bindings
// or adding the client runtime to the documentation.
const examples = {
  page: `<main>
  <h1>Meetup in Gent</h1>
</main>`,

  loader: `export const talks = [
  { slug: 'html', title: 'HTML first', start: '18:00', lab: true },
  { slug: 'css', title: 'CSS grids', start: '19:00', lab: false }
]

export function load() {
  return { city: 'Gent', talks }
}`,

  list: `<main>
  <h1>Meetup in {{ city }}</h1>
  <article data-each="talk of talks">
    <h2 data-text="talk.title"></h2>
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
    <strong data-if="talk.lab">Workshop</strong>
  </article>
</main>`,

  talk: `<article>
  <h2>{{ props.item.title }}</h2>
  <strong data-if="props.item.lab">Workshop</strong>
  <slot />
</article>`,

  component: `<main>
  <h1>Meetup in {{ city }}</h1>
  <Talk data-each="talk of talks" data-bind-item="talk">
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
  </Talk>
</main>`,

  counter: counter.trim(),

  interactive: `<main>
  <h1>Meetup in {{ city }}</h1>
  <Talk data-each="talk of talks" data-bind-item="talk">
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
    <Counter />
  </Talk>
</main>`,

  badge: `<div data-state='{"name":"","open":false}'>
  <label>Name <input data-model="name"></label>
  <button type="button" data-on-click="open = !open">
    Toggle badge
  </button>
  <p data-show="open" hidden>
    Hello, <span data-value="name"></span>!
  </p>
</div>`,

  paths: `import { talks } from '../meetup.page'

export function paths() {
  return talks.map(({ slug }) => ({ slug }))
}

export function load({ params }: { params: { slug: string } }) {
  const talk = talks.find(item => item.slug === params.slug)
  if (!talk) throw new Error('Unknown talk')
  return { talk }
}`,

  detail: `<main>
  <a href="/meetup/">All talks</a>
  <h1>{{ talk.title }}</h1>
  <p>Starts at {{ talk.start }}</p>
</main>`,

  linked: `<h2><a href="/talks/{{ props.item.slug }}/">{{ props.item.title }}</a></h2>`,

  styles: `.frame {
  max-width: 42rem;
  margin: 3rem auto;
  padding: 0 1rem;
  font: 1.125rem/1.5 system-ui, sans-serif;
}`,

  layout: `<!doctype html>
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
</html>`,

  scheduleLayout: `<Shell title="Schedule">
  <h1>Meetup in {{ city }}</h1>
  <Talk data-each="talk of talks" data-bind-item="talk">
    <time data-bind-datetime="talk.start">{{ talk.start }}</time>
    <Counter />
  </Talk>
</Shell>`,

  talkLayout: `<Shell data-bind-title="talk.title">
  <template slot="head">
    <meta name="description" content="{{ talk.title }} starts at {{ talk.start }}">
  </template>
  <h1>{{ talk.title }}</h1>
  <p>Starts at {{ talk.start }}</p>
</Shell>`,

  request: `export const render = 'request'

export function load({ request }: { request: Request }) {
  const url = new URL(request.url)
  return { name: url.searchParams.get('name') || 'guest' }
}`,

  welcome: `<main>
  <h1>Welcome, {{ name }}!</h1>
  <a href="/meetup/">See the schedule</a>
</main>`,

  response: `export const render = 'request'

export function load({ request, headers }: { request: Request, headers: Headers }) {
  const query = new URL(request.url).searchParams
  const name = query.get('name') || 'guest'
  if (query.get('format') === 'json') return Response.json({ name })
  headers.set('Content-Language', 'en')
  return { name }
}`,

  missing: `<Shell title="Page missing">
  <h1>We couldn’t find that page.</h1>
  <p>Use the All talks link to get back to the schedule.</p>
</Shell>`,

  styled: `<link rel="stylesheet" href="/style.css">`,
}

const commands = [
  { command: 'kiem create my-site', description: 'Choose a template, integrations, Git and dependency installation. Use --yes for a minimal project without prompts.' },
  { command: 'kiem dev --port 5173', description: 'Develop with Vite. Save a page or component to reload it.' },
  { command: 'kiem make page meetup', description: 'Create src/pages/meetup.kiem. Use a quoted name like \'talks/[slug]\' to generate a parameterized route and loader.' },
  { command: 'kiem make loader meetup', description: 'Create a matching .page.ts file with a load() function.' },
  { command: 'kiem make action signup', description: 'Create a POST handler for a signup page that has no loader yet. If it has a loader, add POST in that file.' },
  { command: 'kiem make api signup', description: 'Create src/pages/api/signup.ts with a GET handler that returns JSON. API routes and form actions need Node or Cloudflare.' },
  { command: 'kiem make component Talk', description: 'Create a PascalCase component with a default slot.' },
  { command: 'kiem make layout Shell', description: 'Create a document with a title prop and a slot in src/layouts/Shell.kiem.' },
  { command: 'kiem add tailwind markdown', description: 'Enable one or more features in kiem.config.json. Node and Cloudflare use the names node and cloudflare.' },
  { command: 'kiem routes', description: 'List discovered routes, render modes and browser JS sizes.' },
  { command: 'kiem inspect /', description: 'Find the page file, loader and components. Add --js, --css or --server for explanations.' },
  { command: 'kiem why /', description: 'Explain the render mode, scripts and styles. Omit the route to compare all pages.' },
  { command: 'kiem check /talks/html --static --max-js 0', description: 'Fail if the talk page needs a server or exceeds the JS budget. Omit both constraints for basic validation.' },
  { command: 'kiem check --links', description: 'Check local destinations in static HTML. Use kiem why / --links to follow individual references.' },
  { command: 'kiem fmt --check', description: 'Report templates that need formatting. Omit --check to write the changes.' },
  { command: 'kiem lint --deny-warnings', description: 'Fail on template errors or warnings. Run kiem lint --fix to remove redundant roles.' },
  { command: 'kiem lsp --stdio', description: 'Start the language server for an editor. The VS Code extension starts its bundled server automatically.' },
  { command: 'kiem doctor', description: 'Report the project root, tools and feature flags without executing page modules.' },
  { command: 'kiem build', description: 'Generate production files in dist/ and report the cost per route.' },
  { command: 'kiem preview --port 4173', description: 'Serve the last build. Rebuild to pick up source edits.' },
]

export function load() {
  return { commands, examples }
}
