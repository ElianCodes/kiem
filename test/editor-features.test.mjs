import test from 'node:test'
import assert from 'node:assert/strict'
import { bindingReference, completions, definition, hover, stateReference } from '../lib/editor-features.js'
import { motionDescriptions } from '../lib/motion-descriptions.js'

const components = new Map([
  ['Card', 'src/components/Card.kiem'],
  ['Shell', 'src/layouts/Shell.kiem'],
])

function at(markup) {
  const offset = markup.indexOf('|')
  assert.notEqual(offset, -1)
  return [markup.replace('|', ''), offset, components]
}

function labels(markup, motion = false) {
  const items = completions(...at(markup), motion)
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

test('experimental Motion completes literal presets on compatible elements and explains the native effect', () => {
  const choices = source => labels(source, true)
  assert.deepEqual(labels('<figure data-sc|>'), [])
  assert.deepEqual(labels('<figure data-scroll="|">'), [])
  assert.equal(hover(...at('<figure data-sc|roll="fade-up">')), undefined)
  assert.equal(hover(...at('<figure data-scroll="fade-|up">')), undefined)
  assert.deepEqual(choices('<figure data-sc|>'), ['data-scroll'])
  assert.deepEqual(choices('<figure data-scroll="|">').sort(), ['fade-up', 'turn', 'zoom-in'])
  assert.deepEqual(choices('<article data-scroll="zo|'), ['zoom-in'])
  assert.deepEqual(choices('<img data-scroll="cu|">'), ['curtain'])
  assert.deepEqual(choices('<div data-scroll="pr|">'), ['progress'])
  assert.deepEqual(choices('<li data-scroll="fly|">'), ['fly-through'])
  assert.deepEqual(choices('<header data-scroll="fo|">'), ['fold'])
  assert.deepEqual(choices('<nav data-scroll="fo|">'), [])
  assert.deepEqual(choices('<span data-scroll="mi|">'), ['milestone'])
  assert.deepEqual(choices('<ol data-scroll="st|">'), ['stack'])
  assert.deepEqual(choices('<li data-scroll="st|">'), [])
  assert.deepEqual(choices('<section data-scroll="ho|">'), ['horizontal'])
  assert.deepEqual(choices('<div data-scroll="rev|">'), ['reverse-columns'])
  assert.deepEqual(choices('<section data-scroll="ca|">'), ['carousel'])
  assert.deepEqual(choices('<ul data-scroll="co|">'), ['cover-flow'])
  assert.deepEqual(choices('<img data-scroll="pa|">'), ['parallax'])
  assert.deepEqual(choices('<nav data-scroll="sh|">'), ['shadows'])
  assert.deepEqual(choices('<article data-reveal="|">'), ['fade-up'])
  assert.deepEqual(choices('<details data-motion="|">'), ['expand'])
  assert.deepEqual(choices('<dialog data-motion="|">'), ['fade-up'])
  assert.deepEqual(choices('<div data-place="|" popover>'), ['bottom-start'])
  assert.deepEqual(choices('<div popover="auto" data-motion="f|" data-place="bottom-start">'), ['fade-up'])
  assert.deepEqual(choices('<div data-motion="fade-up" data-pl| popover>'), ['data-place'])
  const tips = hover(...at('<figure data-sc|roll="fade-up">'), true)
  assert.ok(tips.includes(motionDescriptions['scroll:fade-up']))
  assert.ok(tips.includes(motionDescriptions['scroll:zoom-in']))
  const preset = hover(...at('<figure data-scroll="fade-|up">'), true)
  assert.ok(preset.includes(motionDescriptions['scroll:fade-up']))
  assert.ok(!preset.includes('zoom-in'))
})

test('Motion excludes conflicts, component calls, dynamic popovers and invalid targets', () => {
  for (const markup of [
    '<Card data-sc| />', '<slot data-re| />', '<template data-sc|>', '<script data-sc|>',
    '<div data-mo|>', '<article data-motion="|">', '<dialog data-place="|">',
    '<div data-bind-popover="flag" data-pl|>', '<div popover="{{ mode }}" data-mo|>',
    '<div popover data-pl| data-place="bottom-start">', '<div data-scroll="{{ pr| }}">',
    '<div data-bind-data-scroll="pr|">',
    '<p data-sc| data-reveal="fade-up">', '<details data-motion="expand" data-re|>',
    '<div data-scroll="zoom-in" data-reveal="|">', '<p data-re| data-bind-data-scroll="effect">',
    '<!-- <details data-mo|> -->', '<script>"<figure data-sc|>"</script>',
  ]) assert.deepEqual(labels(markup, true), [], markup)
  assert.equal(hover(...at('<Card data-sc|roll="fade-up" />'), true), undefined)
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

test('data-show completes typed operators, negated keys and JSON literals even in unfinished quotes', () => {
  const parent = '<div data-state=\'{"name":"Ada","count":1,"open":true}\'>'
  const choices = expression => labels(parent + '<p data-show="' + expression)
  const equality = ['===', '!==']
  assert.deepEqual(choices('!|'), ['name', 'count', 'open'])
  assert.deepEqual(choices('  ! co|">'), ['count'])
  assert.deepEqual(choices('count |'), [...equality, '<', '<=', '>', '>='])
  assert.deepEqual(choices('count >|'), ['>', '>='])
  assert.deepEqual(choices('count<|=3">'), ['<', '<='])
  assert.deepEqual(choices('count >= |'), ['0'])
  assert.deepEqual(choices('open |'), equality)
  assert.deepEqual(choices('open !|'), ['!=='])
  assert.deepEqual(choices('open === |'), ['true', 'false'])
  assert.deepEqual(choices('open !== f|'), ['false'])
  assert.deepEqual(choices('name |'), equality)
  assert.deepEqual(labels(parent + '<p data-show=\'name === |\'>'), ['""'])
  const [string] = completions(...at(parent + '<p data-show="name === |">'))
  assert.equal(string.label, '""')
  assert.equal(string.insertText, '&quot;&quot;')
  for (const expression of ['open <|', 'name >|', 'count +|', '!count |', 'unknown |', 'count > name|', 'count > 0 && |'])
    assert.deepEqual(choices(expression), [], expression)
  assert.deepEqual(labels(parent + '<p data-show="!|" data-state=\'{"child":1}\'>'), ['child'])
  assert.deepEqual(labels(parent + '<p data-show="|" data-bind-data-state="dynamic">'), [])
  assert.deepEqual(labels(parent + '<p data-state=\'{"x":"{{ dynamic }}"}\' data-show="|">'), [])
  assert.deepEqual(labels(parent + '<p data-show="count > 0"><i data-show="!op|">'), ['open'])
})

test('state navigation uses the nearest JSON key, with source offsets for CRLF, emoji and entities', () => {
  const parent = '🌱\r\n<div data-state=\'{"count":3,"name":"Ada"}\'>'
  const child = '<div data-state=\'{"name":"count","count":1}\'>'
  const source = parent + child + '<p data-show="!co|unt">'
  const ref = stateReference(...at(source))
  const start = parent.length + child.lastIndexOf('count')
  assert.deepEqual(ref.declaration, { start, end: start + 'count'.length })
  assert.equal(ref.start, source.lastIndexOf('co|'))
  assert.equal(ref.end, ref.start + 'count'.length)
  assert.match(hover(...at(source)), /data-state.*number.*>=/)
  assert.match(hover(...at(parent + '<i data-show="count >|= 1">')), /compares .*count.*number/)
  assert.match(hover(...at(parent + '<i data-show="count|<2">')), /compares .*count.*number/)
  assert.match(hover(...at(parent + '<i data-show="|!count">')), /falsy/)
  assert.doesNotMatch(hover(...at(parent + '<i data-show="na|me">')), />=/)
  assert.match(hover(...at(parent + '<i data-sh|ow="count">')), /JSON literal/)
  assert.equal(stateReference(...at(parent + '<p data-show=\'name === "cou|nt"\'>')), undefined)
  assert.equal(stateReference(...at(parent + '<p data-show="count > cou|nt">')), undefined)
  assert.equal(stateReference(...at(parent + '<p data-state="{" data-show="co|unt">')), undefined)
  const encoded = '<p data-show="co|unt < 1" data-state="{&quot;t&quot;:3,&#34;count&#34;:0}">'
  const target = stateReference(...at(encoded)).declaration
  assert.equal(encoded.replace('|', '').slice(target.start, target.end), 'count')
  const duplicate = '<p data-state=\'{"name":"count", "count":2, "count":3}\' data-value="co|unt">'
  assert.equal(stateReference(...at(duplicate)).declaration.start, duplicate.lastIndexOf('count'))
})
