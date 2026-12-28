import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, render, validate } from '../lib/template.js'

const page = (source) => compile(source, 'index.kiem')

test('a document can be persisted and rendered without a client runtime', () => {
  const tpl = page(
    '<!doctype html><html lang="en"><head><title>{{ title }}</title></head><body><p data-info="plain">{{ title }}</p></body></html>',
  )
  assert.equal(tpl.interactive, false)
  const html = render(JSON.parse(JSON.stringify(tpl)), { title: '<R&D>' })
  assert.equal(
    html,
    '<!doctype html><html lang="en"><head><title>&lt;R&amp;D&gt;</title></head><body><p data-info="plain">&lt;R&amp;D&gt;</p></body></html>',
  )
  validate(html, 'home')
})

test('preserves script/style contents, comments, SVG spelling and ordinary custom elements', () => {
  const source = `<!-- <Skip /> --><script>const text = '<Card />'</script><style>body{color:red}</style><x-note data-id="a"></x-note><svg viewBox="0 0 8 8"><circle r="2"/></svg>`
  const tpl = page(source)
  assert.deepEqual(tpl.components, [])
  assert.ok(tpl.body.every((value) => typeof value === 'string'))
  assert.equal(render(tpl, {}), source)
})

test('nested loops, branch narrowing and static preview attributes', () => {
  const tpl = page(
    '<ul data-each="group of groups"><li data-each="talk of group.talks" data-if="talk.active">{{ group.name }} <a href="/demo" data-bind-href="talk.link" data-text="talk.title">demo</a></li></ul>',
  )
  const groups = [
    { name: 'Ghent', talks: [{ active: false }, { active: true, link: '/a?q=1&x=2', title: '<Test>' }] },
    { name: 'Brussels', talks: [] },
  ]
  assert.equal(
    render(tpl, { groups }),
    '<ul><li>Ghent <a href="/a?q=1&amp;x=2">&lt;Test&gt;</a></li></ul><ul></ul>',
  )
  assert.equal(render(tpl, { groups: [] }), '')
  assert.throws(() => render(tpl, { groups: 4 }), /index.kiem:1.*array/)
  const optional = page('<a data-if="talk.slides" data-bind-href="talk.slides">Slides</a>')
  assert.equal(render(optional, { talk: {} }), '')
  assert.equal(render(optional, { talk: { slides: '/slides' } }), '<a href="/slides">Slides</a>')
})

test('components isolate props and slot children keep the caller scope', () => {
  const Card = compile(
    '<section class="{{ props.tone }}"><h2 data-text="props.user.name"></h2><slot>Empty</slot></section>',
    'Card.kiem',
  )
  const Badge = compile('<i>{{ props.bio }}</i>', 'Badge.kiem')
  const tpl = page(
    '<Card tone="dark" data-bind-user="guest"><Badge data-bind-bio="guest.bio" /></Card><Card tone="light" data-bind-user="guest"/>',
  )
  assert.deepEqual(tpl.components, ['Card', 'Badge'])
  assert.equal(
    render(tpl, { guest: { name: 'Elian', bio: 'A & B' } }, { Card, Badge }),
    '<section class="dark"><h2>Elian</h2><i>A &amp; B</i></section><section class="light"><h2>Elian</h2>Empty</section>',
  )
  assert.throws(() => render(page('<Unknown />'), {}), /unknown component <Unknown>/)
  assert.throws(() => render(page('<Loop />'), {}, { Loop: page('<Loop />') }), /component cycle/)
})

test('boolean bindings and attribute interpolation prevent quote breakouts', () => {
  const tpl = page('<input data-bind-checked="enabled" disabled="{{ disabled }}" title="Hello {{ name }}">')
  assert.equal(
    render(tpl, { enabled: false, disabled: true, name: '" onfocus="x' }),
    '<input disabled title="Hello &quot; onfocus=&quot;x">',
  )
  assert.equal(render(tpl, { enabled: true, disabled: false, name: 'A' }), '<input checked title="Hello A">')
})

test('unsafe binding contexts, protocols and executable paths are rejected', () => {
  for (const url of ['jAvaScript:alert(1)', '  java\nscript:bad()', 'data:text/html,test', 'vbscript:foo']) {
    assert.throws(() => render(page('<a data-bind-href="url">Test</a>'), { url }), /unsafe URL/)
  }
  assert.throws(() => render(page('<a href="java{{ rest }}">X</a>'), { rest: 'script:bad()' }), /unsafe URL/)
  assert.throws(
    () => render(page('<p data-bind-onclick="code"></p>'), { code: 'bad()' }),
    /unsafe dynamic attribute/,
  )
  assert.throws(() => page('<script data-text="unsafe"></script>'), /data-text is not supported/)
  for (const path of ['x.constructor', 'x.prototype', '__proto__', 'x()', '1+1', 'x[0]']) {
    assert.throws(() => page(`<p>{{ ${path} }}</p>`), /expected a property path/)
  }
  assert.throws(
    () => render(page('{{ x.inherited }}'), { x: Object.create({ inherited: 'not data' }) }),
    /unknown property/,
  )
})

test('reactivity remains scoped, explicit and independent of server bindings', () => {
  const source = `<section data-state='{"n":0,"name":"","open":false}'><button data-on-click="n++">Add</button><span data-value="n">0</span><input data-model="name"><p data-show="open">Hello</p></section>`
  const tpl = page(source)
  assert.equal(tpl.interactive, true)
  const html = render(tpl, {})
  assert.match(html, /data-on-click="n\+\+"/)
  validate(html, 'controls')
  assert.throws(() => validate('<span data-value="n"></span>', 'controls'), /requires data-state/)
  assert.throws(() => validate(html.replace('n++', 'unknown++'), 'controls'), /Unknown data-state key/)
  assert.throws(() => validate(html.replace('data-model="name"', 'data-model="n"'), 'controls'), /data-model/)
  assert.throws(() => validate(html.replace('>0<', '><b>0<\/b><'), 'controls'), /text-only/)
})

test('reports source errors and invalid HTML across component boundaries', () => {
  assert.throws(() => page('<div>\n<span></div>'), /index.kiem:2.*expected <\/span>/)
  assert.throws(() => page('<p class="a" class="b"></p>'), /duplicate-attribute/)
  assert.throws(() => validate('<div id="one"></div>\n<div id="one"></div>', 'test'), /test:2: duplicate id/)
  assert.throws(() => validate('<a href="/"><a href="/home">Home</a></a>', 'test'), /nested <a>/)
  assert.throws(() => validate('<button><button>OK</button></button>', 'test'), /nested <button>/)
  const Link = page('<a href="/">\n<slot />\n</a>')
  const Save = page('<button>Save</button>')
  const html = render(page('<Link><Save /></Link>'), {}, { Link, Save })
  assert.throws(() => validate(html, 'test'), /test:2.*<button>.*<a>/)
})

test('data-syntax preserves authored markup and escapes all tokens in bound examples', () => {
  const example = page('<code data-syntax="{{ file }}" data-text="snippet"></code>')
  const snippet = '</code><script>doSomething()</script> {{ name }} &amp;'
  const html = render(example, { file: 'demo.kiem', snippet })
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /tok-binding/)
  assert.match(html, /&amp;amp;/)
  assert.equal(example.interactive, false)
  const nested = '<code data-syntax="ts"><b>const</b> x = 1</code>'
  assert.equal(render(page(nested), {}), nested)
  const plain = '<code data-text="snippet"></code>'
  assert.equal(render(page(plain), { snippet: '<h1>' }), '<code>&lt;h1&gt;</code>')
})
