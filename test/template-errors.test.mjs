import test from 'node:test'
import assert from 'node:assert/strict'
import { DiagnosticError } from '../lib/diagnostic.js'
import { compile, render, validate, componentLocation } from '../lib/template.js'

function diagnostic(run, code) {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof DiagnosticError, error.message)
    assert.equal(error.diagnostic.code, code)
    assert.ok(error.diagnostic.hint)
    return error.diagnostic
  }
  assert.fail('Expected ' + code)
}

function highlighted(source, { line, column, endColumn }) {
  return source.split(/\r\n?|\n/)[line - 1].slice(column - 1, endColumn - 1)
}

test('syntax errors identify the offending token and the opening element', () => {
  const page = '<main>\n  <span>Oops\n</main>'
  const bad = diagnostic(() => compile(page, 'index.kiem'), 'MISMATCHED_TAG')
  assert.equal(bad.phase, 'parse')
  assert.equal(highlighted(page, bad), '</main>')
  assert.equal(bad.related[0].line, 2)
  assert.match(bad.hint, /Insert <\/span> before <\/main>/)
  for (const [source, code, target] of [
    ['<p>🙂\r\n {{ post.title\n</p>', 'UNTERMINATED_INTERPOLATION', '{{'],
    ['<p>\n {{ post.title() }}\n</p>', 'INVALID_EXPRESSION', 'post.title()'],
    ['<p title="first"\n  title="again" />', 'DUPLICATE_ATTRIBUTE', 'title'],
    ['<p>\n <strong>', 'UNCLOSED_TAG', 'strong'],
    ['<div data-each="post in posts"></div>', 'INVALID_EACH', 'post in posts'],
  ]) {
    const d = diagnostic(() => compile(source, 'index.kiem'), code)
    assert.equal(highlighted(source, d), target)
  }
})

test('property diagnostics preserve source offsets across CRLF, emoji, HTML entities and serialization', () => {
  const data = { post: { title: 'Private value' }, posts: [{ title: 'Post 1' }] }
  for (const [source, target, replacement] of [
    ['<h1>\r\n🚀 {{ post.titel }}\nend\n</h1>', 'post.titel', 'post.title'],
    ['<p>{{post.title}} {{\r\n   post.titel }}</p>', 'post.titel', 'post.title'],
    ['<span title="{{post.title}} &amp; {{ post.titel }}" />', 'post.titel', 'post.title'],
    ['<span\n data-bind-title="\r\n  post.titel" />', 'post.titel', 'post.title'],
    ['<span\n data-text="post.titel"></span>', 'post.titel', 'post.title'],
    ['<p\n data-each="item of postss">{{ item }}</p>', 'postss', 'posts'],
    ['<p data-each="post of posts">{{ posts.title }}</p>', 'posts.title', 'post.title'],
  ]) {
    const template = JSON.parse(JSON.stringify(compile(source, 'blog.kiem')))
    const d = diagnostic(() => render(template, data), 'UNKNOWN_PROPERTY')
    assert.equal(d.phase, 'render')
    assert.equal(highlighted(source, d), target)
    assert.equal(d.suggestion, replacement)
    assert.deepEqual(d.edit, { before: target, after: replacement })
    assert.doesNotMatch(JSON.stringify(d), /Private value/)
  }
})

test('decoded HTML entities and generated Markdown cannot suggest a direct source edit', () => {
  for (const [source, file] of [['<p title="{{ post.tit&#101;l }}"></p>', 'index.kiem'], ['{{ post.titel }}', 'index.md']]) {
    const d = diagnostic(() => render(compile(source, file), { post: { title: '' } }), 'UNKNOWN_PROPERTY')
    assert.equal(d.suggestion, 'post.title')
    assert.equal(d.edit, undefined)
  }
})

test('a failing component keeps its own location and the chain of callers through slots', () => {
  const source = '<Shell>\n  <template slot="hero">\n    <Card title="Intro" />\n  </template>\n</Shell>'
  const tpl = compile(source, 'index.kiem')
  assert.equal(highlighted(source, componentLocation(tpl, 'Card')), 'Card')
  const parts = {
    Shell: compile('<slot name="hero" />', 'Shell.kiem'),
    Card: compile('<h1>{{ props.titel }}</h1>', 'Card.kiem'),
  }
  const bad = diagnostic(() => render(tpl, {}, parts), 'UNKNOWN_PROPERTY')
  assert.equal(bad.file, 'Card.kiem')
  assert.equal(bad.suggestion, 'props.title')
  assert.equal(bad.related[0].file, 'index.kiem')
  assert.equal(bad.related[0].line, 3)
  const typo = source.replace('"hero"', '"heroo"')
  const slot = diagnostic(() => render(compile(typo, 'index.kiem'), {}, parts), 'UNKNOWN_SLOT')
  assert.equal(highlighted(typo, slot), 'heroo')
  assert.equal(slot.suggestion, 'hero')
  assert.equal(slot.related[0].file, 'Shell.kiem')
})

test('state diagnostics point to literal bindings and identify ambiguous HTML as generated', () => {
  const source = `<div data-state='{"count":0}'>\n  <button data-on-click="counnt++">+</button>\n</div>`
  const template = compile('<header>Page</header>\n\n<Counter />', 'index.kiem')
  const page = { template, components: { Counter: compile(source, 'Counter.kiem') } }
  function check(page) {
    const html = render(template, {}, page.components)
    return diagnostic(() => validate(html, template.file, page), 'UNKNOWN_STATE_KEY')
  }
  const bad = check(page)
  assert.equal(bad.file, 'Counter.kiem')
  assert.equal(bad.line, 2)
  assert.equal(highlighted(source, bad), 'counnt++')
  assert.equal(bad.suggestion, 'count++')
  const generated = check(JSON.parse(JSON.stringify(page)))
  assert.equal(generated.origin, 'generated')
  assert.equal(generated.line, 4)
  page.components.Other = compile(source, 'Other.kiem')
  assert.equal(check(page).origin, 'generated')
  assert.equal(diagnostic(() => validate('<b id="a"></b><i id="a"></i>', 'index.kiem'), 'DUPLICATE_ID').origin, 'generated')
})
