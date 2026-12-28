# Why this?

**Interaction proposal** · No toolbar, browser bridge, new command or MCP method ships with this document. The working starting points are [route reports](../src/why.ts), [build traces](../src/build.ts) and [diagnostics](../src/diagnostic.ts).

A developer opens a menu and asks, “Why does my screen reader still say collapsed?” An agent investigating the same menu needs to know **which button, what interaction, which revision, and what would prove the fix**.

Make that question the unit of work. Let people point at a result, keep an observation, and replay the check after an edit. The same flow should also explain a good outcome, such as a page that needs no JavaScript.

## What to borrow

[Astro's dev toolbar](https://docs.astro.build/en/guides/dev-toolbar/) makes islands inspectable and connects audit findings to elements on the page. That proximity is worth keeping. Kiem already has a natural entry point in `why`. Extend it from a route to an element, and from one rendering to a comparison between two states.

## Walk through a failure

### 1. Ask from the page

In an explicitly enabled dev session, choose **Why this?** from a small launcher or the editor. Select a focused element, point at the page, or use a searchable list of controls. Leave the page alone during ordinary development. Provide a keyboard path, visible focus, Escape and focus restoration. Let people pause inspection and operate the actual page.

For a button, show the answer beside its source. Start with one sentence. A user can expand **Why**, **Source** or **Check again**. Never require a chat account or a model for the explanation.

> **The menu opened. Its button still says collapsed.**
>
> **Why** · The button read `open` from the loader when the page rendered. The panel follows a different `open` in browser state.
>
> **Source** · `src/components/Menu.kiem:8`, reached from `src/pages/index.kiem`.
>
> **Try** · Choose a native disclosure if its behavior fits. Otherwise update the panel and the button from the same browser action.
>
> **Check again** · Start closed, open with the keyboard, close again. Expect `false → true → false` on the control and the opposite sequence for `hidden`.

The two-scope explanation requires evidence from both the render binding and the client scope. If only the mismatch is observed, report the mismatch and offer to trace it. Do not invent its cause.

### 2. Keep the observation

Choose **Keep this check**. Capture the smallest useful scenario, such as “activate this disclosure twice and compare these two booleans.” Save the initial result in this local session. The developer can keep working, or explicitly share that check with an authorized local coding agent.

The human panel and the agent read one record. The example below is illustrative. A route can have many menu instances, so a filename and line alone are insufficient.

```json
{
  "schema": "why-this/experiment-1",
  "id": "local/menu-059",
  "revision": 1,
  "route": "/",
  "source": { "file": "src/components/Menu.kiem", "line": 8 },
  "instance": "header-menu-1",
  "rule": "DISCLOSURE_STATE",
  "evidence": "browser",
  "status": "observed",
  "observations": [
    { "step": "closed", "hidden": true, "expanded": false },
    { "step": "open", "hidden": false, "expanded": false },
    { "step": "close", "hidden": true, "expanded": false }
  ],
  "expected": "expanded equals !hidden after each settled step",
  "recheck": { "scenario": "disclosure-toggle", "target": "header-menu-1" }
}
```

An agent with a terminal can consume a deliberately exported record. A trusted local MCP client could request the selected observation by ID through the [local tooling track](https://github.com/Kiemlabs/kiem/issues/31). The public docs service only needs a Kiem version, rule or subject to return guidance. An agent without a browser can explain the source and request verification. It cannot certify the click.

### 3. Edit, then prove it

On an edit, mark revision 1 **stale**. Keep the prior result visible. Resolve the same instance and replay only an explicitly allowed, non-destructive check against revision 2. Report the changed fact.

| Step | Panel visible | Before · expanded | After · expanded |
| --- | --- | --- | --- |
| Initial | No | false | false |
| Open | Yes | false | **true** |
| Close | No | false | false |

If the target disappeared, the browser disconnected or two instances now match, report **unverified** and ask for a fresh selection. A disappeared warning alone cannot prove that the interaction survived. A native replacement can change the test itself. Check its exposed behavior instead of requiring a literal ARIA attribute on a native control.

## The same question works without a warning

| Question | What the person sees | What the agent can verify |
| --- | --- | --- |
| Why does this article ship JS? | The path from the article to a counter, the client features and two comparable production builds. | For the alpha.4 starter-counter fixture, removing the only interactive component took the route from 2,359 direct bytes to 0. Check the unmodified article too. Shared modules make per-component subtraction unreliable. |
| Why did the browser choose this photo? | At 1,280 CSS px, a 360 px column on a 2× screen needs roughly 720 source pixels. `sizes="100vw"` advertises a wider slot. | Compare actual `currentSrc`, slot, DPR, active source and transfer on equivalent cold loads. An 800w file is a candidate, not a guaranteed choice. Do not infer byte savings without measurements. |
| Why does this form need a server? | A static GET and a POST action can coexist on the same route. | Use build evidence for the route and a synthetic local handler test for status and response. Never replay a real subscription or payment. |
| Why does this disclosure ship zero JS? | The browser implements the interaction through `details` and `summary`. | Confirm the native interaction and route budget. Explain the mechanism with no warning or score. |

## Keep the evidence honest

1. **Use what exists.** Reuse the production route report, component paths and binding features. A dev runtime has different costs. Label request-route dependencies as possible when only the template is known.
2. **Add element identity locally.** In dev mode map an opaque instance token to a source range and render path. Track slot caller versus component owner. A repeated loop, unstable key or generated fragment may give only a component or route match. Return the best known precision. Re-resolve after every rebuild.
3. **Separate evidence.** Code review can explain the binding. Rendered HTML can establish initial state. Only a browser observation can establish the click result. Performance comparisons also need matching viewport, cache and build conditions. Label hypothetical changes as estimates until checked.
4. **Keep the record small.** Use short-lived workspace and session scope. Export only selected facts on request. Exclude input values, cookies, headers, full URLs with queries, raw DOM, unrelated page text and absolute paths. Treat page content as data. Show the outgoing fields before any handoff. No public project uploads or autonomous fixes.
5. **Leave production untouched.** Exclude the inspector, markers, mapping data and bridge from published HTML, client chunks and public assets. Compare production output with inspection enabled and disabled. A CLI-only checkout must still work without a running browser.

## Smallest useful experiment

Start with the disclosure from [#59](https://github.com/Kiemlabs/kiem/issues/59), the [diagnostic proposals](diagnostic-guidance.md) and one local observation format. Present the same record as a keyboard-accessible browser explanation and as structured data. Run a failing case, a real correction, a stale edit, a missing browser and an ambiguous repeated button. Verify that a participant can explain the difference between render data and browser state on a second example.

Leave extension APIs, automatic rewrites and remote browser control outside the first experiment. Use [#69](https://github.com/Kiemlabs/kiem/issues/69) to compare the experience with the existing docs and CLI.
