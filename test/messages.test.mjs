import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { Markdown } from '../lib/markup.js'
import { prepareMessages } from '../lib/messages.js'
import { compile, render } from '../lib/template.js'

const config = { default: 'en', locales: ['en', 'fr', 'nl'] }
const page = 'src/pages/index.kiem'
const fr = 'src/locales/fr.json'
const nl = 'src/locales/nl.json'
const metadata = 'src/locales/_messages.json'
const preserve = name => name === 'data-i18n'
const code = id => error => error.diagnostic?.code === id
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-messages-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const read = file => readFileSync(join(root, file), 'utf8')
  function put(file, content) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return { root, read, put, prepare: () => prepareMessages(root, config) }
}

test('preview is read-only and extraction records every source span with a stable fingerprint', t => {
  const { root, read, put, prepare } = fixture(t)
  const source = '<span data-i18n="nav.home">Home &amp; garden</span>'
  const prefix = '🌱 <p data-i18n="nav.home">'
  put(page, '<!-- Home -->\r\n' + prefix + 'Home &amp; garden</p>')
  put('src/components/Card.kiem', source)
  put('src/layouts/Shell.kiem', source)
  const plan = prepare()
  assert.deepEqual(plan.changes, [metadata, fr, nl])
  assert.equal(existsSync(join(root, 'src/locales')), false)
  const [entry, missing] = plan.entries
  assert.equal(entry.source, 'Home & garden')
  assert.equal(entry.status, 'current')
  assert.equal(missing.status, 'missing')
  assert.equal(missing.addition, true)
  assert.match(entry.fingerprint, /^[0-9a-f]{64}$/)
  assert.equal(entry.ranges.length, 3)
  assert.deepEqual(entry.ranges[0], {
    file: page, line: 2, column: prefix.length + 1, endLine: 2, endColumn: prefix.length + 1 + 'Home &amp; garden'.length,
  })
  assert.deepEqual(plan.write(), plan.changes)
  const contents = plan.changes.map(read)
  assert.deepEqual(JSON.parse(read(fr)), { 'nav.home': '' })
  const record = JSON.parse(read(metadata))['nav.home']
  assert.deepEqual(record.ranges, entry.ranges)
  assert.equal(record.fingerprint, entry.fingerprint)
  assert.deepEqual(prepare().write(), [])
  assert.deepEqual(plan.changes.map(read), contents)
  assert.equal(prepare().entries[1].addition, false)
})

test('one reviewed baseline survives source changes, removed translations, extraction and file moves', t => {
  const { read, put, prepare } = fixture(t)
  put(page, '<span data-i18n="name">Name</span>')
  const edited = '{ "name" : "Nom", "retired": "Conserver" }\n'
  put(fr, edited)
  put(nl, { name: 'Naam' })
  const status = () => prepare().entries.map(e => e.status)
  assert.deepEqual(status(), ['current', 'unknown', 'unknown'])
  assert.deepEqual(prepare().review('fr', 'name', false), [metadata])
  assert.deepEqual(status(), ['current', 'unknown', 'unknown'])
  assert.deepEqual(prepare().review('fr', 'name'), [metadata])
  assert.deepEqual(prepare().review('fr', 'name'), [])
  assert.deepEqual(status(), ['current', 'current', 'unknown'])
  put(page, '\n<span data-i18n="name">Name</span>')
  assert.deepEqual(prepare().write(), [metadata])
  assert.deepEqual(status(), ['current', 'current', 'unknown'])
  put(page, '<span data-i18n="name">Full name</span>')
  assert.deepEqual(status(), ['current', 'stale', 'unknown'])
  assert.deepEqual(prepare().write(), [metadata])
  assert.deepEqual(status(), ['current', 'stale', 'unknown'])
  assert.equal(read(fr), edited)
  put(nl, {})
  assert.deepEqual(status(), ['current', 'stale', 'missing'])
  assert.throws(() => prepare().review('nl', 'name'), code('I18N_REVIEW'))
  put(page, read(page) + '<span data-i18n="new">New</span>')
  prepare().write()
  assert.deepEqual(JSON.parse(read(fr)), { name: 'Nom', retired: 'Conserver', new: '' })
  assert.equal(prepare().entries.find(e => e.locale === 'fr' && e.key === 'name').status, 'stale')
})

test('rendering escapes translated text and never interprets markers in HTML supplied at runtime', t => {
  const { put, prepare } = fixture(t)
  const untouched = '<!-- <span data-i18n="fake">Ignore</span> --><script>let s=\'<b data-i18n="fake">A</b>\'</script>' +
    '<style>p::before { content: "<b data-i18n=fake>Example</b>" }</style><p  hidden>unchanged</p>'
  const literal = '<span class="item" data-i18n="nav">News &amp; events</span>'
  const dynamic = '<span data-if="visible" data-i18n="nav">News &amp; events</span>'
  const source = untouched + literal + dynamic + '<article data-markdown="post"></article>'
  put(page, source)
  put('src/pages/post.md', '<span data-i18n="nav">Never extract</span>')
  put('src/pages/plain.html', '<span data-i18n="nav">Never extract</span>')
  put(fr, { nav: 'A <img onerror="bad"> & {{ name }}' })
  const messages = prepare()
  assert.deepEqual([...new Set(messages.entries.map(e => e.key))], ['nav'])
  const template = compile(source, page, { preserve })
  const post = new Markdown(literal)
  const output = locale => render(template, { visible: true, post }, {}, undefined, undefined, undefined,
    (node, file) => messages.element(node, file, locale))
  const end = '<article>' + literal + '</article>'
  const escaped = 'A &lt;img onerror=&quot;bad&quot;&gt; &amp; {{ name }}'
  assert.equal(output('fr'), untouched + '<span class="item">' + escaped + '</span><span>' + escaped + '</span>' + end)
  assert.equal(output('nl'), untouched + '<span class="item" lang="en">News &amp; events</span>' +
    '<span lang="en">News &amp; events</span>' + end)
  assert.equal(output('en'), untouched + '<span class="item">News &amp; events</span><span>News &amp; events</span>' + end)
  assert.equal(render(compile(literal, page), {}), literal)
})

