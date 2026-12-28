# Local state & form fields

Add browser behavior to one part of a page. Each instance has its own state and shares one runtime with the other instances.

## [Start a scope](#scope)

`data-state` holds a flat JSON object of strings, booleans and finite numbers. `data-value` updates text content. Each directive reads the closest scope. Write an initial value in the HTML for the first paint.

```kiem src/components/Counter.kiem
<div data-state='{"count":0}'>
  <output data-value="count">0</output>
  <button type="button" data-on-click="count++">Add one</button>
  <button type="button" data-on-click="count = 0">Reset</button>
</div>
```

## [Bind a form field](#model)

Use a string for text, search, email, tel, url, textarea, a single-select dropdown or radio buttons with explicit values. Use a boolean for a checkbox and a number for number or range inputs.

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
  <button type="reset">Reset estimate</button>
</form>
```

> Controls bound to one key stay in sync. Reset restores the initial `data-state` values of this form’s bound controls. Clearing a number field keeps its last valid value until a new number is entered.

## [Toggle a section](#visibility)

`data-show` toggles the hidden attribute in the browser. `data-if` decides at render time whether the element appears in the HTML. Use native details for simple disclosures that need no shared state.

```kiem A checkbox and a conditional field
<div data-state='{"extra":false}'>
  <label><input type="checkbox" data-model="extra"> Add a guest</label>
  <p hidden data-show="extra">Bring one extra chair.</p>
</div>
```

## [Choose an action](#actions)

Clicks accept a numeric increment or decrement, a boolean inversion or a JSON literal of the same type. Arbitrary JavaScript expressions are rejected. Use a normal module script for custom logic.

```js Examples · one action per data-on-click
count++
count--
open = !open
name = "Guest"
count = 0
```

> A page with no rendered state scopes omits Kiem’s browser module. Check your own scripts with kiem why / --js.
