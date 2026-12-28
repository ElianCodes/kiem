# Routes & loaders

Turn files into URLs, generate one page per record and handle missing pages.

## [Map a filename to a URL](#files)

Use `.kiem` or `.html` in `src/pages`. A terminal `index` segment maps to the containing directory. The loader can end in `.page.ts`, `.page.js` or `.page.mjs`. Use one loader per page.

```text Examples
src/pages/index.kiem         /
src/pages/notes/index.kiem   /notes/
src/pages/notes/[slug].kiem  /notes/basil/
src/pages/404.kiem           /404.html
src/pages/500.kiem           /500.html
```

## [Keep drafts out of public routes](#drafts)

An underscore is part of a URL. For example, `src/pages/_blog/index.kiem` publishes `/_blog/`. An API such as `src/pages/api/_preview.ts` also registers a route with a server adapter. Discovery skips dot-prefixed entries. Static pages can also come from Markdown when enabled. Files in `public/` are copied as assets.

Keep unpublished work in a separate directory such as `drafts/` at the project root. If you use `paths()`, filter draft records before returning the list and before rendering links. A sitemap omission or a robots tag cannot prevent direct access.

Before deploying a migrated site, run `kiem routes`. Review each `UNDERSCORE_ROUTE` warning. The command shows one example per source file and leaves intentional URLs alone. Move draft templates, matching loaders, API handlers and private assets out of the published directories. Run `kiem routes` again, rebuild, restart preview and request the old URLs. Confirm they return 404. Remove stale files on the host as part of deployment.

## [Enumerate dynamic paths](#generate)

Run `kiem make page 'notes/[slug]'`. For a static route, `paths()` returns one object per URL. Values are non-empty strings made of letters, digits, underscores or hyphens. Kiem calls `load()` for each entry.

```ts src/pages/notes/[slug].page.ts
const notes = [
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
}
```

## [Read a record](#render)

A single template produces both pages. Run `kiem routes` to confirm the concrete URLs. Inspect `/notes/basil` to find its source file and loader.

```kiem src/pages/notes/[slug].kiem
<article>
  <h1>{{ note.title }}</h1>
  <a href="/">All notes</a>
</article>
```

## [Handle missing pages](#missing)

Create a static `404.kiem` page to emit `404.html`. The dev server and Node preview return it with HTTP status 404 for unmatched page URLs. On a static host, select this file as the error document.

```kiem src/pages/404.kiem
<h1>We could not find this note.</h1>
<a href="/">Browse the garden</a>
```

See [Error pages](/docs/error-pages/) for a complete 404 template, host configuration and tests. When a request route matches but a record is missing, [return a 404 response from the loader](/docs/error-pages/#response).

Starting with **Kiem 0.0.1-alpha.4**, [create a static 500 page](/docs/error-pages/#server-error) for uncaught errors on a request page.
