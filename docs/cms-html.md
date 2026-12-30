# Rendering CMS content

**Decision for [#125](https://github.com/Kiemlabs/kiem/issues/125) · 30 December 2026**

Keep CMS HTML as text on static pages, Node and Workers. Do not add a raw HTML binding or a trust flag. An editor who pastes formatted text into a CMS should not gain control over the page's scripts, links or document structure. This decision also means Kiem cannot preserve arbitrary CMS formatting, even for an editorial team you trust.

## Give the template control of the markup

Ask the CMS for structured fields or a plain-text rendition. Check their types in the loader and return only the fields you plan to publish. Choose the tags and IDs in the template. For example, a gardening article can emphasize the plant name without accepting a tag from the author.

```ts
export function load() {
  const article = { plant: 'Basil', advice: 'needs light & warmth.' }
  return { plant: article.plant, advice: article.advice }
}
```

```kiem
<h2 id="care">Care</h2>
<p><strong data-text="plant"></strong> {{ advice }}</p>
```

If the CMS only returns HTML, request a different export or show the source explicitly as text. The [example loader](../scripts/experiments/cms-html/article.page.ts) names the field `sourceText`. Both `{{ sourceText }}` and `<div data-text="sourceText"></div>` show the literal tags. Escaping does not turn HTML into readable prose. Avoid returning the source at all if it contains private notes.

A static page reads the fields at build time. Rebuild to publish an edit. With `render = 'request'`, the Node or Worker handler loads and escapes the fields for each rendered response. Neither path requires a client script.

[Markdown](../src/markdown.ts) has a separate trust decision. A static loader can call `markdown(source)` for a reviewed author file. The [renderer](../packages/markdown/index.mjs) permits raw HTML. Never pass an untrusted CMS response through it to recover formatting. The [template](../src/template.ts) requires a rendered Markdown value for `data-markdown`. A string or an object shaped like `{ html }` fails with `INVALID_MARKDOWN_CONTENT` when Markdown is enabled. [Request routes](../src/project.ts) reject this binding at compile time with `STATIC_MARKDOWN`.

## Options considered

| Option | Where trust is decided | Trade-off |
| --- | --- | --- |
| Explicit trusted HTML value | A loader would have to create a distinct runtime value. A template edit, TypeScript cast or JSON field alone could never authorize insertion. | Records a decision but does nothing to check future edits, pasted markup or imported links. It would also require rules for where a fragment can be inserted. |
| Optional sanitizer | A loader would invoke a reviewed policy before rendering. Only its validated result could be accepted. | Could keep some formatting. Requires a maintained parser, clear element and URL rules, and equivalent results on build hosts and Workers. A policy change would require rebuilding cached pages. |
| **No raw CMS HTML support** | Loaders return ordinary data. Templates own all markup and [escape](../src/markup.ts) text. | Works across all three targets without a new dependency. Authors need structured fields for formatting. |

## What survives rendering

- Script tags, event attributes, Kiem directives and braces in CMS text stay visible as characters. None become elements, handlers, state or a second round of template evaluation.
- Safe and unsafe URLs inside the source are equally inert. No link is created. If the design needs a link, validate a separate destination against the project's allowed destinations in the loader and bind that field to an anchor.
- CMS headings add no outline entries or anchors. Duplicate IDs in the source cannot collide with each other or the page's own `care` heading. The template owns heading levels and stable IDs.
- An unmatched closing tag or unfinished paragraph stays text. It cannot close the container or absorb the next sibling. Kiem does not repair or partially render the fragment.

Revisit an optional integration when a real publishing workflow needs formatting that structured fields cannot express. Require a loader-only operation, a documented policy for the cases above, equivalent DOM results on all three targets and a clear failure for unsupported input. Never fall back to inserting the original string. Keep processing off the client. If a proposal adds browser code, include it in route reports and budget checks before adoption.

## Verify the decision

Run from the repository root with dependencies installed. The [experiment](../scripts/experiments/cms-html/cms-html.test.mjs) uses local files and generated handlers. It runs the Worker bundle under Node without a deployment.

```sh
npm run build:framework
node --test scripts/experiments/cms-html/*.test.mjs test/markdown.test.mjs
```

At [4bf2fe0](https://github.com/Kiemlabs/kiem/tree/4bf2fe046a742e6ab336225e98a259008efd5518), both [fixtures](../scripts/experiments/cms-html/fixtures.json) passed against the [same template](../scripts/experiments/cms-html/article.kiem) in the emitted static files, Node responses and Worker responses. The tests compare parsed DOM structure and exact text, then switch only the text binding to Markdown with the integration enabled and assert the rejection.

All three targets reported **0 bytes of direct browser JavaScript**, no script references, no client sources and no unmeasured scripts. Static reports inspect the generated HTML. Request reports describe potential template code at build time, so the test inspects both real response bodies as well. Server bundle bytes are separate from this measurement.
