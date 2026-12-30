import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { catalog } from '../src/catalog.js'
import examples from '../src/examples.json' with { type: 'json' }
import indexes from '../src/indexes.json' with { type: 'json' }
import releases from '../../../scripts/docs/releases.json' with { type: 'json' }

const root = fileURLToPath(new URL('../../../', import.meta.url))
const lookup = catalog(indexes, {}, examples)
const read = file => readFileSync(file, 'utf8')
const load = path => import(pathToFileURL(path).href)

// Rebuild only the compiler and adapters from each pinned public revision.
// No package installation, package scripts or network access during replay.
// Work under .kiem so Node resolves the checkout's locked build dependencies.
function compiler(t, version, revision) {
  const dir = mkdtempSync(join(root, '.kiem/replay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  if (version === 'main') {
    // The local contact mock lives two levels below the checkout's HTTP helper.
    cpSync(join(root, 'lib'), join(dir, 'lib'), { recursive: true })
    return { dir, framework: root }
  }
  assert.equal(releases[version].revision, revision)
  const archive = execFileSync('git', ['archive', revision, 'package.json', 'tsconfig.json', 'src', 'bin', 'packages'], {
    cwd: root, maxBuffer: 8 * 1024 * 1024,
  })
  execFileSync('tar', ['-xf', '-'], { cwd: dir, input: archive })
  assert.equal(JSON.parse(read(join(dir, 'package.json'))).version, version)
  const markdown = join(dir, 'packages/markdown')
  if (existsSync(markdown)) cpSync(markdown, join(dir, 'node_modules/@kiemlabs/markdown'), { recursive: true })
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json',
    '--noCheck', '--declaration', 'false'], { cwd: dir })
  return { dir, framework: dir }
}

