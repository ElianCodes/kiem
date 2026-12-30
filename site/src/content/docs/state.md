# Local state & form fields

Add browser behavior to one part of a page. Each instance has its own state and shares one runtime with the other instances.

## [Start a scope](#scope)

`data-state` holds a flat JSON object of strings, booleans and finite numbers. Each binding reads the closest `data-state` scope. Starting in alpha.12, Kiem writes the initial text and field defaults into the HTML. State wins if the preview markup disagrees. On alpha.11, put matching initial text and form values in the markup so visitors see them before JavaScript loads.

```kiem src/components/Counter.kiem
<div data-state='{"count":0}'>
  <output data-value="count">0</output>
  <button type="button" data-on-click="count++">Add one</button>
  <button type="button" data-on-click="count = 0">Reset</button>
</div>
```

## [Start from a loader](#loader)

This example requires alpha.12 or later. Return a plain object and bind the whole object to `data-state`. Everything in this object is visible in the page source. Include only public values.

```ts src/pages/guest.page.ts
export function load() {
  return {
    initial: { name: 'Eli "Green" & Jo 🌱', seats: 2, updates: true },
  }
}
```

```kiem src/pages/guest.kiem
<form data-bind-data-state="initial">
  <label>Name <input name="name" data-model="name"></label>
  <label>Seats <input name="seats" type="number" data-model="seats"></label>
  <label><input name="updates" type="checkbox" data-model="updates"> Send updates</label>
  <p><span data-value="name"></span> · <output data-value="seats"></output> seats</p>
  <button type="reset">Reset</button>
</form>
```

Open `/guest/` with JavaScript disabled. Check the name, two seats and checked box. With JavaScript enabled, edit the name and watch the text change. **Reset** restores the loader values. Browser edits stay local to this page.

