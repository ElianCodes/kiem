# Kiem design principles

**After six months with Kiem, a developer should be better at building websites, including the ones they build without Kiem.**

Use these principles when reviewing a language change, a default, a diagnostic or an example. They describe the direction of the project. The [reference](https://kiem.build/docs/) describes what ships. Check the [compatibility contract](compatibility.md) before changing a default, a template rule or a CLI result.

## Teach the web at the point of use

When someone leaves `name` off a form field, explain that the browser uses `name` as the key in the submitted data. Show how to check the result with `FormData`. That lesson works in any framework.

Give the shortest useful answer first. Offer a reason, a small example and a way to verify it on demand. A developer who already understands the trade-off should be able to keep working quietly. See the [diagnostic proposals](diagnostic-guidance.md) and [Why this?](why-this.md) for a way to ask the same question from the browser, editor or an agent.

## Start with the HTML a visitor needs

A page can be one HTML file. A disclosure can be this small.

```html
<details>
  <summary>How do I get there?</summary>
  <p>Take the train to Gent-Sint-Pieters.</p>
</details>
```

Reach for a component when reuse helps. Keep the resulting document easy to inspect, navigate by keyboard and read with assistive technology. Make the accessible example the one people copy.

## Make each addition independent

A static page can load data at build time. Add a request handler when something has to happen for each request. A [signup form](../examples/forms) can serve prebuilt HTML on GET and validate a POST on the server with zero browser JavaScript. It still needs a host that runs the action.

Test both questions. Does this route need a server? Does this page send browser code?

## Small core, first-class integrations

A developer building a timetable with HTML and plain CSS should be able to install Kiem without downloading a utility CSS compiler. When they add Tailwind, the CLI should explain what it installs, where the stylesheet came from and how to remove it safely. Check the installed dependency tree and the bytes sent to the browser separately.

Keep shared web behavior in core. A form should keep its method, validation and redirect when it moves between hosts. Let adapters translate those requirements into platform output. Give optional features the same diagnostics, inspection and upgrade guidance as built-ins.

Before creating a package, identify the dependency or platform behavior it isolates. Test a plain project, an upgraded project and a project that removes the feature. See the [package RFC](rfcs/modular-packages.md) for the proposed boundaries.

## Design for runtime portability

Keep the compiler and shared runtime independent of platform APIs wherever practical. Pass source text and a source URL to the compiler. Let the CLI read files and watch directories. Use web standards such as `Request` and `Response` for shared handlers and let each adapter connect them to its host.

Test each boundary with the same fixture. A successful build tells us which runtime can run the build tools. Serving a request tells us which host can run the output. Document those results separately, including any platform requirements.

## Keep behavior visible in the markup

```html
<div data-state='{"drops":0}'>
  <button type="button" data-on-click="drops--">Drain</button>
  <output data-value="drops" aria-label="Water balance">0</output>
  <p data-show="drops < 0">Add water.</p>
</div>
```

You can see the initial value, the action and the condition together. A reader can predict the first click. The compiler can check the comparison. Use a regular module for behavior that needs browser APIs.

## Make the first edit easy to explain

A developer should be able to use a scroll-driven animation before they know how to write one. They should also be able to find out how it works.

The [Motion experiment](rfcs/native-motion.md) has a practical test. Start with a list, add `data-scroll="stack"`, then add a seventh item. The developer should never have to count the cards twice. Removing the attribute should leave a readable list and remove the effect’s CSS when nothing else uses it. Show the generated CSS on request so the developer can take the idea to any project.

## Show the cost of a choice

Keep static reading pages free of framework JavaScript. Use `kiem why / --js` to trace direct script bytes to a route. Check the browser to see which image it selected and what actually crossed the network. Explain the limits of each measurement.

## Give people and tools the same evidence

A CLI user, editor and coding agent should agree on the source, rule and reason. A proposed edit needs a matching source range and a fresh check. When intent matters, leave the decision with the author. A tool can spot a missing `alt`. Only the author knows what the image contributes here.

For example, `{{ posts.title }}` inside `data-each="post of posts"` reads the whole list. With a populated list, `kiem check --json` can point at the expression with `UNKNOWN_PROPERTY`. Verify the range, change it to `{{ post.title }}` and [run the check again](../site/src/content/docs/diagnostics.md).

**Review question** — What will someone learn from this feature that they can use on their next website?