function write(dir, files) {
  for (const [file, content] of Object.entries(files)) {
    assert.match(file, /^(?:(?:src|public)\/[a-zA-Z0-9./-]+|kiem\.config\.json|mock\.mjs)$/)
    assert.ok(!file.includes('..'))
    const path = join(dir, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
}

async function nativeForm(framework, dir, html) {
  assert.ok(html('/').querySelector('a[href="/signup/"]'))
  assert.ok(html('/signup/').querySelector('label[for=email]'))
  assert.ok(html('/thanks/').querySelector('a[href="/signup/"]'))
  const { handler } = await load(join(dir, 'dist/server/entry.mjs'))
  const origin = 'https://form.example'
  const post = (path, email) => handler(new Request(origin + path, {
    method: 'POST', headers: { origin }, body: new URLSearchParams({ email }),
  }))
  const ok = await post('/signup/', 'sam@example.org')
  assert.equal(ok.status, 303)
  assert.equal(ok.headers.get('Location'), '/thanks/')
  const invalid = await post('/signup/', 'sam@example')
  assert.equal(invalid.status, 422)
  if (invalid.headers.get('content-type')?.includes('text/html'))
    assert.ok(JSDOM.fragment(await invalid.text()).querySelector('input[aria-invalid=true][aria-describedby]'))
  const json = await post('/api/signup/', 'sam@example.org')
  assert.equal(json.status, 200)
  assert.deepEqual(await json.json(), { ok: true })
  const check = spawnSync(process.execPath, [join(framework, 'bin/kiem.mjs'), 'check', '/signup', '--static', '--json'],
    { cwd: dir, encoding: 'utf8' })
  assert.equal(check.status, 1, check.stderr)
  assert.ok(JSON.parse(check.stdout).diagnostics.some(d => d.code === 'REQUEST_ROUTE'), check.stdout)
}

async function contact(window, files, dir) {
  const { document } = window
  const form = document.querySelector('#contact')
  assert.ok(form.hidden && document.querySelector('a[href^="mailto:"]'))
  const mock = files['mock.mjs'] ? (await load(join(dir, 'mock.mjs'))).mock : null
  const calls = []
  window.fetch = async (url, init) => {
    const request = new Request(new URL(url, window.location), init)
    const data = JSON.parse(init.body)
    const response = mock ? await mock(request) : new Response(null, { status: calls.length ? 204 : 422 })
    calls.push({ request, data, status: response.status })
    return response
  }
  window.eval(files['public/contact.js'] ?? document.querySelector('script').textContent)
  assert.equal(form.hidden, false)
  for (const field of form.querySelectorAll('input, textarea')) field.value = field.name
  for (const [email, status] of [['bad@example.test', 422], ['reader@example.test', 204]]) {
    form.elements.email.value = email
    form.dispatchEvent(new window.Event('submit', { cancelable: true }))
    await new Promise(resolve => setImmediate(resolve))
    const result = calls.at(-1)
    assert.equal(result.status, status)
    assert.equal(result.request.url, 'https://sample.test/api/contact/')
    assert.equal(result.request.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(result.data, { firstName: 'first-name', lastName: 'last-name', email,
      phone: 'phone', subject: 'subject', message: 'message' })
    assert.equal(form.elements.email.value, status === 422 ? email : '')
  }
}

async function verify(t, framework, dir, recipe, { analyze, buildSite }) {
  const { id, files } = recipe
  write(dir, files)
  if (id === 'list-binding') {
    await assert.rejects(analyze(dir), err => err.diagnostic?.code === recipe.expected)
    const loader = 'src/pages/blog.page.ts'
    write(dir, { [loader]: files[loader].replace(/\[\{ title: .*? \}\]/, '[]') })
    await analyze(dir)
    write(dir, { ...files, ...recipe.correction })
  }
  await analyze(dir)
  const routes = await buildSite(dir)
  const js = path => routes.find(route => route.path === path).jsBytes
  const client = path => read(join(dir, 'dist/client', path))
  const html = path => JSDOM.fragment(client(path + 'index.html'))
  function preview(path) {
    const { window } = new JSDOM(client(path + 'index.html'), {
      runScripts: 'outside-only', url: 'https://sample.test' + path,
    })
    t.after(() => window.close())
    return window
  }
  if (id === 'native-form') {
    assert.equal(js('/signup'), 0)
    await nativeForm(framework, dir, html)
  } else if (id === 'static-json') {
    assert.equal(routes.find(route => route.path === '/contact').mode, 'static')
    await contact(preview('/contact/'), files, dir)
  } else if (id === 'disclosure') {
    assert.equal(js('/'), 0)
    assert.ok(html('/').querySelector('details summary'))
    const window = preview('/menu/')
    const doc = window.document
    const button = doc.querySelector('button')
    const links = doc.querySelector('nav')
    assert.ok(button.hidden && !links.hidden)
    window.eval(doc.querySelector('script').textContent)
    button.click()
    assert.equal(button.getAttribute('aria-expanded'), 'true')
    assert.equal(links.hidden, false)
    links.querySelector('a').focus()
    doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    assert.ok(links.hidden)
    assert.equal(button.getAttribute('aria-expanded'), 'false')
    assert.equal(doc.activeElement, button)
  } else if (id === 'migration') {
    assert.ok(js('/') > 0)
    assert.equal(js('/notes'), 0)
    const home = html('/')
    assert.ok(home.querySelector('picture img[alt=""][width][height]'))
    assert.ok(home.querySelector('a[href="#main"]') && home.querySelector('main#main'))
    assert.ok(home.querySelector('link[rel=canonical][href="https://example.org/"]'))
  } else if (id === 'list-binding') {
    assert.equal(html('/blog/').querySelector('h2').textContent, 'Sow basil')
  } else if (id === 'static-loader') {
    assert.equal(js('/meetup'), 0)
    const doc = html('/meetup/')
    assert.equal(doc.querySelectorAll('article').length, 2)
    assert.equal(doc.querySelectorAll('strong').length, 1)
  } else if (id === 'checkbox') {
    assert.ok(html('/').querySelector('p[hidden]'))
  } else {
    const window = preview(id === 'counter' ? '/meetup/' : '/')
    const doc = window.document
    window.eval(client(doc.scripts[0].getAttribute('src')))
    doc.dispatchEvent(new window.Event('DOMContentLoaded'))
    const buttons = doc.querySelectorAll('button')
    if (id === 'counter') {
      buttons[0].click()
      buttons[2].click()
      buttons[1].click()
      assert.deepEqual([...doc.querySelectorAll('output')].map(el => el.textContent), ['0', '1'])
    } else {
      assert.equal(id, 'visibility')
      const warning = doc.querySelector('[data-show="drops < 0"]')
      assert.ok(warning.hidden)
      buttons[1].click()
      assert.equal(warning.hidden, false)
      buttons[2].click()
      assert.ok(warning.hidden)
    }
  }
}

for (const { version, revision } of indexes) {
  await test('Replay returned files with ' + version, async t => {
    const { dir, framework } = compiler(t, version, revision)
    const api = await load(join(framework, 'lib/build.js'))
    for (const { id } of examples[version].recipes) {
      const result = lookup('get_examples', { query: id, version, revision, limit: 1 })
      const recipe = result.results[0]
      assert.equal(recipe.id, id)
      t.diagnostic(id + ' · ' + Object.keys(recipe.files).length + ' files')
      await verify(t, framework, join(dir, recipe.setup.directory), recipe, api)
    }
  })
}