Kiem serializes the object and escapes it for an HTML attribute. A JSON string from `JSON.stringify(initial)` also works. Avoid `data-state='{"name":"{{ name }}"}'`. A quote or backslash in the name can change the JSON. For nested data that only needs to be read by a script, use [an inert JSON block](/docs/templates/#bindings).

## [Choose a binding](#bindings)

| What should change? | Use | When it runs |
| --- | --- | --- |
| Include an element if the loader returns a value | `data-if` | During rendering |
| Show or hide an existing element | `data-show` | Initially and on local state changes |
| Set an attribute from a loader, prop or loop item | `data-bind-*` | During rendering |
| Update an attribute after a click or manage focus | A JavaScript module | In the browser |

Suppose a menu has `data-state='{"open":false}'` and a button with `data-on-click="open = !open"`. The links follow `data-show="open"`. Adding `data-bind-aria-expanded="open"` to the button looks natural, but it reads [render data](/docs/templates/#bindings). With no render value called `open`, Kiem reports `UNKNOWN_PROPERTY`.

If `load()` returns `{ open: false }`, the page renders with `aria-expanded="false"`. Clicking the button now reveals the links while that attribute stays `"false"`. The loader value and browser state have separate lifetimes, even with the same name.

## [Build an accessible disclosure](#disclosure)

For a simple disclosure, let the browser handle the open state and keyboard controls. This example ships 0 B of JavaScript.

```kiem src/pages/links.kiem
<details>
  <summary>Menu</summary>
  <nav aria-label="Main"><a href="/">Home</a></nav>
</details>
```

For a custom button that closes on Escape, use one function to update both `hidden` and `aria-expanded`. The links remain available if the module never loads. Give each menu its own IDs if you add more than one.

```kiem src/pages/menu.kiem
<div id="site-menu">
  <button type="button" aria-controls="site-links" hidden>Menu</button>
  <nav id="site-links" aria-label="Main"><a href="/">Home</a></nav>
</div>
<script type="module">
  const menu = document.getElementById('site-menu')
  const button = menu.querySelector('button')
  const links = document.getElementById('site-links')

  function setOpen(open) {
    links.hidden = !open
    button.setAttribute('aria-expanded', String(open))
  }

  button.addEventListener('click', () => setOpen(links.hidden))
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || links.hidden) return
    setOpen(false)
    button.focus()
  })
  setOpen(false)
  button.hidden = false
</script>
```

Open `/menu/`, click **Menu** and press Tab to focus **Home**. Press Escape to close the navigation and return focus to the button.

## [Bind a form field](#model)

Use a string for `text`, `search`, `email`, `tel`, `url`, `<textarea>`, a single-select dropdown or radio buttons with explicit values. Use a boolean for a checkbox and a number for `number` or `range` inputs.

```kiem A live estimate
<form data-state='{"seats":2,"room":"Hall"}'>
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
  <p data-show='room === "Garden"'>Bring a jacket.</p>
  <p data-show="seats >= 6">We’ll reserve a large table.</p>
  <button type="reset">Reset estimate</button>
</form>
```

Choose an initial room that matches an option's `value`, or its text if the option has no `value` attribute. For an empty string, include `<option value="">Choose a room</option>`. Without a match, an ordinary dropdown shows the first enabled option before JavaScript loads and clears the selection on mount. On static pages, `kiem check` reports `UNMATCHED_SELECT_VALUE` when this would happen. Request-only values need a separate check in the browser.

Keep the initial seat count and later assignments within the slider's range. A slider with `max="8"` submits 8 even if `seats++` takes the estimate to 9. Use `data-show="seats < 8"` on the increment button. Validate the submitted values on the server.

> Controls bound to one key stay in sync when each control can represent the value. Reset restores the initial `data-state` values of this form’s bound controls. Clearing a number field keeps its last valid value until a new number is entered.

**Typing before the module loads.** On first mount Kiem compares each field with its rendered HTML default. An untouched field starts from `data-state`. If a visitor has already picked Garden, the dropdown, room name and jacket reminder all reflect that choice. If several fields for the same key have changed, the last edited field in document order wins.

Autofill and values restored on reload or back/forward navigation follow the same rule if present at mount. After mount Kiem listens for `input` and `change`. A page restored from the browser’s back/forward cache keeps its mounted state. Kiem does not detect silent changes after mount or save values across visits.

To try this, throttle the network and reload the estimate. Change the room before the module arrives, then choose **Reset estimate**. The room should return to Hall and the reminder should disappear.

## [Toggle a section](#visibility)

`data-show` keeps an element in the DOM. Kiem sets `hidden` in the initial HTML when the condition is false, so the visitor sees the right message before JavaScript loads. The browser updates visibility whenever the local state changes. Use `data-if` when the renderer should leave the element out of the HTML entirely.

```kiem A checkbox and a conditional field
<div data-state='{"extra":false}'>
  <label><input type="checkbox" data-model="extra"> Add a guest</label>
  <p data-show="extra">Bring one extra chair.</p>
  <p data-show="!extra">One seat is reserved.</p>
</div>
```

Open [Water a seedling in the playground](https://play.kiem.build/). Choose **Drain** to go below zero. Choose **Add water** twice to reach one, then **Reset** to return to zero. The **HTML** tab shows the initial state. The **Preview** tab responds to clicks.

```kiem Water a seedling
<main data-state='{"drops":0}'>
  <p>Water balance · <output data-value="drops">0</output></p>
  <div role="status">
    <p data-show="drops < 0">Too dry. Add water.</p>
    <p data-show="drops === 0">Just enough water.</p>
    <p data-show="drops > 0">Too wet. Drain a drop.</p>
  </div>
  <button data-on-click="drops++">Add water</button>
  <button data-on-click="drops--">Drain</button>
  <button data-on-click="drops = 0">Reset</button>
</main>
```

| Condition | Rule |
| --- | --- |
| `extra` or `!extra` | Test a key or invert its truth value. An empty string, zero and `false` are falsy. |
| `drops < 0` or `seats >= 6` | Use `<`, `<=`, `>` or `>=` with a number on each side. |
| `room === "Garden"` or `drops !== 0` | Compare a key to a JSON string, number or boolean of the same type. Use single quotes around the HTML attribute for a string comparison. |

Each condition reads one key from the closest `data-state`. Put a literal on the right. Kiem rejects a second key, calls, arithmetic and chained comparisons. It never evaluates the attribute as JavaScript.

## [Choose an action](#actions)

`data-on-click` is Kiem’s only event directive. It accepts a numeric increment or decrement, a boolean inversion or a JSON literal of the same type. Arbitrary JavaScript expressions are rejected. For submission, use a [native form action](/docs/forms/#form) or register a `submit` listener in a module. Kiem leaves `data-on-submit` as an ordinary HTML data attribute.

Inside a form, a button submits by default. A click can increment the counter and then reload the page. Use `<button type="button" data-on-click="count++">Add one</button>` for a local change. Write `type="submit"` when you intend to send the form.

`kiem lint` and the editor warn with `IMPLICIT_FORM_SUBMIT` when the button and form share a template. The editor offers `type="button"` as a Quick Fix. `lint --fix` leaves the choice to you. Run `kiem check` to catch a button rendered by a component inside its caller’s form on a static page.

```js Examples · one action per data-on-click
count++
count--
open = !open
name = "Guest"
count = 0
```

## [See what ships](#bundle)

Run these commands in the demo starter. Add `<p data-show="count >= 3">Three or more</p>` inside the counter, then run them again.

```shell Terminal
npm run kiem -- why / --js
npm run --silent kiem -- inspect / --json
```

Look for `show` and `compare` in `clientFeatures`. The new condition adds visibility and comparison code. The counter still ships no form bindings. Remove the counter entirely and the page needs 0 B of Kiem JavaScript. A page with just `data-state` and `data-show` also needs 0 B because Kiem writes the initial visibility into the HTML.

Static pages include only the bindings that rendered. Two pages with the same features share one cached module. On a request route, Kiem prepares a module for all the branches that the route could render. A response without any active bindings skips that module. Development and the playground keep all bindings available while you edit.
