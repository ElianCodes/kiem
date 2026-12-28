# Troubleshooting

Narrow a failure down to the project, a template binding, a loader or a browser asset.

## [No pages or command not found](#project)

Open the generated project directory containing `package.json` and `src/pages`. Install its dependencies, then check the project root and route list. If npm could not find `create-kiem`, check the npm tag with `npm view create-kiem@alpha version`.

```shell Terminal · generated project
npm install
npm run kiem -- doctor
npm run kiem -- routes
```

> For a project linked to a source checkout, run `npm run build` in the framework repository if `lib` is missing.

## [Unknown property](#property)

Check spelling and scope. Loaders return objects. Loops introduce a local item. Components see `props`, while a slot sees the caller. For an optional link, check the last property with `data-if` before binding it.

```kiem Guard an optional link
<a data-if="talk.slides" data-bind-href="talk.slides">Slides</a>
```

> A missing intermediate object still fails. Check it on a parent element first.

For [visibility conditions](/docs/state/#visibility), `UNKNOWN_STATE_KEY` means the name on the left is missing from the closest `data-state`. Check spelling and nested scopes. For `INVALID_SHOW`, use one comparison with a literal of the same type. If `drops` is a number, write `data-show="drops < 0"`. Comparing it to the string `"0"` or a second key fails.

## [Missing route or duplicate output](#paths)

Match each bracketed filename with a `paths()` key. Values must be strings. Check for another file that maps to the same URL, such as `/notes.kiem` and `/notes/index.kiem`.

```shell Terminal
kiem routes --json
kiem inspect /notes/basil
kiem why /notes/basil --server
```

## [A blank page for missing URLs](#blank-404)

If a missing URL returns HTTP 404 with an empty body, [check the fallback configuration](/docs/error-pages/#hosting). Compare the [status and body](/docs/error-pages/#verify) on preview and your deployed host. A matching request loader can also return its own error body.

## [Unexpected browser JavaScript](#budget)

A state scope in a shared component or layout can add a runtime to many pages. Inspect the path reported for each binding. Check external scripts separately when the size is unknown.

```shell Terminal
kiem why / --js
kiem check / --max-js 0 --json
```

> To keep a page static and interactive, use `--static` without a zero-byte limit. Static refers to when HTML is generated.

## [A page needs an adapter](#response)

A loader exporting `render = "request"` needs Node or Cloudflare. Choose one and rebuild. If every visitor sees the same content, remove the request setting and return plain data at build time.

```shell Terminal
kiem add node
kiem build
kiem preview
```
