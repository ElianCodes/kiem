import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'

const require = createRequire(new URL('./tools/package.json', import.meta.url))
const axe = require('axe-core')
const { chromium } = require('playwright')
const work = resolve(process.argv[2])
const { reports } = JSON.parse(readFileSync(join(work, 'comparison.json')))
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' }
const network = { offline: false, latency: 20, downloadThroughput: 2000000, uploadThroughput: 1000000 }
const viewports = [{ width: 390, height: 844 }, { width: 1366, height: 768 }]
const samples = []
const requests = []
const resources = new Map()
for (const { label, files } of reports) {
  for (const file of files) {
    const path = '/' + label + '/' + file.replace(/index\.html$/, '')
    resources.set(path, { file, body: readFileSync(join(work, label, file)) })
  }
}

// Serve both versions on separate origins. Bare paths in each document stay unchanged.
function serve(label) {
  return createServer((req, res) => {
    const resource = resources.get('/' + label + req.url)
    if (!resource || req.method !== 'GET') return res.writeHead(404).end()
    requests.push(req.url)
    const { file, body } = resource
    res.writeHead(200, {
      'Content-Type': types[extname(file)], 'Content-Length': body.length,
      'Cache-Control': file.endsWith('.html') ? 'no-store' : 'public, max-age=3600, immutable',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; form-action 'none'",
    })
    res.end(body)
  })
}

// Runs before the document parses. Keep session-window CLS and raw interaction
// evidence separate. A scripted keypress is not a field INP measurement.
function observe() {
  const values = window.lab = { lcp: null, cls: 0, events: [], longTasks: [], submits: [] }
  let first = 0, previous = 0, sum = 0
  function watch(type, record, options = {}) {
    new PerformanceObserver(list => list.getEntries().forEach(record)).observe({ type, buffered: true, ...options })
  }
  watch('largest-contentful-paint', e => { values.lcp = e.startTime })
  watch('layout-shift', e => {
    if (e.hadRecentInput) return
    if (!sum || e.startTime - previous >= 1000 || e.startTime - first >= 5000) {
      first = e.startTime
      sum = 0
    }
    previous = e.startTime
    sum += e.value
    values.cls = Math.max(values.cls, sum)
  })
  watch('event', e => {
    if (e.interactionId) values.events.push([e.name, e.startTime, e.duration, e.processingEnd - e.processingStart])
  }, { durationThreshold: 16 })
  watch('longtask', e => values.longTasks.push([e.startTime, e.duration]))
  addEventListener('submit', () => {
    const start = performance.now()
    const sample = { start }
    values.submits.push(sample)
    requestAnimationFrame(() => requestAnimationFrame(() => { sample.twoFramesMs = performance.now() - start }))
  }, true)
  addEventListener('submit', () => {
    const sample = values.submits.at(-1)
    sample.dispatchMs = performance.now() - sample.start
  })
}

// A bounded structural scan of this fixture, not a WCAG conformance claim.
function scan() {
  const errors = []
  const all = selector => [...document.querySelectorAll(selector)]
  if (!document.documentElement.lang || !document.title) errors.push('language or title')
  if (all('h1').length !== 1 || all('main').length !== 1) errors.push('heading or main')
  const ids = all('[id]').map(element => element.id)
  if (new Set(ids).size !== ids.length) errors.push('duplicate id')
  for (const element of all('button, a')) if (!element.innerText.trim()) errors.push('empty name')
  for (const element of all('img')) if (!element.alt) errors.push('missing alt')
  for (const element of all('input')) if (!element.labels.length) errors.push('missing label')
  for (const element of all('[aria-describedby]')) {
    if (!ids.includes(element.getAttribute('aria-describedby'))) errors.push('invalid description')
  }
  if (document.documentElement.scrollWidth > innerWidth) errors.push('horizontal overflow')
  return errors
}

async function interact(page, audit) {
  const press = key => page.keyboard.press(key)
  async function focused(id) {
    await page.waitForFunction(selector => document.activeElement.matches(selector), id)
    assert.ok(await page.evaluate(() => {
      const css = getComputedStyle(document.activeElement)
      return css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) >= 2
    }))
  }
  await press('Tab')
  await focused('.skip')
  await press('Enter')
  await focused('#main')
  await press('Tab')
  await focused('#email')
  await press('Tab')
  await focused('button[type=submit]')
  await press('Enter')
  await focused('#email')
  assert.equal(await page.locator('#email').getAttribute('aria-invalid'), 'true')
  const error = 'Enter a complete email address.'
  assert.equal(await page.locator('#error').innerText(), error)
  assert.equal(await page.locator('#error').getAttribute('aria-live'), 'polite')
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.equal(await page.locator('#email').getAttribute('aria-errormessage'), 'error')
  assert.equal(await page.locator('#email').evaluate(el => el.ariaErrorMessageElements[0].textContent), error)
  assert.equal(await page.getByRole('textbox', { name: 'Reply email' }).count(), 1)
  await page.waitForFunction(() => window.lab.submits[0]?.twoFramesMs)
  if (audit) await audit('error')
  await page.keyboard.type('reader@example.test')
  await press('Tab')
  await press('Enter')
  await page.waitForFunction(() => window.lab.submits[1]?.twoFramesMs)
  assert.equal(await page.locator('#error').innerText(), '')
  assert.equal(await page.getByRole('status').innerText(), 'Address checked.')
  assert.equal(await page.locator('#email').getAttribute('aria-invalid'), 'false')
  await focused('button[type=submit]')
  assert.deepEqual(await page.evaluate(scan), [])
  if (audit) await audit('recovered')
}

