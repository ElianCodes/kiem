import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { command as mcp } from '../lib/mcp-tools.js'
import { buildSite } from '../lib/build.js'
import { i18nCommand } from '../lib/i18n-cli.js'

test('preview, extract, review, change and withdraw a translation independently from the article', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-i18n-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  function put(file, content) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), content)
  }
  const read = file => readFileSync(join(root, file), 'utf8')
  function run(args, exit = 0) {
    const { stdout, status, stderr } = spawnSync(process.execPath, [
      fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url)), ...args.split(' '), '--json',
    ], { cwd: root, encoding: 'utf8' })
    assert.equal(status, exit, stderr + stdout)
    return JSON.parse(stdout)
  }
  const command = async (action, opts = {}) => (await i18nCommand(root, action, opts)).fields
  const config = '{"docs":{"version":"v1","fields":["cost"]}}'
  put('kiem.config.json', config)
  const index = txt => put('src/pages/docs/index.kiem',
    '<h1 data-i18n="nav.home">' + txt + '</h1><p>Unmarked</p><p data-each="p of pages">{{ p.metadata.cost }}</p>')
  index('Welcome')
  put('src/pages/docs/[topic].kiem', '<p>{{ page.title }}</p>')
  put('src/content/docs/hello.md', '---\ncost: 15\n---\n# Hello')
  put('src/content/docs/hello.nl.md', '---\ncost: 17\n---\n# Welkom')
  put('src/content/docs/new.md', '---\ncost: 13\n---\n# New')
  const preview = run('i18n init --locales en,nl')
  assert.deepEqual(preview.changes, [{ file: 'src/content/docs/hello.nl.md', locale: 'nl', stem: 'hello' }])
  assert.equal(read('kiem.config.json'), config)
  await command('init', { locales: 'en,nl', write: true })
  assert.equal((await command('preview')).changes.length, 1)
  assert.ok((await command('extract')).entries.find(e => e.locale === 'nl').addition)
  assert.equal(existsSync(join(root, 'src/locales')), false)
  const inspect = args => mcp('inspect_route', { route: '/docs/hello/', ...args })
  const exact = run(inspect({ locale: 'nl', docsVersion: 'v1' }).join(' '))
  assert.deepEqual(exact.routes.map(r => r.path), ['/nl/docs/hello'])
  assert.equal(exact.routes[0].publication.edition.version, 'v1')
  assert.equal(run(inspect({ docsVersion: 'v2' }).join(' '), 1).diagnostics[0].code, 'CONTENT_VERSION_UNAVAILABLE')
  assert.equal(run(inspect({ locale: 'fr' }).join(' '), 1).diagnostics[0].code, 'CONTENT_TRANSLATION_UNAVAILABLE')
  assert.equal(inspect({ locale: '--write' }), undefined)
  const missing = run('check')
  assert.equal(missing.ok, true)
  assert.ok(missing.diagnostics.some(d => d.code === 'I18N_MISSING' && d.line === 1 && d.column && d.endColumn))
  assert.ok(run('check --i18n', 1).diagnostics.some(d => d.code === 'I18N_MISSING' && d.severity === 'error'))
  const status = await command('missing')
  assert.equal(status.entries.length, 1)
  assert.equal(status.editions.find(e => e.locale === 'nl' && e.id === 'new').href, null)
  const html = () => new JSDOM(read('dist/client/nl/docs/index.html')).window.document
  await buildSite(root)
  assert.equal(html().querySelector('h1').lang, 'en')
  assert.match(html().body.textContent, /Unmarked.*17/)
  assert.equal(existsSync(join(root, 'dist/client/nl/docs/new/index.html')), false)
  await command('extract', { write: true })
  const file = 'src/locales/nl.json'
  const first = read(file)
  assert.deepEqual((await command('extract', { write: true })).written, [])
  assert.equal(read(file), first)
  const text = '<strong>A & B</strong>'
  put(file, JSON.stringify({ 'nav.home': text }))
  const props = { locale: 'nl', key: 'nav.home' }
  assert.equal((await command('status', { locale: 'nl' })).entries[0].status, 'unknown')
  await command('review', props)
  assert.equal((await command('status', { locale: 'nl' })).entries[0].status, 'unknown')
  await command('review', { ...props, write: true })
  assert.equal(run('check --i18n').ok, true)
  await buildSite(root)
  assert.equal(html().querySelector('h1').textContent, text)
  assert.equal(html().querySelector('strong,script'), null)
  index('Welcome back')
  await command('extract', { write: true })
  assert.equal(JSON.parse(read(file))['nav.home'], text)
  assert.equal((await command('stale')).entries[0].key, 'nav.home')
  put(file, '{}')
  assert.equal((await command('missing')).entries[0].key, 'nav.home')
})
