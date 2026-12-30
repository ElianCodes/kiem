import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile, render, validate } from '../lib/template.js'
import { examples } from './fixtures/highlight.mjs'

const read = path => JSON.parse(readFileSync(new URL('../packages/vscode/' + path, import.meta.url), 'utf8'))

test('the editor patterns recognize shared display examples without claiming ordinary attributes', () => {
  const { repository, injections } = read('syntaxes/kiem.tmLanguage.json')
  const state = injections['L:text.html.kiem meta.attribute.directive.state string.quoted - meta.binding']
  const keys = state.patterns.find(p => p.name === 'support.type.property-name.kiem')
  const number = state.patterns.find(p => p.name === 'constant.numeric.kiem')
  const matches = (text, pattern) => text.match(new RegExp(pattern, 'g')) ?? []
  for (const { source, tags = [], directives = [], tokens } of examples) {
    // VS Code delegates comments to the HTML grammar before injecting directives.
    const markup = source.replace(/<!--[\s\S]*?-->/g, '')
    assert.deepEqual(matches(markup, repository.component.begin).map(tag => tag.replace(/^<\/?/, '')), tags)
    assert.deepEqual(matches(markup, repository.directive.begin), directives)
    if (directives.includes('data-state')) {
      assert.deepEqual(matches(markup, keys.match), tokens.attr.filter(attr => !directives.includes(attr)))
      assert.deepEqual(matches(markup, number.match), tokens.number?.slice(0, 1) ?? [])
    }
  }
})

test('the Kiem language provides a file icon for both light and dark themes', () => {
  const language = read('package.json').contributes.languages.find(language => language.id === 'kiem')
  assert.ok(language.extensions.includes('.kiem'))
  const icons = ['light', 'dark'].map(theme => {
    const svg = readFileSync(new URL('../packages/vscode/' + language.icon[theme], import.meta.url), 'utf8')
    assert.match(svg, /<svg [^>]*viewBox=/)
    return svg
  })
  assert.notEqual(icons[0], icons[1])
})

test('Kiem tag and directive patterns distinguish components and ordinary HTML data attributes', () => {
  const { repository, patterns } = read('syntaxes/kiem.tmLanguage.json')
  assert.ok(patterns.some(pattern => pattern.include === 'text.html.basic'))
  const component = new RegExp(repository.component.begin)
  for (const tag of ['<Card>', '</Card>', '<Talk_2 />', '<slot />']) assert.match(tag, component)
  for (const tag of ['<article>', '<x-card>', '<slot-list>']) assert.doesNotMatch(tag, component)
  const directive = new RegExp(repository.directive.begin)
  for (const attr of ['data-each', 'data-markdown', 'data-bind-aria-label', 'data-on-click', 'data-state']) {
    assert.match(attr + '="value"', directive)
  }
  for (const attr of ['data-id', 'data-stateful', 'data-text-color']) assert.doesNotMatch(attr, directive)
})

test('Enter indents paired tags but skips void HTML, self-closing components and complete elements', () => {
  const { onEnterRules, indentationRules, comments } = read('language-configuration.json')
  const increase = new RegExp(indentationRules.increaseIndentPattern)
  const decrease = new RegExp(indentationRules.decreaseIndentPattern)
  for (const open of ['<main>', '<Link href="/home/">', '<Talk data-bind-item="talk">', '<section title="a > b">']) {
    assert.match(open, increase)
    assert.match(open, new RegExp(onEnterRules[0].beforeText))
  }
  for (const closed of ['<input>', '<link href="/style.css">', '<slot />', '<Talk/>', '<p>Hi</p>']) {
    assert.doesNotMatch(closed, increase)
    assert.doesNotMatch(closed, new RegExp(onEnterRules[0].beforeText))
  }
  assert.match('</Talk>', decrease)
  assert.match('</Talk>', new RegExp(onEnterRules[0].afterText))
  assert.equal(onEnterRules[0].action.indent, 'indentOutdent')
  assert.deepEqual(comments.blockComment, ['<!--', '-->'])
})

