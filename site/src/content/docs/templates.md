# Templates & components

Bind loader data to HTML, render a list, pass typed values to a component and keep ordinary HTML intact.

## [Supply page data](#data)

A page can be plain HTML. When it needs data, add a matching loader. Its return value provides the template names. Compute derived values in the loader.

```ts src/pages/notes.page.ts
export function load() {
  const notes = [
    { title: 'Sow basil', url: '/basil/', ready: true },
    { title: 'Thin carrots', url: null, ready: false },
  ]
  return { notes, total: notes.length }
}
```

## [Repeat and conditionally render](#repeat)

Use `data-each` to repeat an element. The item is in scope on that element and its children. An empty array creates no rows. A falsy `data-if` skips the element before its bindings are read.

```kiem src/pages/notes.kiem
<h1>{{ total }} notes</h1>
<ul>
  <li data-each="note of notes">
    <strong data-text="note.title"></strong>
    <a data-if="note.url" data-bind-href="note.url">Read</a>
    <span data-if="note.ready">Ready to plant</span>
  </li>
</ul>
```

## [Show an empty list message](#empty)

An empty array is truthy. `data-if="talks"` still shows its element when `talks` is `[]`. Use `talks.length` to show the list only when it has rows. Compute the opposite condition in the loader, after filtering.

```ts src/pages/talks.page.ts
const schedule = [
  { slug: 'seeds', title: 'Saving seeds', confirmed: false },
  { slug: 'soil', title: 'Healthy soil', confirmed: false },
  { slug: 'water', title: 'Water wisely', confirmed: false },
]

export function load() {
  const talks = schedule
    .filter(talk => talk.confirmed)
    .map((talk, index) => ({ ...talk, number: index + 1 }))
  return { talks, noUpcoming: talks.length === 0 }
}
```

```kiem src/pages/talks.kiem
<h1>Upcoming talks</h1>
<p data-if="noUpcoming">No talks scheduled yet.</p>
<ul data-if="talks.length">
  <li data-each="talk of talks" id="talk-{{ talk.slug }}">
    Talk {{ talk.number }} · {{ talk.title }}
  </li>
</ul>
```

Visit `/talks/` to see the message. Set `confirmed` to `true` for Healthy soil and refresh. The message disappears and the first row reads “Talk 1 · Healthy soil”. Confirm Saving seeds as well. Healthy soil becomes Talk 2 and keeps its `#talk-soil` link.

