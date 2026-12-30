# Test a component or a request

Available on main after alpha.11. In a generated project, import from
`kiem/testing`. Use `@kiemlabs/kiem/testing` when installed under its scoped name.
Save the following as `test/notes.test.mjs` and run `node --test test/notes.test.mjs`.

```js
import assert from 'node:assert/strict'
import test from 'node:test'
import { renderComponent, renderRoute } from 'kiem/testing'

const components = {
  Card: '<article><h2>{{ props.title }}</h2><slot/><slot name="footer"/></article>',
}

test('the card escapes props and uses the caller’s slot data', () => {
  const html = renderComponent('Card', {
    components,
    props: { title: 'A & B' },
    slots: { default: '<p>{{ note }}</p>', footer: '<small>Next</small>' },
    data: { note: 'One < two' },
  })
  assert.equal(html, '<article><h2>A &amp; B</h2><p>One &lt; two</p><small>Next</small></article>')
})

test('the note uses the decoded slug and request environment', async () => {
  const response = await renderRoute(new Request('https://example.test/notes/green%20tea/'), {
    page: 'notes/[slug]',
    template: '<Card data-bind-title="title" />',
    components,
    env: { label: 'Topic' },
    loader: {
      render: 'request',
      load({ params, env, headers }) {
        headers.set('x-topic', params.slug)
        return { title: env.label + ' ' + params.slug }
      },
    },
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-topic'), 'green tea')
  assert.match(await response.text(), /<h2>Topic green tea<\/h2>/)
})
```

Pass trusted template strings, including slots, as source. Read a real file
with `readFileSync(path, 'utf8')` from `node:fs` to exercise it directly. Supply
every referenced component and layout by its PascalCase file stem in
`components` and `layouts`. Pass user input through props or data. The default
slot and named slots see the caller's data. An omitted slot uses its fallback.

`renderRoute` exercises one page in request mode by default. An explicit
`render: 'static'` supports the POST action only. Test its HTML with a build.
Give the path relative to
`src/pages` without the extension. Pass the imported page module or a fixture
as `loader`. Kiem matches the URL and sends writes to the page's actions,
including the origin and body checks. You can pass an `executionContext` with
a `waitUntil` method to collect promises and await them in the test. The
helper never starts a server or discovers files. Loaders run real code, so
supply test bindings and mock external services.

Inspect a returned Response for redirects, method errors and action results.
The compiler, component graph and rendered HTML use the framework's own
validation. Diagnostics reach your test before an adapter turns them into a
generic error page. See [the full tests](../test/testing.test.mjs) for failures
and actions. Run a site build for static path generation, project configuration
and bundling. Use a browser for interactions. The test client URL
`/_kiem/test-client.js` is a placeholder.
