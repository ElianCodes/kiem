# Should local state update attributes and classes?

**Defer · [#120](https://github.com/Kiemlabs/kiem/issues/120) · 30 December 2026.**
Keep render bindings and browser state separate. The four proposed outputs
saved 420 bytes of hand-written JavaScript in this example. The page still
needed a module to handle Escape, restore focus and reveal working controls.
Total JavaScript grew by 2,646 bytes. The experiment adds no public syntax.

## What to use today

For a simple disclosure, use `<details>` with a `<summary>`. A separate
native disclosure built with **0 B of JavaScript**. For a navigation button
with custom keyboard behavior, follow the [documented module](../site/src/content/docs/state.md#disclosure).
Start with the navigation visible and JS-only buttons hidden. Attach the
handlers, call `setOpen(false)`, then reveal the buttons. Reuse that function
on Escape before returning focus to the trigger.

```js
function setOpen(open) {
  links.hidden = !open
  toggle.setAttribute('aria-expanded', String(open))
}
toggle.addEventListener('click', () => setOpen(links.hidden))
pause.addEventListener('click', () => {
  const paused = !refresh.disabled
  pause.setAttribute('aria-pressed', String(paused))
  pause.classList.toggle('is-paused', paused)
  refresh.disabled = paused
})
```

The [complete page](../scripts/experiments/state-attributes/menu.mjs)
uses a button and ordinary navigation links. Keyboard focus follows normal
Tab order. A second button, **Pause updates**, disables the native **Refresh**
submit button. Its label stays constant so the pressed state carries the
change. The class adds visual emphasis while retaining the original class.

## What the prototype tried

The two builds use the same structure, form, styles, IDs and initial content.
The experimental version adds `data-state='{"open":true,"paused":false}'` on
`main`, `data-show="open"` on the navigation and the following button attributes.
These names are ordinary user data in alpha.11.

| Button | Extra markup in the experiment |
| --- | --- |
| Menu | `data-on-click="open = !open" data-live-aria-expanded="open"` |
| Pause updates | `data-on-click="paused = !paused" data-live-aria-pressed="paused" data-live-class="is-paused:paused"` |
| Refresh | `data-live-disabled="paused"` |

The [allowlist](../scripts/experiments/state-attributes/live.mjs) accepts
one boolean key in the nearest scope. Write ARIA values as the strings
`"true"` and `"false"`. Set the native disabled property so false removes
the attribute. Toggle a single literal class token. Only buttons qualify.
Reject missing keys, type mismatches, expressions, conflicting render
bindings, multiple tokens and unsupported targets. Exclude event handlers,
URLs, styles, HTML and arbitrary attributes. No expression evaluation,
navigation or CSS parsing is needed.

An initially false `data-show` would hide the links before JavaScript
arrives. The prototype starts open. Its module triggers a click after mount
to close the disclosure and again on Escape when open. This keeps the
runtime's private state synchronized, but synthetic clicks can reach unrelated
listeners. The ordinary module can set the desired state directly. Neither
ARIA updates alone nor a class toggle can decide where focus belongs.

### Rendering and editor behavior

`data-bind-aria-expanded="open"` reads loader data, props or a loop item
once. An identically named local key cannot supply that value. A missing
render value produced `UNKNOWN_PROPERTY`. A loader returning `false` produced
`aria-expanded="false"`, which stayed fixed when `data-show` changed in
the [scope regression](../test/state-scope.test.mjs).

Current completion tests offered the local `open` key inside `data-show`
and excluded it from both the render binding and the experimental attribute.
If revisited, reserve the new names only with explicit opt-in. Label
`data-bind-*` as **Render once** and `data-live-*` as **Browser state** in
hover and completion details. Limit suggestions to eligible buttons and
boolean keys from the nearest literal scope. Link each reference to its
JSON key. For dynamic scopes, avoid guessing. Diagnose conflicting writers
at the attribute and offer no automatic rewrite between lifetimes.

## Measured output

The [comparison](../scripts/experiments/state-attributes/check.mjs) used
`36c5feb`, Node 24.24.0 and production builds. Values are bytes on a cold
load. HTML includes inline JavaScript. JS sums inline code and the external
runtime. Total counts the HTML and each external asset once. Gzip compresses
each resource separately at level 9 and excludes HTTP headers.

| Build | HTML | Inline JS | Runtime | JS | Total | Gzip total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ordinary module | 1,618 | 895 | 0 | 895 | 1,618 | 724 |
| Four live outputs plus focus module | 1,512 | 475 | 3,066 | 3,541 | 4,578 | 2,156 |

The same experimental template built with the unchanged runtime selected
`show` and `toggle`, costing 2,367 B. Those bindings alone leave the new
attributes inert. Adding all four outputs cost **699 B** in that bundle.
Even if the page already needed that exact runtime, the prototype would add
279 B of JS compared with keeping the ordinary module alongside it. This
last figure is arithmetic for one page. Shared caches and repeated controls
can change the tradeoff.

The script inserts the extra effects into a disposable copy of the compiled
client and uses Kiem's existing bundler and byte accounting. It checks the
literal fixture separately before building. It does not implement compiler
diagnostics, initial attribute generation, new editor features or independent
feature stripping. Reconsider after measuring several repeated widgets and
a version that includes only the selected outputs.

## Keyboard and accessibility results

Both builds produced matching names, roles and properties for the tested
controls, navigation and links in seven scripted Chromium accessibility
tree snapshots per build and one additional snapshot with scripts disabled.
Blocking only the prototype's external runtime while leaving inline scripts
enabled also preserved the same fallback and keyboard order.

| Action | Observed in both builds |
| --- | --- |
| Disable JavaScript | Home and Refresh remained reachable. Hidden script controls were absent from the accessibility tree. |
| Tab to Menu and press Enter | Expanded changed from false to true. Main navigation and Home appeared in the tree. |
| Tab to Home, then Escape | Navigation closed, expanded returned to false and focus returned to Menu. |
| Press Space twice on Menu | The disclosure opened and closed. |
| Tab to Pause updates, then Space | Pressed became true, the class appeared and Refresh became disabled. Tab skipped Refresh. |
| Shift+Tab, then Enter | Pressed returned to false, the class cleared and Refresh was enabled. Tab and Enter submitted `?refresh=once`. |

**No screen reader was available.** Chromium's accessibility tree verifies
the exposed state. Actual announcements remain unverified. Before adopting
a binding, repeat the sequence with a screen reader and record the browser,
reader, announced expanded and pressed states, disabled state in browse mode
and focus return after Escape.

## Repeat locally

With repository dependencies installed, run the following. The second
invocation requires Python 3.10+, Playwright for Python and a local Chromium
executable. The [browser check](../scripts/experiments/state-attributes/keyboard.py)
uses an isolated offline context and fulfills requests from the build
directory. Tested with Playwright 1.62.0 and Chromium 158.0.8127.0.

```sh
npm run build:framework
node scripts/experiments/state-attributes/check.mjs
node scripts/experiments/state-attributes/check.mjs "$CHROMIUM"
node --test test/state-scope.test.mjs test/client.test.mjs test/editor-features.test.mjs
```

The first invocation skips browser checks. The separate regression run
passed 27 tests.
