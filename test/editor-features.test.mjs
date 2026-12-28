import test from 'node:test'
import assert from 'node:assert/strict'
import { bindingReference, completions, definition, hover } from '../lib/editor-features.js'

const components = new Map([
  ['Card', 'src/components/Card.kiem'],
  ['Shell', 'src/layouts/Shell.kiem'],
])

function at(markup) {
  const offset = markup.indexOf('|')
  assert.notEqual(offset, -1)
  return [markup.replace('|', ''), offset, components]
}

function labels(markup) {
  const items = completions(...at(markup))
  assert.equal(new Set(items.map(item => item.label)).size, items.length)
  for (const item of items) {
    assert.ok(item.detail)
    assert.equal(typeof item.kind, 'number')
    assert.equal(item.insertText ?? item.label, item.label)
  }
  return items.map(item => item.label)
}

test('opening tags offer project components, layouts and HTML, closing tags match the current scope', () => {
  assert.deepEqual(labels('🌱\r\n<Ca|'), ['Card'])
  assert.ok(labels('<|').includes('Shell'))
  assert.ok(labels('<art|').includes('article'))
  assert.deepEqual(labels('<Shell><Card><img src="a"><Card /></|'), ['Card'])
  assert.deepEqual(labels('<Shell><Card></Card></Sh|'), ['Shell'])
  assert.deepEqual(labels('Plain text |'), [])
})

test('attribute completions respect targets and already supplied attributes on either side', () => {
  const anchor = labels('<a title="a > b" DATA-IF="post" data-| data-text="post.title">')
  assert.ok(anchor.includes('data-bind-href') && anchor.includes('data-each'))
  assert.ok(!anchor.includes('data-if') && !anchor.includes('data-text'))
  assert.ok(!anchor.includes('data-markdown'))
  assert.ok(labels('<article data-m|>').includes('data-markdown'))
  assert.ok(!labels('<article data-markdown="body" |>').includes('data-text'))
  assert.match(hover(...at('<article data-mark|down="body">')), /static loader/)
  assert.ok(labels('<input |>').includes('data-model'))
  assert.ok(!labels('<input |>').includes('data-text'))
  assert.ok(labels('<Card data-bind-|').includes('data-bind-item'))
  assert.ok(!labels('<Card |>').includes('data-text'))
  assert.ok(labels('<code data-s|').includes('data-syntax'))
  assert.deepEqual(labels('<a hr|'), ['href'])
  assert.deepEqual(labels('<p title="data-|">'), [])
})

test('hover and definition use precise tag and attribute boundaries in UTF-16', () => {
  assert.equal(definition(...at('🌱 <C|ard title="Card" />')), components.get('Card'))
  assert.equal(definition(...at('<Shell><Card /></She|ll>')), components.get('Shell'))
  assert.match(hover(...at('<S|hell>')), /layout.*\n\n.*src\/layouts\/Shell\.kiem/)
  assert.match(hover(...at('<Card data-e|ach="post of posts">')), /post of posts/)
  assert.match(hover(...at('<Card data-bind-i|tem="post">')), /component prop/)
  assert.match(hover(...at('<slo|t />')), /caller/)
  for (const markup of ['<Card title="Ca|rd">', 'Ca|rd', '<Mis|sing>', '<Card |title="Card">']) {
    assert.equal(definition(...at(markup)), undefined)
  }
})

test('comments, raw text and quoted examples never resolve as component tags', () => {
  for (const markup of ['<!-- <Ca|rd> -->', '<!-- <Ca|', '<style><Ca|rd></style>',
    '<script>const text = "<Ca|rd>"</script>', '<p title="<Ca|rd>">']) {
    assert.deepEqual(labels(markup), [])
    assert.equal(definition(...at(markup)), undefined)
    assert.equal(hover(...at(markup)), undefined)
  }
  assert.deepEqual(labels('<script>"<Card>"</script><Ca|'), ['Card'])
})

test('loop items are visible on their own element, in nested bindings and interpolations only', () => {
  const post = '<article data-each="post of posts">'
  assert.deepEqual(labels('<li data-if="po|" data-each="post of posts">'), ['post'])
  assert.deepEqual(labels(post + '<Card data-bind-item="po|'), ['post'])
  assert.deepEqual(labels(post + '<a href="/blog/{{ po| }}">'), ['post'])
  assert.deepEqual(labels(post + '<li data-each="tag of po|">'), ['post'])
  assert.deepEqual(labels(post + '<li data-each="tag of post.tags">{{ ta|'), ['tag'])
  assert.match(hover(...at(post + '{{ pos|t.title }}')), /data-each.*posts/)
  assert.ok(!labels(post + '</article>{{ |').includes('post'))
  assert.ok(!labels('<Card data-each="post of posts" />{{ |').includes('post'))
  assert.deepEqual(labels(post + '{{ post.|'), [])
})

test('only the nearest literal state supplies keys and model types must match', () => {
  const parent = `<div data-state='{"name":"Ada","count":1,"open":true}'>`
  const child = `<section data-state='{"local":true}'>`
  assert.deepEqual(labels(parent + '<button data-on-click="co|">'), ['count'])
  assert.deepEqual(labels(parent + '<input data-model="|" type="number">'), ['count'])
  assert.deepEqual(labels(parent + '<input type="checkbox" data-model="|">'), ['open'])
  assert.deepEqual(labels(parent + '<textarea data-model="|">'), ['name'])
  assert.deepEqual(labels(parent + child + '<div data-show="|'), ['local'])
  assert.deepEqual(labels(parent + child + '</section><span data-value="|">'), ['name', 'count', 'open'])
  assert.match(hover(...at(parent + '<button data-on-click="coun|t++">')), /data-state.*number/)
  assert.deepEqual(labels(parent + '<div data-state="{" data-value="|">'), [])
  assert.deepEqual(labels(parent + '<span data-value="mi|ssing">'), [])
  assert.deepEqual(labels(parent + '{{ co|'), [])
})

test('references respect the innermost loop and the outer scope on its right hand side', () => {
  const ref = source => bindingReference(...at(source))
  const outer = '🌱\r\n<li data-each="post of posts">'
  const inner = '<p data-each="post of post.children">'
  assert.deepEqual(ref(outer + inner + '{{ post.ti|tle }}').path, ['posts', '[]', 'children', '[]', 'title'])
  assert.equal(ref(outer + inner + '{{ po|st.title }}').declaration.start, outer.length + inner.indexOf('post'))
  assert.equal(ref(outer + '<p data-each="post of po|st.children">').declaration.start, outer.indexOf('post'))
  assert.equal(ref(outer + inner + '</p><a data-bind-href="po|st.url">').declaration.start, outer.indexOf('post'))
  assert.equal(ref(outer + '<a href="po|st.title">'), undefined)
  assert.equal(ref(outer + '<!-- {{ po|st.title }} -->'), undefined)
  assert.equal(ref(outer + '<script>{{ po|st.title }}</script>'), undefined)
})
