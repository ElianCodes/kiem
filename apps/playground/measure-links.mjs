// Compare the previous UTF-8 envelope with the production encoder and issue form.
// The URLs are local strings. No requests, clipboard writes or form submissions.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { examples } from './browser/examples.js'
import { reproduction } from './browser/report.js'
import { decodeShare, sourceBytes } from './browser/share.js'

const origin = 'https://play.kiem.build/'
const form = 'https://github.com/Kiemlabs/kiem/issues/new?template=01-bug.yml'
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).version
const steps = 'Open Data & CSS 🌱'
const tiny = { template: '<hr>', data: '{}', css: '' }
const { template, data, css } = examples[0]
const unicode = { template: '<p>{{ title }}</p>', data: '', css: '' }
// Distinct characters avoid an unrealistically compressible run of the same emoji.
const title = Array.from({ length: 13323 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('')
unicode.data = JSON.stringify({ title })
assert.equal(sourceBytes(unicode), 39999)

const fixtures = {
  'Tiny template': tiny,
  'Water a seedling': { template, data, css },
  'Repeated CSS': { ...tiny, css: '.leaf { color: teal; padding: 1rem; }\n'.repeat(500) },
  'Unicode data': unicode,
}

// Measure even the drafts that the actual UI refuses to open automatically.
const base = reproduction(form, version, tiny, undefined, steps).href
function github(link) {
  const url = new URL(base)
  url.searchParams.set('playground', link)
  return url.href
}
console.log('Compiler', version, '· Steps', steps)
console.table(Object.entries(fixtures).map(([name, project]) => {
  const before = origin + '#code=1.' + Buffer.from(JSON.stringify(project)).toString('base64url')
  const { link, href } = reproduction(form, version, project, undefined, steps)
  assert.deepEqual(decodeShare(new URL(link).hash), project)
  assert.deepEqual(decodeShare(new URL(before).hash), project)
  assert.ok(link.length <= before.length)
  if (href) assert.equal(github(link), href)
  return {
    name, sourceBytes: sourceBytes(project), format: new URL(link).hash[6],
    oldLink: before.length, newLink: link.length, oldGitHub: github(before).length,
    newGitHub: github(link).length, prefill: !!href,
  }
}))