Use an `<ol>` for ordinary numbering. When the number belongs in a label, compute it after filtering and sorting. `data-each` introduces only the item name. `data-if` accepts property paths. Negation like `!talks`, arithmetic and calls belong in the loader. [Browser visibility](/docs/state/#visibility) uses a separate `data-show` condition.

Kiem preserves `data-else` as an attribute. It never pairs it with a preceding `data-if`, so both elements can appear. Starting in alpha.12, `kiem lint` and the matching language server warn on ordinary elements about a bare `data-else` or `data-else=""` with `UNSUPPORTED_ELSE_DIRECTIVE`. Use a separate `data-if` for the fallback. There is no automatic fix. If a library reads the marker, review the warning before enabling `--deny-warnings`.

## [Text and attributes](#bindings)

Double braces interpolate an escaped property path. `data-text` replaces the contents of one element. `data-bind-*` replaces an attribute, including a literal preview value. A `false` boolean removes a boolean HTML attribute. Use `null` to omit an ordinary attribute.

```kiem HTML with preview values
<a href="/sample/" data-bind-href="note.url"
   data-text="note.title">Sample title</a>
<input type="checkbox" data-bind-checked="note.ready">
```

> Keep expressions, calls and HTML strings out of bindings. Kiem rejects dynamic event attributes, inline `style` bindings and unsafe URL schemes.

| Choose | Reads | Result |
| --- | --- | --- |
| `data-if` | Render data | Omits the element when the condition is falsy. |
| `data-bind-*` | Render data | Writes the attribute once per render. |
| `data-json` | Plain object or array | Writes JSON inside an inert inline script. |
| `data-show` | Nearest `data-state` | Keeps the element in the DOM and toggles `hidden`. |
| Custom JavaScript | Browser events | Updates attributes or moves focus as needed. |

An `open` value from `load()` and an `open` key in `data-state` are independent. If the user can toggle a menu, see [how to keep visibility and accessible state in sync](/docs/state/#disclosure).

For article metadata, pass a plain object to a script in the head. This loader supplies both the page title and a JSON-LD headline.

```ts src/pages/article.page.ts
export function load() {
  const title = 'Basil & mint'
  return {
    title,
    graph: { '@context': 'https://schema.org', '@type': 'Article', headline: title },
  }
}
```

```kiem src/layouts/Article.kiem
<!doctype html>
<html lang="en">
  <head><title>{{ props.title }}</title><slot name="head" /></head>
  <body><article><slot /></article></body>
</html>
```

```kiem src/pages/article.kiem
<Article data-bind-title="title">
  <template slot="head">
    <script type="application/ld+json" data-json="graph"></script>
  </template>
  <h1>{{ title }}</h1>
</Article>
```

The resulting head contains this block. Read it with `JSON.parse(script.textContent)` to recover the original object.

```html Rendered script
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"Basil \u0026 mint"}</script>
```

Use an empty inline script with a literal `application/json` or `application/ld+json` type. Kiem escapes characters such as `<` inside strings so a title containing `</script>` stays data. The same binding works in a shared layout or component with `data-json="props.graph"`. In that case pass the object with `data-bind-graph="graph"`.

Pass the original data directly. Pre-serialized strings, cycles, functions, dates, undefined values and non-finite numbers cause a render diagnostic. Script bodies are raw text. Avoid `data-text` and interpolation inside scripts. Static JSON blocks appear separately in [the JavaScript report](/docs/cli/#check).

## [Show code with syntax highlighting](#syntax)

Use `data-syntax` on a `<code>` element. Bind the example as text so the tags and double braces appear as source. Kiem creates colored spans during rendering. The source stays copyable and a static page ships no JavaScript for highlighting.

```kiem src/components/Example.kiem
<pre tabindex="0"><code data-syntax="kiem" data-text="props.source"></code></pre>
```

> Choose `kiem`, `html`, `ts`, `js`, `json`, `css` or `shell`. A filename such as `welcome.page.ts` also works. Style the `tok-*` classes in your CSS. See `starter/public/style.css` in the Kiem repository for the full palette.

## [Extract a component](#props)

Use a PascalCase filename and the matching tag. A literal attribute passes a string. `data-bind-item` passes the object itself. Inside the component, values live under `props`. The caller supplies the slot contents.

For boolean props, bind the loader value. If a card uses `<b data-if="props.featured">Featured</b>`, then `<Card featured />` passes an empty string and hides the badge. Writing `<Card featured="false" />` passes a nonempty string and shows it. Use `<Card data-bind-featured="active" />` with a boolean `active` instead.

The same applies to a layout with `data-if="props.noindex"`. Pass `<Shell data-bind-noindex="draft">` a boolean to control the robots tag. `kiem lint` and the editor report `AMBIGUOUS_FLAG` at a bare flag or literal `"false"` used directly in a condition. Follow the related location to check intent. There is no automatic rewrite. Native HTML attributes such as `disabled` keep their usual behavior.

```kiem src/components/Note.kiem
<article>
  <h2>{{ props.item.title }}</h2>
  <slot />
</article>
```

## [Keep the caller in scope](#use)

Both the bound prop and the slot can read the loop variable. Component internals use their own scope.

```kiem src/pages/notes.kiem
<Note data-each="note of notes" data-bind-item="note">
  <span data-if="note.ready">Ready</span>
</Note>
```

> Run `kiem inspect /notes` to see the page, its loader and the components it reaches.
