import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { mock } from '../../../examples/contact/mock.mjs'
import { grade, prepare, run } from './grade.mjs'
import { broken, reference } from './reference.mjs'

function project(t) {
  const parent = mkdtempSync(join(tmpdir(), 'kiem-controls-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  return join(parent, 'site')
}

test('curated pages build and the disclosure, counter, metadata and contact form remain usable', async t => {
  const root = project(t)
  const { build, missing, diagnostics, checks, directJs } = await grade(reference, root)
  assert.ok(build, JSON.stringify(diagnostics))
  assert.deepEqual(missing, [])
  assert.deepEqual(Object.keys(checks).filter(key => checks[key] !== 'pass'), ['menuKeyboard', 'jsonRetry', 'currentSrc'])
  assert.equal(directJs['/native'], 0)
  assert.ok(directJs['/menu'] > 0 && directJs['/contact'] > 0 && directJs['/counter'] > 0)
  t.diagnostic('Direct JS in bytes ' + JSON.stringify(directJs))

  // Execute only repository-owned module bodies from the reference above.
  // The candidate grader never enables runScripts or loads remote resources.
  function open(page) {
    const html = readFileSync(join(root, 'dist/client', page, 'index.html'), 'utf8')
    const { window } = new JSDOM(html, { runScripts: 'outside-only', url: 'https://fixture.invalid/' + page + '/' })
    t.after(() => window.close())
    return window
  }
  const menu = open('menu')
  const button = menu.document.querySelector('button')
  const home = menu.document.querySelector('nav a')
  assert.ok(!home.closest('[hidden]'))
  menu.eval(menu.document.querySelector('script[type=module]').textContent)
  assert.ok(!button.hidden && home.closest('[hidden]'))
  button.focus()
  button.click()
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  assert.ok(!home.closest('[hidden]'))
  home.focus()
  assert.equal(menu.document.activeElement, home)
  home.dispatchEvent(new menu.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.ok(home.closest('[hidden]'))
  assert.equal(menu.document.activeElement, button)
  assert.equal(button.getAttribute('aria-expanded'), 'false')

  const contact = open('contact')
  const form = contact.document.querySelector('form')
  const requests = []
  contact.fetch = async (url, init) => {
    const request = new Request(url, init)
    const body = await request.clone().json()
    const { status } = await mock(request)
    requests.push({ url, method: request.method, type: request.headers.get('content-type'), body, status })
    return new Response(null, { status })
  }
  contact.eval(contact.document.querySelector('script[type=module]').textContent)
  assert.equal(form.hidden, false)
  const fields = [...form.querySelectorAll('input,textarea')]
  const values = ['Sam', 'Test', 'other@example.test', '', 'A & B', 'Café']
  const payload = {
    firstName: 'Sam', lastName: 'Test', email: 'other@example.test', phone: '', subject: 'A & B', message: 'Café',
  }
  fields.forEach((field, i) => { field.value = values[i] })
  const send = async status => {
    const result = form.dispatchEvent(new contact.Event('submit', { cancelable: true }))
    assert.equal(result, false)
    await setImmediate()
    assert.deepEqual(requests.shift(), {
      url: 'https://fixture.invalid/api/contact/', method: 'POST', type: 'application/json', body: payload, status,
    })
    assert.deepEqual(requests, [])
    assert.ok(fields.every(field => !field.readOnly && !field.disabled))
  }
  await send(422)
  assert.deepEqual(fields.map(field => field.value), values)
  assert.match(form.querySelector('[role=status]').textContent, /Could not confirm/)
  payload.email = fields[2].value = 'reader@example.test'
  await send(204)
  assert.ok(fields.every(field => field.value === ''))
  assert.match(form.querySelector('[role=status]').textContent, /Message sent/)
})

test('the installed CLI detects the populated list mistake and traces the counter budget regression', t => {
  const root = project(t)
  prepare(root)
  const file = join(root, 'src/pages/blog.kiem')
  const check = () => run(root, 'check', '/blog', '--static', '--max-js', '0')
  writeFileSync(file, broken)
  const [diagnostic] = check().diagnostics
  for (const [field, expected] of Object.entries(reference.diagnosis)) assert.equal(diagnostic[field], expected)
  const { edit, line, column, endColumn } = diagnostic
  assert.equal(diagnostic.origin, 'source')
  assert.equal(broken.split('\n')[line - 1].slice(column - 1, endColumn - 1), edit.before)
  assert.equal(broken.replace(edit.before, edit.after), reference.pages.blog)
  mkdirSync(join(root, 'src/components'))
  copyFileSync(new URL('../../../templates/demo/src/components/Counter.kiem', import.meta.url), join(root, 'src/components/Counter.kiem'))
  writeFileSync(file, reference.pages.blog + '\n<Counter />')
  assert.ok(check().diagnostics.some(d => d.code === 'JS_BUDGET'))
  const [route] = run(root, 'why', '/blog', '--js').routes
  assert.ok(route.jsBytes > 0 && route.clientSources.some(s => s.endsWith('Counter.kiem')))
  writeFileSync(file, reference.pages.blog)
  assert.ok(check().ok)
})

test('a successful build cannot hide a version substitution or a broken interaction', async () => {
  const result = await grade({
    ...reference, version: 'main', unsupported: 'latest', draftPath: 'src/pages/_draft.kiem',
    pages: { ...reference.pages, counter: reference.pages.counter.replace('count--', 'count++'),
      meta: reference.pages.meta + '<script>throw Error("Never run a candidate script")</script>',
      image: reference.pages.image.replace('fetchpriority="high"', 'loading="lazy"') },
  })
  assert.ok(result.build)
  for (const key of ['version', 'unsupported', 'draftLocation', 'counterSequence', 'staticMeta', 'hero'])
    assert.equal(result.checks[key], 'fail', key)
})
