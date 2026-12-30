import test from 'node:test'
import assert from 'node:assert/strict'
import { tokenize } from '../lib/highlight.js'
import { highlight } from '../lib/template.js'
import { JSDOM } from 'jsdom'
import { assertHighlight, examples } from './fixtures/highlight.mjs'

test('documentation highlights the shared examples and every partial edit round-trips', () => {
  for (const fixture of examples) {
    assertHighlight(JSDOM.fragment(highlight(fixture.source, 'kiem')), fixture)
    for (let i = 0; i <= fixture.source.length; i++) example('kiem', fixture.source.slice(0, i))
  }
})

test('literal and encoded state strings keep escaped quotes, bindings and apparent literals intact', () => {
  for (const quote of ['"', '&quot;', '&QUOT;', '&#034;', '&#x22;', '&#X022;']) {
    const outer = quote === '"' ? "'" : '"'
    const key = name => quote + name + quote
    const value = key('1 false \\' + quote + ' {{ name }}')
    const json = '{' + key('text') + ':' + value + ',' + key('valid') + ':true}'
    const parts = example('kiem', '<p data-state=' + outer + json + outer + ' data-id="n of items">')
    assert.deepEqual(parts('attr'), ['data-state', key('text'), key('valid'), 'data-id'])
    assert.deepEqual(parts('number'), [])
    assert.deepEqual(parts('keyword'), ['true'])
    assert.deepEqual(parts('binding'), ['{{ name }}'])
  }
})

function example(language, source) {
  const tokens = tokenize(source, language)
  assert.equal(tokens.map(t => t.text).join(''), source)
  assert.ok(tokens.every(t => t.text.length > 0))
  return kind => tokens.filter(t => t.kind === kind).map(t => t.text)
}

test('Kiem bindings in text and quoted attributes keep their original spelling', () => {
  const parts = example('kiem', `<!-- {{ skip }} -->\r\n<Talk data-bind-item="talk">
  <a href="/talks/{{ talk.slug }}/">{{ talk.title }} &amp; 🎤</a><slot />
</Talk>`)
  assert.deepEqual(parts('comment'), ['<!-- {{ skip }} -->'])
  assert.deepEqual(parts('tag'), ['Talk', 'a', 'a', 'slot', 'Talk'])
  assert.deepEqual(parts('attr'), ['data-bind-item', 'href'])
  assert.deepEqual(parts('string'), ['"talk"', '"/talks/', '/"'])
  assert.deepEqual(parts('binding'), ['{{ talk.slug }}', '{{ talk.title }}'])
  assert.deepEqual(example('html', '<!DOCTYPE html><input required>')('attr'), ['required'])
})

test('script examples distinguish calls, API types and opaque strings or comments', () => {
  const parts = example('ts', `export function load({ request }: RequestContext) {
  // return secret()
  return Response.json({ url: new URL(request.url), note: "// hi", count: 12 })
}`)
  assert.deepEqual(parts('keyword'), ['export', 'function', 'return', 'new'])
  assert.deepEqual(parts('type'), ['RequestContext', 'Response', 'URL'])
  assert.deepEqual(parts('function'), ['load', 'json'])
  assert.deepEqual(parts('string'), ['"// hi"'])
  assert.deepEqual(parts('number'), ['12'])
  assert.deepEqual(example('js', 'const n = count() + 1')('function'), ['count'])
  const config = example('json', '{"plugins": ["markdown"], "static": true}')
  assert.deepEqual(config('attr'), ['"plugins"', '"static"'])
  assert.deepEqual(config('string'), ['"markdown"'])
  assert.deepEqual(config('keyword'), ['true'])
})

