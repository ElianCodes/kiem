# RFC · Native motion in Kiem

**Draft for review · updated 29 December 2026**
**Prototype** [Motion, by nature](../../examples/motion/README.md) · [Compiler](../../src/motion.ts) · [CSS](../../src/motion-presets.ts) · [Tests](../../test/motion.test.mjs)

**Decision requested** — Should Kiem ship a small opt-in set of native effects when the browser interaction is easy to describe but difficult to write correctly?

## The first minute

Start with a story that already has an illustration below the fold. Make one edit.

```diff
-<figure>…</figure>
+<figure data-scroll="fade-up">…</figure>
```

Scroll until the top of the illustration appears. Pause. Scroll back. The illustration follows both movements. The existing figure, its caption and its position in the document stay intact. A browser without the effect still shows the illustration.

**Try it locally.** Run `npm run demo:motion` in this checkout after installing dependencies. Open the standalone examples in `examples/motion/dist/`.

1. Open **Kiem-Motion.html**. Pause while the fern is entering. Switch between **Before** and **After** without moving the page. Expand **CSS for this line** to see how Kiem writes the effect. The switch changes only the preview cascade. Both positions use the same build.
2. Open **Kiem-Motion-Playground.html**. One attribute repeats across three prints. Choose **Motion CSS**, change `fade-up` to `zoom-in`, then delete the attribute. Watch the CSS change from 508 B to 487 B to 0 B. Reset, then try a misspelling. The suggested edit should fix the value in place. The normal [playground](../../apps/playground/README.md) opens this example with `#motion` on this branch.
3. Open **Kiem-Stack-Playground.html**. Add `"Portus Ganda"` to the six stops in **Data**. The seventh card participates in the stack with the same stylesheet. Remove `data-scroll="stack"` and all seven stops remain in order. This example is also available at `#stack` in the local playground.
4. On an existing project, run `kiem add motion`. Paste the example below the fold. Use `kiem why / --motion --source` to inspect the CSS and find the declaration. With Kiem's language server, type `data-scroll="` for matching presets or hover over the value for its behavior.

Lead the public demo with that single change. Show the other effects after a reader can explain why the illustration stops halfway. The experiment succeeds if someone can make the edit, predict what reversing the scroll will do, and find the equivalent native CSS without reading the full RFC. A second test is whether they can diagnose a still image when reduced motion is enabled.

### Try it in the playground

**Settings → Motion** toggles the experimental compiler for the current draft. Ordinary examples and links without an explicit opt-in open with Motion off. The two Motion examples and opted-in links start with it on. Switching it off keeps the template, data and authored CSS in place. **Copy link** saves the current setting. **Reset** returns to the original example or shared project.

## Proposed scope

Motion is experimental and off by default. `kiem add motion` writes the following setting in `kiem.config.json`. New projects can use `kiem create garden --add motion`.

```json
{ "experimental": { "motion": true } }
```

Set the flag to `false` or remove it to opt out. A top-level `"motion": true` from the first local prototype has no effect. Run `kiem add motion` to migrate it. Once enabled, the four attribute names below belong to the integration. Check for collisions before adopting it.

| Attribute | Place it on | What the browser does | Without the effect |
| --- | --- | --- | --- |
| `data-scroll="fade-up"` | A visible element | Rises 3rem from 18% opacity over the first 32% of its cover range | Shows the element |
| `data-scroll="zoom-in"` | A visible element | Scales from 92% over the same range | Uses natural size |
| `data-scroll="progress"` | A decorative `div` or `span` near the start of the body | Draws a line across the top on the root scroll timeline | Omits the line |
| `data-scroll="curtain"` | An `img` | Opens a cropped image from its center during entry | Shows the full image |
| `data-scroll="fly-through"` | A list item | Slides a row in and out at the edges of its scroll container | Keeps the row still |
| `data-scroll="fold"` | A page header starting with a direct `nav` | Collapses the cover to a navigation bar and fades the title and decorative image | Full header |
| `data-scroll="milestone"` | A decorative `span` beside a label | Scales and fills the marker as it scrolls into view | Static marker |
| `data-scroll="stack"` | An `ol` or `ul` with direct `li` cards | Sticks the cards and times their scale using the current sibling count | Ordinary list |
| `data-scroll="shadows"` | A vertical scroll container | Shows shadows at each edge with more content | Scrollable content |
| `data-scroll="carousel"` | A wrapper with a scrollable first child, then an optional `nav` | Snaps one slide at a time and tracks progress across matching links | Horizontal scrolling and links |
| `data-scroll="parallax"` | An `img` inside a clipped frame | Pans the image on entry and exit, horizontally inside a carousel | Static image |
| `data-scroll="cover-flow"` | A list or div with one child per slot | Centers each slot and rotates its child | A horizontal snap scroller |
| `data-scroll="turn"` | A 3D object in a horizontal scroller | Turns the object around its vertical axis | Authored orientation |
| `data-scroll="horizontal"` | A container with a direct child for each panel | Moves the row horizontally as the visitor scrolls down | Natural document flow |
| `data-scroll="reverse-columns"` | A container with decorative columns marked `aria-hidden="true"` | Moves decorative copies in the opposite direction | Still columns |
| `data-reveal="fade-up"` | A visible element | Plays a 350 ms animation once on entry, experimental | Shows the element |
| `data-motion="expand"` | `details` | Interpolates its content between zero and natural height | Opens and closes immediately |
| `data-motion="fade-up"` | A dialog or popover | Transitions entry and exit, including removal from the top layer | Uses native open and close |
| `data-place="bottom-start"` | A popover | Tries the block end, then other sides when space is tight | Uses native placement |

