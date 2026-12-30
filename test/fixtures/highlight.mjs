import assert from 'node:assert/strict'

// Both implementations must recognize these constructs, even when their
// scopes differ. Keep the display expectations independent of the lexer.
export const examples = [
  {
    source: '<Card data-each="item of blog.posts">\n  <slot />{{ item.title }}\n</Card>',
    tags: ['Card', 'slot', 'Card'], directives: ['data-each'],
    tokens: { tag: ['Card', 'slot', 'Card'], binding: ['item', 'blog.posts', '{{ item.title }}'], keyword: ['of'] },
  },
  {
    source: `<main data-state='{"open":true,"count":-2.5e+4,"text":"true 123 {{ name }}"}' data-show="count &lt;= 0">`,
    directives: ['data-state', 'data-show'],
    tokens: {
      attr: ['data-state', '"open"', '"count"', '"text"', 'data-show'],
      binding: ['{{ name }}', 'count'], keyword: ['true'], number: ['-2.5e+4', '0'], operator: ['<', '=', '=', '&lt;=', '>'],
    },
  },
  {
    source: '<p data-state="{&quot;open&quot;:false}" data-show="!open">{{ title }} &amp; 🌱</p>',
    directives: ['data-state', 'data-show'],
    tokens: { attr: ['data-state', '&quot;open&quot;', 'data-show'], keyword: ['false'], binding: ['open', '{{ title }}'] },
  },
  {
    source: '<!-- <Other /> {{ skip }} -->\n<p data-stateful="true" data-id="32" data-show-more="n >= 2">',
    tokens: {
      tag: ['p'], attr: ['data-stateful', 'data-id', 'data-show-more'], comment: ['<!-- <Other /> {{ skip }} -->'],
      keyword: [], number: [], binding: [],
    },
  },
  {
    source: '<Card data-show="count &gt;= ',
    tags: ['Card'], directives: ['data-show'],
    tokens: { tag: ['Card'], binding: ['count'], operator: ['<', '=', '&gt;='] },
  },
]

export function assertHighlight(node, { source, tokens }) {
  assert.equal(node.textContent, source)
  for (const [kind, expected] of Object.entries(tokens)) {
    const actual = [...node.querySelectorAll('.tok-' + kind)].map(span => span.textContent)
    assert.deepEqual(actual, expected, kind + ' in ' + source)
  }
}