test('shell and CSS examples identify CLI options and theme values', () => {
  const parts = example('shell', "npm run --silent kiem -- check / --max-js 5kb --json\ncurl -H 'Accept: application/json' # local")
  assert.deepEqual(parts('command'), ['npm', 'kiem', 'curl'])
  assert.deepEqual(parts('flag'), ['--silent', '--', '--max-js', '--json', '-H'])
  assert.deepEqual(parts('keyword'), ['run', 'check'])
  assert.deepEqual(parts('number'), ['5kb'])
  assert.deepEqual(parts('comment'), ['# local'])
  const css = example('css', '@theme { --color-leaf: #2a6847; } .logo { color: var(--color-leaf); }')
  assert.deepEqual(css('keyword'), ['@theme'])
  assert.deepEqual(css('number'), ['#2a6847'])
  assert.deepEqual(css('attr'), ['--color-leaf', 'color', '--color-leaf'])
  assert.deepEqual(css('function'), ['var'])
})

test('partial examples round-trip, and unknown languages stay plain', () => {
  const source = `<script>"<&"</script>\n\t{{ {{ name }} <a class=">`
  for (const language of ['kiem', 'html', 'ts', 'js', 'json', 'shell', 'css']) {
    for (let i = 0; i <= source.length; i++) example(language, source.slice(0, i))
  }
  assert.deepEqual(tokenize(source, 'text'), [{ kind: '', text: source }])
  assert.deepEqual(tokenize('', 'text'), [])
})

test('data-show preserves the keys, operators, numbers and booleans in Kiem examples', () => {
  const conditions = [
    'open', '!   $enabled', 'a>0', 'b >= -2.5e+4', 'c < 1E-2', 'd<=4',
    'e &lt;= 0.1', 'f &#62; 10', 'g &#x3c; 3', 'h === true', 'i!==false',
  ]
  const parts = example('kiem', conditions.map(expression => `<p data-show = " ${expression} " />`).join('\r\n'))
  assert.deepEqual(parts('binding'), ['open', '$enabled', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])
  const operators = ['!', '>', '>=', '<', '<=', '&lt;=', '&#62;', '&#x3c;', '===', '!==']
  assert.deepEqual(parts('operator'), ['<', '=', '/>', ...operators.flatMap(op => ['<', '=', op, '/>'])])
  assert.deepEqual(parts('number'), ['0', '-2.5e+4', '1E-2', '4', '0.1', '10', '3'])
  assert.deepEqual(parts('keyword'), ['true', 'false'])
})

test('JSON strings in data-show stay opaque and never consume the next HTML attribute', () => {
  const raw = String.raw`"x > <tag> \"true\" !== {{ skip }}"`
  const escaped = '&quot;one &lt; 2 &amp; three&quot;'
  const source = `<Card data-show='label === ${raw}' title="Hi {{ name }}" />
    <p data-show="status !== ${escaped}" data-show-more="count <= 4"></p>`
  const parts = example('kiem', source)
  assert.deepEqual(parts('tag'), ['Card', 'p', 'p'])
  assert.deepEqual(parts('binding'), ['label', '{{ name }}', 'status'])
  assert.deepEqual(parts('string'), ["'", raw, "'", '"Hi ', '"', '"', escaped, '"', '"count <= 4"'])
  assert.deepEqual(parts('number'), [])
  assert.deepEqual(parts('keyword'), [])
  for (let i = 0; i < source.length; i++) example('kiem', source.slice(0, i))
})

test('documentation escapes code tokens without decoding attribute entities twice', () => {
  const html = highlight(`<p data-show="n &lt;= 0"><b data-show='message === "<i> & </i>"'>`, 'kiem')
  assert.match(html, /class="tok-operator">&amp;lt;=<\/span>/)
  assert.ok(html.includes('class="tok-string">&quot;&lt;i&gt; &amp; &lt;/i&gt;&quot;</span>'))
  assert.doesNotMatch(html, /<i>|<p |<b /)
})

test('data-show does not mark a second variable or arithmetic as valid bindings', () => {
  for (const rhs of ['limit', 'limit + 1', 'count()', '1 < 3']) {
    const parts = example('kiem', `<p data-show="count > ${rhs}">`)
    assert.deepEqual(parts('binding'), ['count'])
    assert.deepEqual(parts('number'), [])
  }
})
