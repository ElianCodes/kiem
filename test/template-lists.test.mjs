import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { buildSite } from '../lib/build.js'
import { createDevServer } from '../lib/dev.js'
import { analyzeDocument } from '../lib/editor.js'
import { formatDocument } from '../lib/format.js'
import { runSourceTools } from '../lib/source-tools.js'
import { compile, render } from '../lib/template.js'

const page = 'src/pages/talks.kiem'
function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-list-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  return root
}

test('an empty array stays truthy, its length is falsy and a loop introduces only its item', () => {
  const template = compile('<p data-if="talks">Array</p><p data-if="talks.length">Rows</p>' +
    '<p data-each="talk of talks">{{ index }} {{ talk.title }}</p>', page)
  assert.equal(render(template, { talks: [] }), '<p>Array</p>')
  const loop = compile('<p data-each="talk of talks">{{ talk.title }}</p>', page)
  assert.throws(() => render(loop, {}), e => e.diagnostic.code === 'UNKNOWN_PROPERTY')
  assert.throws(() => render(loop, { talks: null }), e => e.diagnostic.code === 'EXPECTED_ARRAY')
  const talks = [{ title: 'Seeds' }, { title: 'Water' }]
  assert.throws(() => render(template, { talks }), e => e.diagnostic.code === 'UNKNOWN_PROPERTY')
  assert.equal(render(template, { talks, index: 'Outer' }),
    '<p>Array</p><p>Rows</p><p>Outer Seeds</p><p>Outer Water</p>')
})

test('the formatter and editor keep the property-path and single-alias grammar', t => {
  const root = workspace(t)
  for (const [source, code] of [
    ['<p data-if="!talks">None</p>', 'INVALID_EXPRESSION'],
    ['<p data-if="talks.length === 0">None</p>', 'INVALID_EXPRESSION'],
    ['<p>{{ index + 1 }}</p>', 'INVALID_EXPRESSION'],
    ['<p>{{ talks.filter() }}</p>', 'INVALID_EXPRESSION'],
    ['<p data-each="talk, index of talks"></p>', 'INVALID_EACH'],
  ]) {
    const [diagnostic] = analyzeDocument(root, page, source)
    assert.equal(diagnostic.code, code)
    assert.throws(() => formatDocument(source, {}, page), e => {
      assert.deepEqual(e.diagnostic, diagnostic)
      return true
    })
  }
})

test('the editor targets only empty data-else markers on ordinary elements', t => {
  const root = workspace(t)
  const drafts = new Map([['src/components/Card.kiem', '<article><slot /></article>']])
  const text = `<Card data-else>
  <p title="🌱" DATA-ELSE="">Later</p>
</Card>
<custom-panel data-else></custom-panel>
<p data-else="library"></p>
<p data-else-if="another"></p>
<p data-else data-bind-data-else="flag"></p>
<script>const text = '<p data-else>'</script>
<textarea><p data-else></textarea>
<!-- <p data-else> -->`
  assert.deepEqual(analyzeDocument(root, 'src/components/Card.kiem', '<slot data-else />'), [])
  const findings = analyzeDocument(root, page, text, drafts)
  assert.deepEqual(findings.map(d => d.code), ['UNSUPPORTED_ELSE_DIRECTIVE'])
  const [d] = findings
  assert.equal(d.line, 2)
  assert.equal(text.split('\n')[1].slice(d.column - 1, d.endColumn - 1), 'DATA-ELSE')
  assert.deepEqual(analyzeDocument(root, page, text.replace('DATA-ELSE=""', 'data-if="later"'), drafts), [])
})

test('the documented empty message, row numbers and IDs agree in dev, static and request HTML', async t => {
  const root = workspace(t)
  const docs = readFileSync(new URL('../site/src/content/docs/templates.md', import.meta.url), 'utf8')
  const fences = marked.lexer(docs).filter(token => token.type === 'code')
  const source = fences.find(token => token.lang === 'kiem ' + page).text
  const loader = fences.find(token => token.lang === 'ts src/pages/talks.page.ts').text
  assert.equal(formatDocument(source, {}, page), source)
  const rows = [
    ['talk-seeds', 'Saving seeds'],
    ['talk-soil', 'Healthy soil'],
    ['talk-water', 'Water wisely'],
  ]
  const cases = [
    ['talks', loader, []],
    ['one', loader.replace("'Healthy soil', confirmed: false", "'Healthy soil', confirmed: true"), [rows[1]]],
    ['all', loader.replaceAll('confirmed: false', 'confirmed: true'), rows],
  ]
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true,"cloudflare":true}')
  for (const [name, code] of cases) {
    for (const prefix of ['', 'live-']) {
      const file = 'src/pages/' + prefix + name
      writeFileSync(join(root, file + '.kiem'), source)
      writeFileSync(join(root, file + '.page.ts'), (prefix ? "export const render = 'request'\n" : '') + code)
    }
  }
  assert.deepEqual((await runSourceTools(root, 'lint', [], {})).diagnostics, [])
  function verify(html, expected) {
    const doc = JSDOM.fragment(html)
    assert.equal(doc.querySelector('p')?.textContent, expected.length ? undefined : 'No talks scheduled yet.')
    assert.equal(doc.querySelectorAll('ul').length, expected.length ? 1 : 0)
    assert.deepEqual([...doc.querySelectorAll('li')].map(li => [li.id, li.textContent.trim()]),
      expected.map(([id, title], index) => [id, 'Talk ' + (index + 1) + ' · ' + title]))
  }
  async function check(response, expected) {
    assert.equal(response.status, 200)
    verify(await response.text(), expected)
  }
  const reports = await buildSite(root)
  assert.equal(reports.length, 6)
  assert.ok(reports.every(route => route.jsBytes === 0))
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const { default: worker } = await import(pathToFileURL(join(root, 'dist/worker.mjs')).href)
  for (const [name, , expected] of cases) {
    verify(readFileSync(join(root, 'dist/client', name, 'index.html'), 'utf8'), expected)
    const url = 'https://example.test/live-' + name + '/'
    await check(await handler(new Request(url)), expected)
    await check(await worker.fetch(new Request(url), {}), expected)
  }
  if (globalThis.Deno || globalThis.Bun) return
  const dev = await createDevServer(root, 0)
  try {
    await dev.listen()
    const base = 'http://127.0.0.1:' + dev.httpServer.address().port
    for (const [name, , expected] of cases) {
      await check(await fetch(base + '/' + name + '/'), expected)
      await check(await fetch(base + '/live-' + name + '/'), expected)
    }
  } finally { await dev.close() }
})