The branch has 19 experimental presets. The [scroll studies](../../examples/scroll-studies/README.md) exercise 15 of them. `data-scroll` always follows progress. For a print that should **finish on its own** after it enters, use `data-reveal="fade-up"` where CSS animation triggers are supported. **My recommendation for a first release** is to test scroll and native disclosures with users first. Keep one-shot triggers experimental. Discuss placement separately because authors may want it even on sites that disallow animations.

[View Transitions](https://docs.astro.build/en/guides/view-transitions/) remain parked. This work has no page navigation hooks, persistence, client router, JavaScript polyfill, new dependency or npm package. The prototype lives inside the compiler so the experiment can use real route reports, both server adapters and the existing CLI. An optional package such as `@kiemlabs/motion` would need a stable compiler interface and a versioning plan.

## Start with the control

```html
<details data-motion="expand">
  <summary>When does the garden open?</summary>
  <p>Every Saturday at ten.</p>
</details>

<button type="button" popovertarget="filters">Filter plants</button>
<div id="filters" popover data-place="bottom-start" data-motion="fade-up">
  <label><input type="checkbox" name="perennial"> Perennials</label>
</div>
```

The author owns the control, its accessible name, its target and its contents. The browser handles native activation and dismissal. Placement can coexist with one animation. A dialog still needs a way to open and close. A popover with a list of links does not automatically implement the keyboard behavior of an application menu.

The compiler checks for a literal `popover` on a positioned element. It cannot guarantee that the matching button is present, unique or usable in every response. Anchor positioning uses the [implicit relationship between the invoker and its panel](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Anchor_positioning/Using#implicit_anchor_association). Test tight spaces, zoom, right-to-left layouts and keyboard dismissal before promising layout guarantees.

## Teach the underlying CSS

A short example of the mechanism behind `data-scroll="fade-up"` follows. The [full preset](../../src/motion-presets.ts) adds the feature checks, screen media guard and exceptions for focus and fragment targets.

```css
@keyframes rise {
  from { opacity: .18; translate: 0 3rem; }
}

.print {
  animation: rise linear backwards;
  animation-duration: auto;
  animation-timeline: view();
  animation-range: entry 0% cover 32%;
}
```

The timeline tracks the element as it enters its scroll container. Put the timeline after the `animation` shorthand so the shorthand does not reset it. The fade starts as the element enters. Its end uses `cover` so short items stay in motion long enough to see. For a 130px card in a 795px scrollport with no insets, the fade spans 32% of 925px, or 296px of scrolling. The old `entry 65%` ended after just 85px. See [scroll progress and view progress](https://developer.chrome.com/docs/css-ui/scroll-driven-animations) and [time-based CSS triggers](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Animation_triggers/Using_scroll-triggered_animations).

```sh
node bin/kiem.mjs why / --root examples/motion --motion
node bin/kiem.mjs why / --root examples/motion --motion --source
node bin/kiem.mjs why / --root examples/motion --motion --source --json
```

The first command distinguishes disabled Motion, an enabled page with zero effects, and generated CSS with its URL, bytes, preset counts and attribute locations. The second prints the generated rules. The third gives tools `routes[].motion` with `bytes`, `presets.included`, `presets.available`, `uses`, the asset `source` when present and the optional `css` text. Each use has a preset key, file, line, column and count. Markdown coordinates refer to generated HTML and carry `origin: "generated"`. This implements the [design principle of teaching the web at the point of use](../design-principles.md).

## What the compiler knows

1. During discovery, keep the locations of literal attributes in the compiled template. Validate reachable declarations before invoking loaders. Inspect actual elements, including named slot content. Examples inside escaped code, scripts and comments cannot request a preset.
2. For a static path, count each rendered occurrence after conditions, loops and slot selection. Start a fresh trace for the next path. A skipped branch contributes no CSS. A hidden element retained by `data-show` can still become visible, so it counts.
3. For request rendering, include the union of declarations reachable from the page. A count here is a **possible declaration count**. Rendering ten rows can still report one declaration. Node and Workers receive the same prebuilt stylesheet URL. Each response skips the link when zero effects render. If even one renders, it links the whole route sheet. For example, a route with a permanent fade and a conditional zoom can still ship the zoom rule when that branch is absent. This bounds requests to one Motion stylesheet per page, avoids generating CSS on the server and makes the reported size an upper bound. A loader that returns its own Response controls its own output.
4. Sort and deduplicate the selected presets. Emit a single external `/_kiem/motion-<hash>.css` per distinct combination. Insert the link at the parsed document head, alongside any generator tag. Empty sets generate no file or link. Pages with the same combination share the URL. Development serves the generated stylesheet through Vite middleware.
5. The stylesheet uses `@layer kiem-motion` so unlayered author rules can override it. Attributes stay visible in the output as CSS selectors. Overlay, animation and transform overrides can change behavior. Inspect the cascade if a preset is missing.

The compiler only selects presets from compiled templates, including standalone Markdown pages. HTML strings inside trusted loader-generated `data-markdown` fragments do not select recipes. Put the effect on the surrounding template element. As with ordinary CSS, matching markup in such fragments can inherit an existing sheet's rules. A project that already uses these attribute names may prefer prefixed names.

## What it costs

Measured from the unminified production CSS on this branch with Node 26.9.0. The HTML link, retained attributes, authored page styles and HTTP headers are separate costs. Gzip sizes use Node's default compression and are estimates of transfer size.

| Rendered choices | CSS bytes | Gzip bytes | Added browser JS |
| --- | ---: | ---: | ---: |
| No matching elements | 0 | 0 | 0 B |
| One or more scroll fades | 508 | 279 | 0 B |
| A native disclosure | 525 | 260 | 0 B |
| A positioned popover with entry and exit | 1,240 | 494 | 0 B |
| All six presets in the demo | 3,363 | 860 | 0 B |

One and one hundred scroll fades produce the same hashed URL. The [playground tests](../../apps/playground/test/playground.test.mjs) compare CSS from the browser worker with the actual production asset. The playground editor and compiler use JavaScript. The counts above refer to the rendered page.

The demo has seven declarations. The two scroll fades share one rule. Different sets produce different cache entries, so two URLs can repeat shared CSS. Kiem emits only the combinations a build needs. The small rule that turns parallax sideways inside a carousel is included only when both presets are selected. Measure a real multi-page site before expanding the catalog. In particular, compare one shared file and per-route files with a warm cache.

## What the scroll studies taught us

We tested 15 patterns from [Bramus’ gallery](https://scroll-driven-animations.style/) across ten isolated routes and one combined page. The [example](../../examples/scroll-studies/README.md) includes the markup, generated CSS, authored rules and references. Run `npm run demo:scroll` for a standalone copy.

- A reading line has a predictable source, the root scroll container. Use a decorative host outside transformed ancestors. Its color follows `currentColor`. The two optional custom properties are `--kiem-progress-size` and `--kiem-progress-layer`.
- Image clipping belongs on the image. Put the caption beside it so the text stays visible while scrolling. Repeated list rows can share entry and exit keyframes and follow the nearest scroll container.
### Separate the motion from the content

The folding header and the milestone dots were the last two studies with handwritten animation rules. A general preset needs to know what stays visible. Put the navigation first and keep the heading and decorative artwork separate.

```html
<header data-scroll="fold">
  <nav><a href="/">Home</a></nav>
  <h1>Field notes</h1>
</header>

<p><span data-scroll="milestone" aria-hidden="true"></span>Sunrise</p>
```

Use the header at the top of a long page. Its height shrinks to `--kiem-fold-height` (default 4rem). The lost height becomes space below it to keep the page from jumping. Direct children can include an `h1` or `hgroup` and an image with empty alt text. Unrelated child elements disable the effect. Keep essential text visible and check the nav height on narrow screens. The dot gets its size, shape and final fill from your stylesheet. `--kiem-milestone-from` and `--kiem-milestone-scale` control its starting appearance.

### The seventh card

A developer should be able to add an item without editing a selector, a keyframe or a count. Keep the list, the order and the appearance of each card in the project.

```html
<ol data-scroll="stack">
  <li data-each="stop of stops">{{ stop }}</li>
</ol>
```

The list sets up a view timeline and equal rows. Each sticky `li` reads [its position](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/sibling-index) and [the number of siblings](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/sibling-count) directly. Evaluating those functions on a nested figure would count its siblings inside one card. The last item stays at full scale. Use `--kiem-stack-gap`, `--kiem-stack-scale` and `--kiem-stack-top` to tune spacing, the first card’s final scale and the starting offset.

Stack and horizontal travel rely on sibling functions. They fall back to ordinary content when support is missing. Focus or a fragment target inside the group also restores the normal layout. Render only participating items with `data-if`. CSS sibling functions count elements hidden by CSS. A direct `hidden` child disables these effects. Keep sticky cards short enough to read in the available viewport.

The [tests](../../test/motion.test.mjs) require six and seven cards to share a CSS asset, check each study’s selected presets and prevent custom animation rules from creeping back into the ten demos. The playground test also edits the seventh stop, shares it and removes the preset.

### Cost of the abstraction

In the [first gallery](https://github.com/ElianCodes/ElianCodes-frontend/tree/d6e33a4e69780733166e0ac03d0586949e677ba4/public/demos/kiem-scroll), six of the ten studies implemented all motion by hand. All ten now use presets. Each study shows the template and styling first. Open **How Kiem does it** to read the generated CSS.

| Combined page | Original | Prototype |
| --- | ---: | ---: |
| Lines in handwritten motion blocks | 280 | 0 |
| Authored CSS, including design and gallery | 29,152 B | 19,512 B |
| Generated Motion CSS | 2,712 B | 15,104 B |
| Total CSS | 31,864 B | 34,616 B |
| Estimated total CSS, individual files gzipped | 11,894 B | 11,032 B |
| Client JS | 0 B | 0 B |

These counts compare the Kiem builds of the [same ten studies](../../examples/scroll-studies/README.md). The general rules include fallbacks, options and selection guards. Uncompressed CSS grew by 2,752 B. The per-file gzip estimate fell by 862 B. Both numbers exclude HTML, embedded code listings and images. Measure transfer and caching independently before releasing.

## Diagnostics and failure behavior

| Input | Result |
| --- | --- |
| `data-scroll="fdae-up"` | `INVALID_MOTION` suggests `fade-up` with a checked source edit on plain literal values |
| `data-bind-data-scroll="effect"` or interpolation | Choose a literal preset or use conditional markup |
| An effect on a component call or slot outlet | Move it inside the template or wrap one instance in `<div data-scroll="fade-up"><Card /></div>` |
| `data-motion="expand"` on a div | Use a disclosure with a summary |
| A bound popover target element that can lose its `popover` attribute | Use a literal popover for placement |
| Two animation attributes on one element | Choose one behavior or use a wrapper |

Static checks reject invalid declarations even in untaken branches. No loader value or raw author CSS becomes generated CSS. With motion off, the names remain ordinary attributes.

## Accessibility and browser review

Animations require `prefers-reduced-motion: no-preference` on screen. Placement remains active with reduced motion. Base styles leave the content visible. The scroll and reveal effects avoid a fully transparent initial state and skip movement when focused or targeted. Check actual contrast during the fade before applying it to essential text. Decorative artwork is a safer first use.

[Intrinsic size interpolation](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/interpolate-size) and [animation triggers](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/animation-trigger) need particular attention. Feature queries check parsing, not full behavior. Treat the native widget's own browser support as a separate requirement. Do not rely on an unsupported popover to hide sensitive or essential information.

The [integration tests](../../test/motion.test.mjs) cover asset selection, static output, disabled behavior, CLI source parity, diagnostics, Vite middleware and local Node and Workers handlers. The following visual checks remain open for Chromium, Firefox and WebKit.

- Stop and reverse scrolling halfway through a print. Confirm a direct fragment link and keyboard focus leave it readable.
- Open and close the disclosure with the keyboard at 200% zoom. Verify wrapping, focus visibility and clipping after content changes.
- Open the popover at both viewport edges. Check placement, Escape, return focus and a narrow screen. Try a modal dialog independently.
- Test the experimental reveal with two instances and a browser missing trigger support. Each instance must remain independent.
- Repeat with JavaScript off, reduced motion on, and the generated stylesheet blocked. The semantic controls and content must stay usable.

## Questions for review

- Can developers predict which of the two scroll examples stops when they stop scrolling? If the distinction is unclear, change the names before adding presets.
- Should we reserve `data-kiem-*` names to reduce collisions, or keep the shorter opt-in spelling?
- Is `data-place` useful enough to split into its own integration? Compare it with a documented native CSS example.
- For [scrollspy](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scroll-target-group) and [scroll-state queries](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Conditional_rules/Container_scroll-state_queries), begin with documentation. Revisit compiler syntax only when a repeatable correctness problem emerges.
