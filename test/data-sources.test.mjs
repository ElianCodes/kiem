import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataSources, parseJson, readData, validateDataConfig } from '../lib/data.js'

function project(t, yaml = false) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-data-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function write(file, value) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
  }
  if (yaml) {
    mkdirSync(join(root, 'node_modules'))
    symlinkSync(fileURLToPath(new URL('../node_modules/yaml', import.meta.url)), join(root, 'node_modules/yaml'), 'junction')
  }
  return { root, write }
}

test('JSON data reads only declared private files and checks duplicate keys and IDs at the source', async t => {
  const { root, write } = project(t)
  const config = { projects: './src/data/projects.json' }
  const file = 'src/data/projects.json'
  const projects = [{ name: 'Kiem', id: 5, nested: { name: 'A "name": [' } }, { name: 'Project B', id: 3 }]
  write(file, projects)
  write('src/data/undeclared.json', 'invalid')
  assert.deepEqual(await readData(root, undefined), { data: {}, sources: [] })
  assert.deepEqual(await readData(root, config), { data: { projects }, sources: [file] })
  assert.deepEqual(dataSources(config), [file])
  write(file, '[{"id": 5},\n {"id": 5}]')
  await assert.rejects(readData(root, config), error => {
    const { code, line, column, related } = error.diagnostic
    return code === 'DUPLICATE_DATA_ID' && line === 2 && column === 3 && related[0].line === 1
  })
  write(file, '[{"nested": {"name": "a",\n  "na\\u006de": "b"}}]')
  await assert.rejects(readData(root, config), error =>
    error.diagnostic.code === 'DUPLICATE_DATA_KEY' && error.diagnostic.line === 2)
  assert.throws(() => parseJson('{"value":1e999}', file), /valid JSON/)
  assert.throws(() => parseJson('{"secret":"never echo",}', file), error =>
    error.diagnostic.file === file && !error.message.includes('never echo'))
})

test('data config rejects unsafe paths, conflicting declarations and invalid references before reading', async t => {
  for (const invalid of [
    null, false, [], { bad: {} }, { bad: { source: 'a.json', unknown: true } },
    { 'some projects': 'a.json' }, { constructor: 'a.json' },
    { a: 'a.json', b: './a.json' }, { a: { source: 'a.json', references: { id: 'b' } } },
    ...['../a.json', 'data/../a.json', '/a.json', 'public/a.json', 'dist/a.json',
      'C:\\src\\data.json', 'https://example.org/a.json', 'a.js'].map(a => ({ a })),
  ]) assert.throws(() => validateDataConfig(invalid), error => error.diagnostic.code === 'INVALID_DATA_CONFIG')
  const { root } = project(t)
  const other = project(t)
  other.write('a.json', [])
  symlinkSync(other.root, join(root, 'link'), 'junction')
  await assert.rejects(readData(root, { entries: 'link/a.json' }), error =>
    error.diagnostic.code === 'INVALID_DATA_SOURCE' && !error.message.includes(other.root))
  await assert.rejects(readData(root, { entries: 'missing.json' }), /missing.json/)
})

test('two-pass references are optional, shallow, ordered and precise on errors', async t => {
  const { root, write } = project(t, true)
  const config = { events: { source: 'tour.yml', references: { talkId: 'talks' } }, talks: 'talks.json' }
  write('talks.json', [{ id: 'a', title: 'On stage' }, { id: 'b', title: 'Archive' }])
  const text = '- date: 2026-11\n  talkId: a\n- name: Panel\n- date: 2026-12-01\n  talkId: a'
  write('tour.yml', text)
  const { data } = await readData(root, config)
  assert.deepEqual(data.events[0].references.talkId, { id: 'a', title: 'On stage' })
  assert.equal(data.events[1].references.talkId, null)
  assert.deepEqual(data.talks[0].referencedBy.events, [
    { date: '2026-11', talkId: 'a' }, { date: '2026-12-01', talkId: 'a' },
  ])
  assert.deepEqual(data.talks[1].referencedBy.events, [])
  write('tour.yml', text.replace('talkId: a', 'talkId: missing'))
  await assert.rejects(readData(root, config), error => {
    const { code, file, line, column, message } = error.diagnostic
    return code === 'UNKNOWN_DATA_REFERENCE' && file === 'tour.yml' && line === 2 && column === 3 &&
      message.includes('events[0].talkId')
  })
  write('tour.yml', text)
  assert.deepEqual((await readData(root, config)).data, data)
  write('talks.json', [{ title: 'Oops' }])
  await assert.rejects(readData(root, config), /talks\[0\].id/)
  write('talks.json', [{ id: 'a', referencedBy: [] }])
  await assert.rejects(readData(root, config), /generated relation field/)
})

test('self links never form cycles or duplicate an incoming record', async t => {
  const { root, write } = project(t)
  const records = [{ id: 'a', previous: 'b', next: 'b' }, { id: 'b', next: 'a' }]
  write('pages.json', records)
  const { data } = await readData(root, { pages: { source: 'pages.json', references: { next: 'pages', previous: 'pages' } } })
  assert.deepEqual(data.pages[1].referencedBy.pages, [records[0]])
  assert.deepEqual(data.pages[0].references.previous, records[1])
  assert.doesNotThrow(() => JSON.stringify(data))
})

test('YAML requires a local parser, uses data-only types and bounds aliases', async t => {
  const { root, write } = project(t, true)
  const config = { cards: 'cards.yaml' }
  write('cards.yaml', 'item: &x [yes, true, 2026-12]\ncopy: *x')
  assert.deepEqual((await readData(root, config)).data.cards.copy, ['yes', true, '2026-12'])
  for (const text of [
    'key: a\nkey: b', 'x: .inf', '- &a [*a]', 'x: !env DUMMY', 'a: !!binary dGVzdA==',
    'x: &x example\nlist: [' + Array(40).fill('*x').join(',') + ']',
  ]) {
    write('cards.yaml', text)
    await assert.rejects(readData(root, config), error =>
      ['DUPLICATE_DATA_KEY', 'INVALID_DATA_YAML'].includes(error.diagnostic.code))
  }
  const bare = project(t)
  bare.write('cards.yaml', 'items: []')
  // Pin an incompatible local parser even when a test host provides a global installation.
  bare.write('node_modules/yaml/package.json', { version: '1.0.0' })
  await assert.rejects(readData(bare.root, config), error => error.diagnostic.code === 'MISSING_DATA_YAML')
})
