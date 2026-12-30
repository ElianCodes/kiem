import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const [command, origin, site, mode] = process.argv.slice(2)
const { chromium } = createRequire(resolve(site, 'package.json'))('playwright')
const url = new URL(origin)
assert.equal(url.origin, origin)
assert.ok(['dev', 'preview'].includes(command))
if (mode === 'isolated') {
  await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(3000) }),
    error => error.cause?.code === 'ECONNREFUSED')
  console.log(command, 'refused a peer connection by default')
  process.exit(0)
}

// Compare the loader's URL with the address the browser actually used.
const location = await fetch(origin + '/where/?list=1')
assert.equal(location.status, 200)
assert.ok((await location.text()).includes('<p>' + origin + '/where/?list=1</p>'))
const refused = await new Promise((ok, fail) => {
  get(origin + '/signup/', { headers: { Host: 'wrong.invalid:' + url.port } }, res => {
    res.resume()
    ok(res.statusCode)
  }).on('error', fail)
})
assert.equal(refused, 403)
const post = await fetch(origin + '/signup/', {
  method: 'POST', headers: { Origin: 'https://other.invalid' }, redirect: 'manual',
  body: new URLSearchParams({ email: 'sam@example.org' }),
})
assert.equal(post.status, 403)

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const source = resolve(site, 'src/pages/signup.kiem')
const original = readFileSync(source, 'utf8')
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const connected = command === 'dev' ? new Promise(done => {
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.includes('"connected"')) done(socket.url())
    }))
  }) : undefined
  await page.goto(origin + '/signup/')
  await page.getByRole('heading', { name: 'Try the newsletter form' }).waitFor()
  if (connected) {
    // Wait for Vite's handshake before editing. A manual reload would mask an HMR failure.
    const socket = await Promise.race([connected, page.waitForTimeout(10000).then(() => null)])
    assert.ok(socket, 'No Vite connection from the browser')
    assert.equal(new URL(socket).host, url.host)
    writeFileSync(source, original.replace('Try the newsletter form', 'Sign up from the train'))
    await page.getByRole('heading', { name: 'Sign up from the train' }).waitFor()
  }
  await page.getByLabel('Email address').fill('sam@example.org')
  const response = page.waitForResponse(r => r.url() === origin + '/signup/' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Check address' }).tap()
  assert.equal((await response).status(), 303)
  await page.waitForURL(origin + '/thanks/')
  await page.getByRole('heading', { name: 'Address accepted' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(command, origin, browser.version(), 'passed URL, Host, Origin, touch and native form checks',
    connected ? 'with live reload' : 'on the built site')
} finally {
  await browser.close()
  if (command === 'dev') writeFileSync(source, original)
}
