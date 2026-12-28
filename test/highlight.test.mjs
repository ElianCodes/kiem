import test from 'node:test'
import assert from 'node:assert/strict'
import { tokenize } from '../lib/highlight.js'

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