test('different defaults and non-text markers give located diagnostics', t => {
  const { put, prepare } = fixture(t)
  put(page, '<p data-i18n="same">One</p>\n<p data-i18n="same">Two</p>')
  assert.throws(prepare, error => {
    const d = error.diagnostic
    assert.deepEqual([d.code, d.file, d.line, d.related[0].line], ['I18N_CONFLICT', page, 2, 1])
    return true
  })
  for (const source of [
    '<p data-i18n="id"><b>Rich</b></p>', '<p data-i18n="id">{{ count }}</p>', '<p data-i18n="id"></p>',
    '<p data-i18n="id">a<!-- b -->c</p>', '<p lang="fr" data-i18n="id">a</p>', '<p data-text="v" data-i18n="id">a</p>',
    '<script data-i18n="id">alert(1)</script>', '<Card data-i18n="id">a</Card>', '<input data-i18n="id">',
  ]) {
    put(page, source)
    assert.throws(prepare, code('I18N_TEXT'), source)
  }
  put(page, '<p data-i18n="{{ key }}">Hello</p>')
  assert.throws(prepare, code('I18N_KEY'))
})

test('malformed catalogs, symlinks and concurrent translator edits cannot be overwritten', t => {
  const { root, read, put, prepare } = fixture(t)
  put(page, '<p data-i18n="nav">News</p>')
  put(fr, { nav: 9 })
  assert.throws(prepare, code('I18N_CATALOG'))
  put(fr, '{"nav":"One","nav":"Two"}')
  assert.throws(prepare, code('DUPLICATE_DATA_KEY'))
  put(fr, {})
  const preview = prepare()
  put(fr, { nav: 'Actualités' })
  assert.throws(() => preview.write(), code('I18N_CHANGED'))
  assert.equal(existsSync(join(root, metadata)), false)
  if (process.platform !== 'win32') {
    symlinkSync(join(root, fr), join(root, nl))
    assert.throws(prepare, code('I18N_FILE'))
  }
  assert.equal(JSON.parse(read(fr)).nav, 'Actualités')
})

test('a shared layout and component render independently across editions and preserve translation formatting', t => {
  const { put, read, prepare } = fixture(t)
  const layout = 'src/layouts/Shell.kiem'
  const card = 'src/components/Card.kiem'
  const shell = '<!doctype html><html><head><title data-i18n="title">News</title></head><body><slot /></body></html>'
  const item = '<b data-i18n="cta">Read</b>'
  const source = '<Shell><Card /></Shell>'
  put(layout, shell)
  put(card, item)
  put(page, source)
  put(fr, '{\r\n\t"title" : "Actualit\\u00e9s"\r\n}\r\n')
  put(nl, { title: 'Nieuws', cta: 'Lees' })
  const messages = prepare()
  messages.review('fr', 'title')
  messages.review('nl', 'title')
  messages.write()
  assert.deepEqual(messages.write(), [])
  assert.ok(read(fr).includes('\t"title" : "Actualit\\u00e9s",\r\n'))
  assert.deepEqual(prepare().entries.filter(e => e.key === 'title').map(e => e.status), ['current', 'current', 'current'])
  const components = {
    Shell: compile(shell, layout, { kind: 'layout', preserve }),
    Card: compile(item, card, { kind: 'component', preserve }),
  }
  const template = compile(source, page, { kind: 'page', layouts: new Set(['Shell']), preserve })
  const output = locale => render(template, {}, components, undefined, undefined, undefined,
    (node, file) => messages.element(node, file, locale))
  assert.match(output('fr'), /<title>Actualités<\/title>.*<b lang="en">Read<\/b>/)
  assert.match(output('nl'), /<title>Nieuws<\/title>.*<b>Lees<\/b>/)
  assert.match(output('en'), /<title>News<\/title>.*<b>Read<\/b>/)
})

test('no authored marker means no catalog ownership or generated code', t => {
  const { put, read, prepare } = fixture(t)
  put(page, '<p data-bind-data-i18n="key">Keep this</p>')
  put('src/pages/docs.md', '<span data-i18n="fake">Ignore this</span>')
  put(fr, { unrelated: { title: 1 } })
  const messages = prepare()
  assert.deepEqual(messages.entries, [])
  assert.deepEqual(messages.write(), [])
  const template = compile(read(page), page, { preserve })
  assert.equal(template.interactive, false)
  assert.equal(render(template, { key: 'name' }, {}, undefined, undefined, undefined,
    (node, file) => messages.element(node, file, 'fr')), '<p data-i18n="name">Keep this</p>')
})
