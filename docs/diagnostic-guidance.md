# Teaching through diagnostics

**Design proposal** · The reference point is [Kiem 0.0.1-alpha.4](https://github.com/Kiemlabs/kiem/tree/v0.0.1-alpha.4). Only the first section describes shipped behavior. New rule names, wording and delivery choices below are candidates for review.

[Design principles](design-principles.md) · [Why this? interaction design](why-this.md) · [Diagnostic inventory work](https://github.com/Kiemlabs/kiem/issues/68)

## Template lint in alpha.4

[Template lint](../src/lint.ts) has three built-in warnings. [Diagnostics v1](../diagnostics.schema.json) has two severities, `error` and `warning`. An optional `suggestion` string can already accompany a diagnostic. It can contain a replacement such as `post.title`. An `edit` also carries exact before and after text.

| Template warning | What Kiem checks | What the developer can decide |
| --- | --- | --- |
| `MISSING_ALT` | An image lacks both `alt` and `data-bind-alt`. | Explain the image's purpose here. Decorative images can use `alt=""`. |
| `DUPLICATE_ID` | A literal ID repeats in a template. The first occurrence is related. | Give each instance its own ID and update its references. The same code can be an **error** at validation after rendering. |
| `REDUNDANT_ROLE` | A literal role repeats the implicit role on a supported native element. | A single-line redundant role can be removed with `lint --fix`. Review CSS or script selectors that depend on the attribute. |

In a generated project, run `npm run --silent kiem -- lint --json`. Warnings normally exit 0. `--deny-warnings` makes them fail lint. In a trusted project, `npm run --silent kiem -- check --json` can also evaluate loaders and rendered data. See the [diagnostic walkthrough](../site/src/content/docs/diagnostics.md).

### Changes since alpha.4

[PR #76](https://github.com/Kiemlabs/kiem/pull/76) merged the client scope hint, direct JS accounting and a fourth template warning, `UNSUPPORTED_EVENT_DIRECTIVE`. On a form, `data-on-submit` triggers that warning even if another library owns the attribute. Check intentional uses before enabling `--deny-warnings`. Reuse the existing explanation when inspecting the same form.

### Rendered metadata in review

[PR #80](https://github.com/Kiemlabs/kiem/pull/80) proposes an opt-in `kiem check --seo` pass. The catalog below uses its codes where the findings overlap. Keep the scope of each finding visible in the CLI, editor and agent output.

- Two canonical tags on one page produce `SEO_MULTIPLE_CANONICAL`. Two pages sharing a preferred URL produce `SEO_DUPLICATE_CANONICAL`. An intentional alias can explain the latter. Show the related routes before suggesting an edit.
- `SEO_MISSING_CANONICAL` describes the generated head. A deployment can supply a canonical through HTTP headers. Ask the author to verify the response before adding a second source.
- `SEO_MISSING_TITLE` concerns one page. `SEO_DUPLICATE_TITLE` compares pages even when the author selects just one route. Keep those comparisons when a local UI dismisses a finding.

These checks skip request routes, error documents and pages excluded by robots metadata. A skipped page contributes no evidence of a pass.

## One useful lesson

Consider this otherwise valid form.

```html
<form action="/signup/" method="post">
  <label for="email">Email address</label>
  <input id="email" type="email" autocomplete="email" required>
  <button type="submit">Subscribe</button>
</form>
```

An author can type an address, see native validation succeed and still send no address. Here is the proposed advice on demand.

> **This email field has no submission key.** The label uses `id` to find the field. The browser uses `name` to include its value in the form data.
>
> If the handler expects `email`, add `name="email"`. To verify, fill in a test address and check `new FormData(document.querySelector('form')).has('email')` before and after the edit.

The browser behavior is certain. The author's intent is open. A filter field may be deliberately excluded. Offer the suggestion in form inspection and let the author choose the key. Never log the address.

## How to read the catalog

- **H · Hint** enriches a diagnostic that already exists. Reuse its code, severity, phase and location. Suppress the generic hint only when the evidence supports a better one.
- **W · Warning candidate** identifies a specific, reproducible risk. Test each rule in an opt-in preview before considering it for default lint. A new default warning affects projects using `--deny-warnings`.
- **S · Suggestion** explains an opportunity or a choice. Show it on request, in a hover or beside a relevant `why` result. Keep it out of warning counts and CI exit codes.
- **Source** means a template or known declarations, without executing project code. **Page** means the complete rendered document, including slots and loops. **Build** means project and production output. **Browser** means an observed interaction, computed layout or trace in an explicitly connected local session.

Each row names the earliest evidence worth using. When evidence is incomplete, refrain from issuing the finding. A requested explanation can say what is still unknown and how to measure it. Quoted examples, code fences and component props need their own context before applying HTML rules.

## 1. Better hints on existing failures

| Existing code | Evidence | More useful explanation | Guard against bad advice |
| --- | --- | --- | --- |
| H `UNKNOWN_PROPERTY` | Page · `posts.title` in `post of posts`, with a matching item key | “The list has no title. Each post does. Try `post.title` and rerun with at least one post.” | With an empty list the body may never run. Never infer the item shape from the variable name alone. |
| H `UNKNOWN_PROPERTY` | Page · a missing `data-bind-*` name exists in the nearest `data-state` | “`open` lives in the browser. This attribute reads render data. Update the control and panel together.” | A valid render binding with the same name is a separate case. See `DISCLOSURE_STATE`. |
| H `MISSING_STATE` | Page · a client directive has no enclosing scope | “This action needs local state. Put the initial value on the smallest shared ancestor.” | A scope may come from a layout or caller. Check the composed document. |
| H `UNKNOWN_STATE_KEY` | Page · key absent in the closest scope | “This control reads the nearest state. Check its keys and whether a nested scope hides an outer value.” | Match the installed release. Older syntax can treat a whole comparison as one name. |
| H `INVALID_SHOW` | Source or page · comparison fails on the selected release | “A numeric key needs a numeric literal. Try `drops < 0` with a number on each side.” | Separate parse errors, two-key comparisons and type mismatches. Verify comparison support before showing syntax. |
| H `INVALID_MODEL` | Page · incompatible field type and bound value | “A checkbox exposes checked state. Initialize this key with a boolean.” | A radio group, range or text field has different rules. Use the actual field type. |
| H `INVALID_TEXT_TARGET` | Source · `data-text` on a JSON script | “Script contents have different escaping rules. Verify the emitted payload with a JSON parser.” | Link only to a supported recipe. Never suggest unrestricted raw HTML. |
| H `UNSAFE_ATTRIBUTE` | Page · dynamic `srcset` is rejected on alpha.4 | “This attribute contains several candidate URLs. Use a reviewed literal candidate list for this release.” | Do not imply support for a proposed image helper. Keep URL validation intact. |
| H `INVALID_COMPONENT_NAME` | Build · `src/components/blog/Card.kiem` on alpha.4 | “Kiem discovers PascalCase components directly under `src/components`. Check for an existing Card before moving it.” | Inspect layout names too. Never silently flatten a tree. |
| H `BROKEN_LINK` | Build · form action has no known local target | “Check the path. If your host handles this POST, verify its rewrite separately.” | Do not prescribe an adapter or declare the endpoint dead from static HTML alone. |
| H `REQUEST_ROUTE` | Build · static check fails on an otherwise prebuilt page with a POST action | “GET can serve HTML. This form still needs a server for POST. Run `kiem why /signup --server`.” | Substitute the actual route. Separate API endpoints from request-rendered pages. |
| H `JS_BUDGET` | Build · a route exceeds its configured limit | “Trace the direct scripts with `kiem why /blog --js`. The first interactive component can introduce a shared runtime.” | Use the actual path and bytes. On alpha.4 distinguish inert inline JSON in the old accounting. |
| H `UNMEASURED_JS` | Build · a script size cannot be established | “This check could not size a script. Inspect a network trace before drawing a conclusion.” | Unknown bytes are not zero. Never fetch a third-party URL automatically. |

## 2. Kiem templates and publication

| Candidate | Show when | What to teach or try | Stay quiet when |
| --- | --- | --- | --- |
| W `AMBIGUOUS_FLAG` | Source · a bare component flag or a literal `"false"` reaches a known boolean condition | “The bare value is an empty string. The text ‘false’ is truthy. Bind a real boolean and inspect both outcomes.” | Native HTML boolean attributes, text props or an unresolved receiver. |
| S `CUSTOM_EVENT_OWNER` | Source · the author inspects an unrecognized action-like attribute such as `data-on-change` in a Kiem scope | “Kiem has no handler for this spelling. Use a module for custom events, or check which library reads this attribute.” | An existing warning already covers it, a known third party owns it or this release supports the binding. Never remove arbitrary `data-*`. |
| W `SEO_INVALID_JSON_LD` | Page · an inline JSON-LD script has a body that fails JSON parsing | “The published data cannot be parsed. Braces inside this script may have been emitted literally.” | External scripts, examples in code blocks or valid JSON containing braces as text. Include the braces hint only if observed. |
| S `UNEXERCISED_LOOP` | Page · the inspected render produced zero iterations of the selected loop | “No item binding ran here. Check a fixture with one row before assuming the body works.” | Routine empty lists outside an explicit coverage inspection. |
| S `UNDERSCORE_ROUTE` | Build · route review includes a concrete path under an underscore-prefixed directory | “This file is public. Move drafts outside published roots and rebuild.” | Explicitly intended public paths. Never silently exclude every underscore URL. |
| S `SITEMAP_NOINDEX` | Build · a URL listed in the site's sitemap has rendered robots metadata excluding indexing | “Check whether this URL belongs in discovery. Removing it from the sitemap still leaves the file reachable.” | External pages, unresolved policy or a documented exception. |
| W `SEO_MULTIPLE_CANONICAL` | Page · more than one canonical link in the generated head | “Check whether the layout and page both set the preferred URL. Choose one owner.” | A single link on each of several pages is a different check. Avoid claiming destinations disagree when the values match. |
| S `CANONICAL_MISMATCH` | Build · a page in the configured sitemap explicitly prefers another URL | “Verify which URL should be listed. Keep intentional aliases accessible if required.” | No configured origin or an explicitly recorded alias policy. |
| S `UNUSED_CLIENT_STATE` | Source · an inspected example uses only initial state for visibility with no updater | “This can render once. Use `data-if` if the element should be absent, or retain `data-show` for the initial DOM.” | A module, nested use or an unresolved control might update the state. Do not remove it. |

## 3. Semantics, keyboard and accessibility

| Candidate | Show when | What to teach or try | Stay quiet when |
| --- | --- | --- | --- |
| W `DOCUMENT_LANGUAGE` | Page · a complete HTML document has no usable root `lang` | “Speech tools use the page language for pronunciation. Set the language of this page on `html`.” | Fragments, or the document is outside the check's HTML scope. Never guess a language from a URL. |
| W `SEO_MISSING_TITLE` | Page · a standalone document has no nonblank title | “Give this page a title people can identify in their tabs and history.” | A fragment or an embedded document whose title is intentionally supplied elsewhere. |
| W `LABEL_TARGET` | Page · a literal `label[for]` points at no labelable control in a complete static form | “The label cannot focus this field. Match `for` to the control's unique `id`.” | Wrapped labels without `for`, unresolved custom elements or deferred content. |
| W `DANGLING_ARIA_REFERENCE` | Page · a settled static tree has unresolved tokens in `aria-labelledby` or `aria-describedby` | “This reference cannot contribute its name or description. Check the missing ID.” | Dynamic insertion, unresolved tree boundaries or only a source fragment. Hidden referenced text can be valid. |
| W `UNNAMED_CONTROL` | Browser · an exposed interactive control has no computed accessible name | “People hear a control with no purpose. Add a visible label or a suitable accessible name.” | A valid name comes from text, an image, a reference, a slot or the platform. Missing visible text alone proves nothing. |
| W `FOCUS_IN_HIDDEN_TREE` | Browser · Tab reaches a control under `aria-hidden="true"` | “Keyboard focus entered content hidden from assistive technology. Keep focus and exposure in sync.” | The subtree is inert or otherwise unreachable. A negative tabindex alone is insufficient evidence. |
| W `DISCLOSURE_STATE` | Browser · a known disclosure changes panel visibility while its explicit `aria-expanded` reports the opposite after settling | “The panel opened, but the control still announces collapsed. Update both from one interaction.” | No verified relationship, ongoing transition or native control managing its own state. |
| W `BROKEN_SKIP_TARGET` | Page · an identified skip link has no focus destination in the built page | “This shortcut misses the main content. Match its fragment and verify the next Tab stop.” | `BROKEN_LINK` already covers it. Attach the lesson there instead. |
| S `POSITIVE_TAB_ORDER` | Page · a control has a positive `tabindex` | “This overrides document order. Try arranging controls in reading order, then tab through them.” | `0`, `-1` or an intentional focus strategy under review. |
| S `HEADING_JUMP` | Page · consecutive headings in one reviewed content outline jump down multiple levels | “Check whether the heading describes a subsection or just needs smaller styling.” | A return to a higher level, separate regions or an uncertain document outline. |
| S `VISIBLE_FOCUS` | Browser · keyboard focus moves without a perceptible indicator in the tested theme | “Try a visible `:focus-visible` style. Verify it against the surrounding colors.” | A custom indicator is visible. A source rule such as `outline: none` alone is inconclusive. |
| S `REDUCED_MOTION` | Browser · the same large, nonessential transition persists under a reduced-motion preference | “Offer a quieter transition while keeping the result understandable.” | Essential motion, a working alternative or no comparison run. |

For a11y reviews, retain the exact page state and test the interaction manually. Use the [WAI labels tutorial](https://www.w3.org/WAI/tutorials/forms/labels/), [disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) and [WCAG quick reference](https://www.w3.org/WAI/WCAG22/quickref/) as guides. An empty list of findings is not a conformance claim.
## 4. Forms and progressive enhancement

| Candidate | Show when | What to teach or try | Stay quiet when |
| --- | --- | --- | --- |
| S `FIELD_WITHOUT_NAME` | Page · a user-editable control associated with a native submission has no nonempty name | “This value has no submission key. Check `FormData` and add the key the handler expects.” | Disabled controls, UI-only filters, custom payloads, submit buttons and special image controls. |
| S `IMPLICIT_SUBMIT` | Page · a button with a local click action also resolves to a submit button in its form | “This click can submit the form too. Use `type="button"` if the local action is all you want.” | Explicit submit intent, no form owner, or the effective button behavior is unresolved. Resolve `form` first. |
| S `DISABLED_FIELD_OMITTED` | Browser · a field expected by the scenario is missing from native form data because it is disabled | “Disabled fields are skipped. For a supported text field that should still submit, consider `readonly`.” | Deliberate omission, a duplicate submitted value, or a control without read-only semantics. |
| S `CHECKBOX_OMITTED` | Browser · a test expects an explicit false value from an unchecked native checkbox | “Unchecked boxes contribute no entry. Decide how the handler represents absence.” | An optional field, a deliberately absent value or a client that serializes a boolean explicitly. |
| S `FIELD_PURPOSE` | Page · an identified personal-information field in a sign-up flow lacks autocomplete guidance | “Help browsers fill the right address. For the user's email, consider `autocomplete="email"`.” | Search fields, another person's data, explicit policy, or an uncertain purpose. Never infer from private values. |
| W `SUBMIT_UNREACHABLE` | Browser · a declared no-script path cannot submit the form by keyboard or an enabled submit control | “This form cannot complete without the module. Provide a native path or explain the requirement.” | A documented JS-only workflow or implicit submission demonstrably works. |
| S `FORM_ERROR_RECOVERY` | Browser · a failed native POST leads to a plain error with no correction flow | “Return a labelled form, connect the message to the field and let the visitor retry.” | A machine-facing JSON endpoint or a working recovery path. Never repopulate secrets. |
| S `DOUBLE_SUBMISSION` | Browser · one simulated rapid activation sequence sends duplicate writes to the mock handler | “Guard the pending state and make retries safe on the server.” | Deliberate multi-request protocols or a live action that cannot be replayed safely. |
| S `UNANNOUNCED_STATUS` | Browser · a tested asynchronous form changes status with no accessible notification or focus change | “Expose the outcome through an appropriate status region or focus the error summary.” | A native response, existing live region or unverified assistive-technology behavior. |

Try the [FormData constructor](https://developer.mozilla.org/en-US/docs/Web/API/FormData/FormData) and [WAI error notifications](https://www.w3.org/WAI/tutorials/forms/notifications/). Test with a mock backend and synthetic values.

## 5. Images and layout

| Candidate | Show when | What to teach or try | Stay quiet when |
| --- | --- | --- | --- |
| S `IMAGE_SPACE` | Page · a local raster image lacks positive intrinsic dimensions and no space reservation is known | “Dimensions help reserve space. Check the image ratio and layout before adding them.” | CSS or a wrapper reserves space, an art-directed source changes ratios, or the image is outside layout. Never report measured CLS from markup. |
| W `INVALID_IMAGE_CANDIDATE` | Page · a parsed `srcset` candidate has an invalid descriptor or the list mixes density and width descriptors | “The browser may discard a candidate. Use one descriptor family and actual intrinsic widths.” | A valid density list, an implicit 1x candidate, or an incomplete parser. Never split naively on commas. |
| S `IMAGE_SLOT_SIZE` | Browser · a width-based candidate list overestimates the measured slot and a smaller candidate covers CSS width × DPR | “The image occupies 360 CSS px here. At 2×, about 720 source pixels suffice. Check `sizes` and the selected URL.” | Density descriptors, adequate `sizes="auto"`, intentional zoom or no better candidate. |
| S `LAZY_HIGH_PRIORITY` | Page · one image uses both `loading="lazy"` and `fetchpriority="high"` | “High priority doesn’t remove the lazy-loading delay. Decide when this image should start loading.” | A deliberately deferred but important image or a more specific LCP finding. |
| S `LAZY_LCP_IMAGE` | Browser · repeated cold loads identify a lazy image as the LCP element at this viewport | “The largest visible image starts late. Try removing lazy loading here and measure again.” | A filename or position is the only clue. Never set every image to high priority. |
| S `IMAGE_PRELOAD_MISMATCH` | Browser · a preload transfers bytes but a different candidate is used and the preload has no consumer in the trace | “Check `imagesrcset`, `imagesizes`, media and request mode against the selected image.” | A cached response, a reused preload or different page state. |
| S `IMAGE_FORMAT_TRIAL` | Build · a local offline comparison shows a meaningful size reduction at equivalent dimensions | “Compare the preview and byte counts before choosing a format. Keep a working fallback.” | Missing comparison, animation, required original format, vector art or unacceptable visual differences. |
| S `IMAGE_UPSCALE` | Build · generated variants upscale a known raster source without an explicit request | “A larger file cannot recover missing detail. Cap the generated widths or provide a larger source.” | A vector, an intentional transform or unknown source dimensions. |
| S `IMAGE_SHIFT` | Browser · a repeatable shift is attributable to an image box changing size as it loads | “Reserve this box's aspect ratio before the response arrives. Recheck the shift on a cold load.” | A nearby element moved but evidence points to another cause. Merge with `IMAGE_SPACE`. |

Use the [alt decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/), [responsive image guide](https://web.dev/learn/images/descriptive/) and [LCP guidance](https://web.dev/articles/optimize-lcp). Leave missing local candidate URLs to the [link checker proposal](https://github.com/Kiemlabs/kiem/issues/63).

## 6. Performance and delivery

| Candidate | Show when | What to teach or try | Stay quiet when |
| --- | --- | --- | --- |
| S `FIRST_CLIENT_BINDING` | Build · two comparable builds show a static route going from zero direct JS to a client runtime | “The counter introduced this runtime. Inspect its import path and compare the page without it.” | No prior build, incomparable flags or another feature shares the cost. Attribute the route delta honestly. |
| S `SHARED_LAYOUT_COST` | Build · a new binding in a shared layout introduces JS on previously static reading pages | “This change affects several routes. Would a page-specific slot serve the same purpose?” | Interaction is intentionally global or the path to the layout is speculative. |
| S `DIRECT_BYTES_ONLY` | Build · the user inspects an entry containing imports outside the direct script count | “The budget counts entry scripts. Use a browser trace to include imported modules and deferred requests.” | A complete dependency measurement is already available. Explain once per report. |
| S `PARSER_BLOCKING_SCRIPT` | Browser · an external classic script measurably interrupts parsing in a trace | “If the script can wait until parsing finishes, compare `defer` and retest execution order.” | Modules, inert data, intentional early execution or an unmeasured delay. Never auto-add `async`. |
| S `DUPLICATE_TRANSFER` | Browser · matching content is transferred twice on the same navigation | “Inspect the initiators and request modes. Reuse a single asset where the contracts agree.” | Cache hits, partial ranges, intentional variants or unverified identity. |
| S `FONT_SHIFT` | Browser · a repeatable font swap changes text geometry and shifts nearby content | “Compare fallback metrics and font loading. Check a cold load with the final typeface.” | Only a font declaration is known. A font URL alone gives no layout evidence. |
| S `INTERACTION_DELAY` | Browser · a repeatable local interaction trace identifies blocking work before the next paint | “Inspect this handler's long task and defer work outside the critical interaction.” | No repeatable attribution. One trace cannot establish field INP. |
| S `BUILD_INVALIDATION` | Build · repeatable edit traces rebuild unrelated generated assets | “Check input dependencies and cache keys. Compare cold build and one-file rebuild separately.” | Cold caches, toolchain changes or a global dependency genuinely changed. |

Report raw bytes, network transfer and browser timings in their own units. Include the tested conditions. Keep [field Web Vitals](https://web.dev/articles/vitals) separate from lab observations.

## 7. Modern web alternatives

These are contextual suggestions in an explicit review or a learning example. Source resemblance alone cannot establish that a replacement is appropriate. Treat these rows as review questions, never as rules for automatic migration.

| Candidate | Show when | What to teach or try | Stay quiet when |
| --- | --- | --- | --- |
| S `NATIVE_DISCLOSURE` | Page · author asks about a simple local expand/collapse region | “Can `details` and `summary` provide the keyboard behavior and open state you need?” | Tabs, navigation with special focus rules or state controlled by a different workflow. |
| S `NATIVE_POPOVER` | Page · author wants a nonmodal, light-dismissible surface | “Try a popover and its invoker. Check Escape, focus and a usable fallback.” | A modal, ARIA menu or custom focus model requires other behavior. |
| S `NATIVE_DIALOG` | Page · author describes a modal interaction | “Compare `dialog.showModal()` with the current focus management. Name the dialog and test closing it.” | An inline panel or nonmodal disclosure. Never assume an overlay is modal. |
| S `NATIVE_BUTTON` | Browser · a generic click target performs an action but keyboard activation fails | “A button already supports keyboard activation. Choose its type for the surrounding form.” | Navigation, an existing accessible widget or unclear intent. |
| S `NATIVE_CONSTRAINTS` | Page · author asks how to express a simple, known input constraint | “Consider `required`, `type` or `min` for browser feedback. Validate again on the server.” | Cross-field rules or custom logic the native constraint cannot express. |
| S `CONTAINER_LAYOUT` | Browser · a component responds only to its own available width through repeated JS measurement | “Try a CSS container query for the visual change. Check the narrow fallback.” | Geometry drives behavior, a canvas, reporting or compatibility outside the supported range. |
| S `NATIVE_LINK` | Browser · a simulated link only navigates and fails normal keyboard or new-tab behavior | “Use an anchor with a real destination. Enhance navigation if needed.” | A command, form submission or intentional composite widget. |

Include [platform availability](https://web.dev/baseline), a fallback and a link to the relevant [disclosure](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/details), [popover](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API) or [dialog](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog) documentation. Avoid blanket “use newer HTML” messages.
## First implementation slice

1. **Improve a known error.** Start with [the client scope mix-up](https://github.com/Kiemlabs/kiem/issues/59). Exercise the [merged implementation](https://github.com/Kiemlabs/kiem/pull/76) of the `UNKNOWN_PROPERTY` explanation. Show it only when the closest client scope actually contains that name. Keep the existing spelling hint for an unrelated typo.
2. **Catch a silent mistake.** Pilot [`AMBIGUOUS_FLAG`](https://github.com/Kiemlabs/kiem/issues/57) and `INVALID_JSON_LD`. Exercise a literal, a bound value, both boolean outcomes and an inert data block that parses successfully. No automatic changes to publication intent or data.
3. **Teach without interrupting.** Try `FIELD_WITHOUT_NAME`, `CUSTOM_EVENT_OWNER` and `IMAGE_SPACE` as requested explanations. Ask reviewers which suggestions changed a decision and which were noise.
4. **Prove one browser case.** Use `DISCLOSURE_STATE` in [Why this?](why-this.md). Require both an opening and a closing observation. Only then consider image selection and network comparisons.

### A rule earns its place

- **Write the counterexample first.** For every trigger, keep a failing case, a corrected case, a legitimate look-alike and a case with insufficient evidence. Test relevant slots, loops, generated markup and a stale source edit. Check the message as well as the code.
- **Limit interruption.** Surface one cause at the owning location. Group repeated instances by rule and origin with a count and expandable affected routes. A cascade of missing-target hints should yield to the duplicate ID causing them. Never repeat a lesson on every refresh. Allow a local dismissal scoped to the rule and source, without hiding compiler errors or changing CI.
- **Keep the contract.** Key explanations by release, phase and code. Use `hint` for a short lesson and preserve existing replacement suggestions. If optional advice travels as structured data, give it a separate, versioned review result. Avoid adding a third severity to diagnostics v1.
- **Honor authorship.** Offer a source change only when the range and `edit.before` still match. Positions are one-based UTF-16 columns with an exclusive end. Never write to generated output. Avoid automatic changes to accessible names, loading priority, server ownership, script order or boolean intent.
- **Measure usefulness.** In [the first-session evaluation](https://github.com/Kiemlabs/kiem/issues/69), track incorrect warnings on the negative fixtures and whether a developer can solve a related task without the original message. A smaller warning count alone says little about learning.
