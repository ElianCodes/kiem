# Let a module update a preference

**Decision for [#121](https://github.com/Kiemlabs/kiem/issues/121) · Defer a public bridge.** Use a module for the full interaction when it needs storage, fetch or a custom lifecycle. Keep Kiem state for interactions that can stay inside the markup. Give a value one owner. Reading rendered text back, synthesizing a click or depending on listener order couples a module to the exact component markup.

## What works today

Use this fragment twice on a page. Without scripting each disclosure remains usable. Add the module once on that page, following the [public script workflow](browser-entries.md).

```html
<details data-preference="more-posts">
  <summary>Show more posts</summary>
  <a href="/archive/">Archive</a>
</details>
<script type="module" src="/preferences.js"></script>
```

```js
// public/preferences.js
for (const panel of document.querySelectorAll('details[data-preference]')) {
  const key = 'site:' + panel.dataset.preference
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null) panel.open = saved === 'true'
  } catch { /* The HTML default still works. */ }
  panel.addEventListener('toggle', () => {
    try { localStorage.setItem(key, String(panel.open)) } catch { /* Session only. */ }
  })
}
```

Use a distinct storage key for independent preferences. For a count fetched from a service, put the initial server value in an `output` element. Let the same module request the count, validate it as a finite number and update `textContent`. Preserve the original value on failure. Abort outstanding work when removing the panel.

## What the experiment found

The [test](../scripts/experiments/state-access.test.mjs) instruments a disposable copy of the compiled client at the end of a successful mount. It exercises the real key checks and rendering effects. Nothing imports this experiment from the package or generated pages. Its event names and handles are private test choices.

| Approach | How it works | Cost and consequence |
| --- | --- | --- |
| DOM events | A non-bubbling request on the exact scope supplies a reply callback. The listener validates the write and emits changes. | A synchronous read needs a response channel. A module can register a listener before mount but the request has no receiver then. Event names can collide and any same-page script can send or imitate them. |
| Scope handle | A weak map returns a handle for one mounted root. A read, checked write and subscription share the same state and effects. | Easier to type and test. Both parties must use the same runtime instance. A second imported client can have an entirely separate map. This needs an explicit module ownership and teardown contract. |
| Ordinary module | Own the whole interaction, including storage and request cancellation. | No extra framework bytes, no second state store and no connection to Kiem internals. The author handles failure and cleanup. |

Both prototypes leave unmarked roots private. Access returns nothing before mount. A nested root has its own handle. Every write must name an existing key and match its scalar type. Non-finite numbers fail. Reads and changes run synchronously after render effects. Repeating a value does not notify twice. Call the returned unsubscribe function before dropping a listener. Abort pending fetches and ignore stale results. A disconnected root rejects writes and the prototype removes its connection when the observer sees the removal. Remounting a detached instance, batched writes and reentrant observers would need explicit semantics before adoption.

Run from the checkout with dependencies installed.

```sh
npm run build:framework
node --test scripts/experiments/state-access.test.mjs
```

The two strategies restored a stored preference in one panel while blocked storage left the other panel unchanged. A mocked fetch updated a counter after a click. A cancelled result left a detached panel unchanged. An unmodified client ignored the synthetic API request and handled the real button. The tests use a simulated DOM and a mocked response. There is no network or persistent storage access.