test('snippet defaults and linked tab stops produce working Kiem templates', () => {
  const snippets = Object.values(read('snippets/kiem.json'))
  function expand(prefix) {
    const { body } = snippets.find(s => s.prefix === prefix)
    const defaults = { 0: '' }
    return [body].flat().join('\n')
      .replace(/\$\{(\d+):([^}]+)\}/g, (_, key, value) => (defaults[key] = value))
      .replace(/\$(\d+)/g, (_, key) => defaults[key])
  }
  const page = prefix => compile(expand(prefix), 'index.kiem', { kind: 'page' })
  validate(render(page('kiem-page'), {}), 'index.kiem')
  const list = render(page('kiem-each'), { items: [{ title: 'First' }, { title: 'Last' }] })
  assert.match(list, /<li>First<\/li><li>Last<\/li>/)
  const counter = page('kiem-state')
  assert.equal(counter.interactive, true)
  validate(render(counter, {}), 'index.kiem')
  assert.equal(render(page('kiem-if'), { visible: false }), '')
  const link = compile('<a ' + expand('kiem-bind') + '>Link</a>', 'link.kiem')
  assert.match(render(link, { item: { url: '/guide/' } }), /href="\/guide\/"/)
  const toggle = page('kiem-toggle')
  assert.equal(toggle.interactive, true)
  const html = render(toggle, {})
  validate(html, 'index.kiem')
  assert.match(html, /type="checkbox" data-model="open"/)
  assert.match(html, /data-show="open"/)
  const details = page('kiem-details')
  assert.equal(details.interactive, false)
  assert.match(render(details, {}), /<summary>Details<\/summary>/)
  const Card = compile(expand('kiem-slot'), 'Card.kiem')
  assert.deepEqual(Card.slots, ['heading'])
  assert.deepEqual(page('kiem-tag').components, ['Card'])
})

test('VS Code scopes data-show keys, operators and JSON literals separately from other directives', () => {
  const { repository, injections } = read('syntaxes/kiem.tmLanguage.json')
  const patterns = repository.condition.patterns
  const key = new RegExp(patterns.find(pattern => pattern.captures).match)
  assert.deepEqual(key.exec('" ! $open"').slice(1), ['!', '$open'])
  assert.deepEqual(key.exec("'count >= 0'").slice(1), [undefined, 'count'])
  const expression = name => new RegExp(patterns.find(pattern => pattern.name === name).match)
  const operator = expression('keyword.operator.kiem')
  for (const op of ['<', '<=', '>', '>=', '===', '!==', '&lt;', '&gt;=', '&#60;', '&#x3e;='])
    assert.equal(operator.exec('count ' + op + ' 1')[0], op)
  assert.doesNotMatch('count == 1', operator)
  assert.equal(expression('constant.numeric.kiem').exec('count >= -4.25e+2')[0], '-4.25e+2')
  assert.equal(expression('constant.language.boolean.kiem').exec('open === false')[0], 'false')
  for (const [quote, literal] of [
    ['single', String.raw`"x <true> \"inner\" > 3"`],
    ['double', '&quot;test &amp; x > 3&quot;'],
  ]) {
    const selector = Object.keys(injections).find(key => key.includes('directive.show string.quoted.' + quote))
    const { patterns } = injections[selector]
    assert.ok(patterns.some(pattern => pattern.include === '#condition'))
    const string = new RegExp(patterns.find(p => p.name === 'string.quoted.double.kiem').match)
    assert.equal(string.exec('message !== ' + literal)[0], literal)
  }
})

test('state highlighting accepts literal and HTML-encoded JSON keys', () => {
  const { injections } = read('syntaxes/kiem.tmLanguage.json')
  const { patterns } = injections['L:text.html.kiem meta.attribute.directive.state string.quoted - meta.binding']
  const key = new RegExp(patterns.find(p => p.name === 'support.type.property-name.kiem').match)
  for (const quote of ['"', '&quot;', '&QUOT;', '&#034;', '&#x22;', '&#X022;']) {
    const name = quote + 'open' + quote
    const state = '{' + name + ':false}'
    assert.equal(key.exec(state)[0], name)
    const outer = quote === '"' ? "'" : '"'
    const page = compile('<div data-state=' + outer + state + outer + '></div>', 'index.kiem', { kind: 'page' })
    validate(render(page, {}), 'index.kiem')
  }
  assert.doesNotMatch('&quot;value&quot;}', key)
})
