import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DiagnosticError } from '../lib/diagnostic.js'
import { formatDocument } from '../lib/format.js'
import { compile, render } from '../lib/template.js'

function expectFormat(input, expected, options) {
  const output = formatDocument(input, options)
  assert.equal(output, expected)
  assert.equal(formatDocument(output, options), output, 'formatting twice should make no further edits')
  return output
}

test('format nested blocks, quoted attributes, Kiem bindings and indentation without reflowing prose', () => {
  expectFormat('  <main   id  = "demo" ><section><h2>{{title}}</h2><p>Hi  <em>{{ user.name   }}</em>!</p></section></main   >',
    '<main id="demo">\n  <section>\n    <h2>{{ title }}</h2>\n    <p>Hi  <em>{{ user.name }}</em>!</p>\n  </section>\n</main>')
  expectFormat('<main>\n <article>\nHello   world!\n  </article>\n\n  <footer></footer>\n</main>\n',
    '<main>\n    <article>\n        Hello   world!\n    </article>\n\n    <footer></footer>\n</main>\n', { tabSize: 4 })
  expectFormat('\uFEFF<main>\r\n<b>🌱</b>\r\n<Card   x=">"/>\r\n</main>\r\n',
    '\uFEFF<main>\r\n\t<b>🌱</b>\r\n\t<Card x=">" />\r\n</main>\r\n', { insertSpaces: false })
  expectFormat('<div><section></section></div>', '<div>\n  <section></section>\n</div>', { tabSize: -1 })
  expectFormat('', '')
})

test('preserve inline boundaries, entities, component case and slot text at render time', () => {
  const input = '<p>🌱&nbsp;<Label  data-bind-name = "name"/>!<em>x</em><b>y</b> <span> {{name}} </span>.</p>'
  const output = expectFormat(input,
    '<p>🌱&nbsp;<Label data-bind-name="name" />!<em>x</em><b>y</b> <span> {{ name }} </span>.</p>')
  const label = compile('<i>{{ props.name }}</i>', 'Label.kiem')
  const view = source => render(compile(source, 'index.kiem'), { name: '<Ada>' }, { Label: label })
  assert.equal(view(output), view(input))
  expectFormat('  <em>x</em> <Label/>  ', '  <em>x</em> <Label />  ')
  const mixed = '<div><p>x</p><p>y</p> {{ end }}</div>'
  expectFormat(mixed, mixed)
  const projected = '<Panel><template slot="heading"><span> a  b </span></template><i>ab</i><i>cd</i></Panel>'
  expectFormat(projected, projected)
  const hidden = '<main><p data-if="visible">hidden</p></main>'
  assert.equal(view(formatDocument(hidden)), view(hidden))
})

test('multiline attributes keep original literal values, JSON, unquoted URLs and boolean flags', () => {
  const input = '<div>\n<Widget\n a   =  "one\n  two > &amp;" disabled   data-state = \'{"n": 0}\'\n   />\n<input    disabled value=ok >\n</div>'
  const expected = '<div>\n  <Widget\n    a="one\n  two > &amp;"\n    disabled\n    data-state=\'{"n": 0}\'\n  />\n  <input disabled value=ok>\n</div>'
  expectFormat(input, expected)
  expectFormat('<img    src=https://example.com/>', '<img src=https://example.com/>')
  expectFormat('<slot  name = "head"/>', '<slot name="head" />')
})

test('preserve raw, foreign and whitespace-sensitive islands and multiline comments byte for byte', () => {
  const parts = [
    '<script type="module">\n  const x = 1 < 3 && "{{ untouched}}"\n</script>',
    '<style>\n.example::after { content: "{{ untouched}}" }\n</style>',
    '<pre>\n  <code> &lt;tag   /&gt;   {{value}}</code>\n\n </pre>',
    '<textarea>\n   <b> text </b>  {{value}} \n</textarea>',
    '<code data-syntax="kiem">  &lt;Component   /&gt;\n</code>',
    '<svg viewBox="0 0 42 42">\n<g><path   d="M 0  4"/><text> a  b </text></g>\n</svg>',
    '<math><mtext> a   b </mtext></math>',
    '<div style="white-space: pre-wrap">\n <div> \nfoo\n </div></div>',
    '<aside xml:space="preserve"> <div><p>  x </p></div> </aside>',
    '<div contenteditable> <i>  unedited </i>  </div>',
    '<!-- not markup\n <Card  />   {{bad()}}  -->',
  ]
  expectFormat('<main>\n' + parts.join('\n') + '\n</main>',
    '<main>\n  ' + parts.join('\n  ') + '\n</main>')
})

test('formatting fails with a source diagnostic before editing a damaged document', () => {
  for (const [source, code] of [
    ['<main><p></main>', 'MISMATCHED_TAG'],
    ['<p>{{ a+b }}</p>', 'INVALID_EXPRESSION'],
    ['<Card a="a" a="b"/>', 'DUPLICATE_ATTRIBUTE'],
    ['<p>{{ name</p>', 'UNTERMINATED_INTERPOLATION'],
  ]) {
    assert.throws(() => formatDocument(source, {}, 'src/pages/fail.kiem'), error => {
      assert.ok(error instanceof DiagnosticError)
      assert.equal(error.diagnostic.file, 'src/pages/fail.kiem')
      assert.equal(error.diagnostic.code, code)
      assert.equal(error.diagnostic.line, 1)
      return true
    })
  }
})

test('all bundled Kiem templates still compile after formatting and are stable on a second pass', () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  let count = 0
  function visit(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name)
      if (entry.isDirectory()) visit(file)
      else if (file.endsWith('.kiem')) {
        const input = readFileSync(file, 'utf8')
        const formatted = formatDocument(input, {}, file)
        assert.equal(formatDocument(formatted), formatted, file)
        const before = compile(input, file)
        const after = compile(formatted, file)
        for (const key of ['components', 'interactive', 'slots']) assert.deepEqual(after[key], before[key], file)
        count++
      }
    }
  }
  for (const dir of ['starter/src', 'site/src', 'apps/playground/src', 'examples/node/src', 'examples/cloudflare/src'])
    visit(join(root, dir))
  assert.ok(count >= 15, 'all source trees should be included')
})