async function measure(browser, origin, label, viewport, run) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'en-US',
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const failures = []
    page.on('pageerror', error => failures.push(error.message))
    page.on('response', response => {
      if (!response.ok() || new URL(response.url()).origin !== origin) failures.push(response.url())
    })
    const session = await context.newCDPSession(page)
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions', network)
    await page.addInitScript(observe)
    for (const cache of ['cold', 'warm']) {
      const start = requests.length
      await page.goto(origin + '/contact/')
      await page.waitForFunction(() => window.lab.lcp !== null)
      await page.waitForTimeout(150)
      assert.deepEqual(await page.evaluate(scan), [])
      const width = viewport.width
      const variant = width === 390 ? 400 : 800
      assert.equal(await page.locator('img').evaluate(img => img.currentSrc), origin + '/coast-' + variant + '.svg')
      await interact(page)
      const result = await page.evaluate(() => {
        const bytes = { html: 0, css: 0, js: 0, fonts: 0, images: 0 }
        const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
        for (const entry of entries) {
          const key = entry.entryType === 'navigation' ? 'html' : entry.name.endsWith('.css') ? 'css'
            : entry.name.endsWith('.js') ? 'js' : /\.woff2?$/.test(entry.name) ? 'fonts' : 'images'
          bytes[key] += entry.transferSize
        }
        return { ...window.lab, bytes }
      })
      const hits = requests.slice(start)
      assert.equal(hits.length, cache === 'cold' ? 5 : 1, JSON.stringify(hits))
      assert.ok(result.submits.every(sample => Number.isFinite(sample.dispatchMs)))
      samples.push({ run, label, width, cache, requests: hits, ...result })
      console.error(label, width, cache, run, 'LCP', result.lcp)
      await page.goto('about:blank')
    }
    assert.deepEqual(failures, [])
  } finally { await context.close() }
}

// Keep axe and screenshots out of timed navigations, including the warm cache.
const audits = []
async function accessibility(browser, origin, label, viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'en-US' })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const failures = []
    page.on('pageerror', error => failures.push(error.message))
    await page.addInitScript(observe)
    await page.addInitScript({ content: axe.source })
    async function audit(state) {
      assert.deepEqual(await page.evaluate(scan), [])
      const result = await page.evaluate(async () => {
        const { passes, violations, incomplete } = await window.axe.run(document)
        const details = ({ id, impact, helpUrl, nodes }) => ({
          id, impact, helpUrl, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
        })
        return { passes: passes.map(p => p.id), violations: violations.map(details), incomplete: incomplete.map(details) }
      })
      const tree = await page.locator('body').ariaSnapshot()
      const path = new URL(page.url()).pathname
      audits.push({ label, viewport, path, state, tree, ...result })
      console.error(label, viewport.width, path, state, 'violations', result.violations.map(v => v.id), 'review', result.incomplete.map(v => v.id))
      if (label === 'candidate' && viewport.width === 320 && ['error', 'recovered'].includes(state)) {
        const file = state === 'error' ? 'focus-error.png' : 'reflow.png'
        await page.screenshot({ path: join(work, file), fullPage: true })
      }
    }
    await page.goto(origin + '/contact/')
    await audit('initial')
    await interact(page, audit)
    await page.keyboard.press('Tab')
    assert.ok(await page.locator('#theme').evaluate(element => element.matches(':focus-visible')))
    await page.keyboard.press('Space')
    assert.equal(await page.locator('#theme').getAttribute('aria-pressed'), 'true')
    await audit('dark')
    await page.goto(origin + '/')
    assert.equal(await page.locator('#theme').getAttribute('aria-pressed'), 'true')
    await audit('dark')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    assert.ok(await page.locator('#theme').evaluate(element => element.matches(':focus-visible')))
    await page.keyboard.press('Space')
    assert.equal(await page.locator('#theme').getAttribute('aria-pressed'), 'false')
    await audit('light')
    await page.goto(origin + '/archive/')
    await audit('initial')
    assert.deepEqual(failures, [])
  } finally { await context.close() }
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const servers = new Map()
try {
  for (const { label } of reports) {
    const server = serve(label).listen(0, '127.0.0.1')
    servers.set(label, server)
    await once(server, 'listening')
  }
  for (let run = 1; run <= 4; run++) {
    for (const viewport of viewports) {
      for (const { label } of run % 2 ? reports : reports.toReversed()) {
        const origin = 'http://127.0.0.1:' + servers.get(label).address().port
        await measure(browser, origin, label, viewport, run)
      }
    }
  }
  const playwright = require('playwright/package.json').version
  const report = { chromium: browser.version(), playwright, network, viewports, samples }
  writeFileSync(join(work, 'browser.json'), JSON.stringify(report, null, 2))
  console.log(join(work, 'browser.json'))
  for (const viewport of [{ width: 320, height: 700 }, viewports[1]]) {
    for (const { label } of reports) {
      const origin = 'http://127.0.0.1:' + servers.get(label).address().port
      await accessibility(browser, origin, label, viewport)
    }
  }
  writeFileSync(join(work, 'accessibility.json'), JSON.stringify({ axe: axe.version, audits }, null, 2))
  assert.deepEqual(audits.flatMap(audit => audit.violations), [], 'Review violations in accessibility.json.')
  const trees = side => audits.filter(a => a.label === side).map(({ path, state, tree }) => ({ path, state, tree }))
  assert.deepEqual(trees('candidate'), trees('baseline'))
} finally {
  for (const server of servers.values()) server.close()
  await browser.close()
}
