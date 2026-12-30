import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const load = (work, file) => JSON.parse(readFileSync(join(work, file), 'utf8'))
function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return +((sorted[middle] + sorted[values.length - 1 - middle]) / 2).toFixed(2)
}
const work = process.argv[2]
for (const path of process.argv.slice(2)) {
  const { node, reports } = load(path, 'comparison.json')
  console.log('Node', node, '· milliseconds')
  for (const { version, milliseconds } of reports) {
    console.log(version, Object.fromEntries(Object.entries(milliseconds).map(([name, values]) => [name, median(values)])))
  }
}
const { chromium, playwright, samples } = load(work, 'browser.json')
console.log('Chromium', chromium, '· Playwright', playwright)
for (const group of Object.values(Object.groupBy(samples, s => [s.label, s.width, s.cache].join('/')))) {
  const { label, width, cache, requests, bytes } = group[0]
  console.log(label, width, cache, {
    requests: requests.length, bytes, lcpMs: median(group.map(s => s.lcp)), cls: Math.max(...group.map(s => s.cls)),
    submitMs: median(group.flatMap(s => s.submits.map(event => event.dispatchMs))),
    twoFramesMs: median(group.flatMap(s => s.submits.map(event => event.twoFramesMs))),
    longTasks: group.flatMap(s => s.longTasks).length,
  })
}
const { axe, audits } = load(work, 'accessibility.json')
console.log('axe-core', axe, '· scans', audits.length, '· violations', audits.flatMap(a => a.violations).length)
console.log('Review incomplete rules:', [...new Set(audits.flatMap(a => a.incomplete.map(rule => rule.id)))])
