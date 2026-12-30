// Open the exact single-file preview. Its :target routing must also work
// when the browser is offline and scripts are disabled.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { chromium } = createRequire(new URL('./tools/package.json', import.meta.url))('playwright')
const url = new URL('../../../site/dist/preview.html', import.meta.url).href
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
try {
  for (const javaScriptEnabled of [false, true]) {
    const page = await browser.newPage({ javaScriptEnabled, offline: true })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url)
    assert.equal(await page.locator('.doc-search').evaluate(el => el.hidden), !javaScriptEnabled)
    const panels = await page.locator('main > [data-page]').evaluateAll(nodes => nodes.map(node => node.id))
    assert.ok(panels.includes('main') && panels.includes('docs') && panels.includes('guide'))
    const visits = [
      ['', 'main'], ...panels.map(id => ['#' + id, id]),
      ['#docs-state-model', 'docs-state'], ['#pass', 'examples'], ['#scroll-fold', 'motion'],
      ['#why', 'guide'], ['#main', 'main'],
    ]
    for (const [hash, expected] of visits) {
      if (hash) await page.goto(url + hash)
      const visible = await page.evaluate(() => ['main > [data-page]', '.skip', '.masthead nav', '.footer'].map(selector =>
        [...document.querySelectorAll(selector)].filter(el => getComputedStyle(el).display !== 'none')
          .map(el => el.dataset.page)))
      for (const group of visible) assert.deepEqual(group, [expected], hash || 'initial page')
    }
    assert.deepEqual(errors, [])
    console.log('Chromium', browser.version(), visits.length, 'offline visits with JavaScript', javaScriptEnabled)
    await page.close()
  }
} finally {
  await browser.close()
}
