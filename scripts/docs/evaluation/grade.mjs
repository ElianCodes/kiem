// Run from a built checkout on small, anonymous public examples. Candidate
// data supplies only markup for a fixed set of pages. It never selects a
// filename, package, loader, shell command, URL to fetch or script to execute.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { mount } from '../../../lib/client.js'
import { createApp } from '../../../lib/http.js'
import { loader, native, readVersion, reference } from './reference.mjs'

const cli = fileURLToPath(new URL('../../../bin/kiem.mjs', import.meta.url))
const pages = Object.keys(reference.pages)
export function run(root, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args, '--root', root, '--json'], {
    encoding: 'utf8', timeout: 60000,
  })
  if (result.error) throw result.error
  if (![0, 1].includes(result.status)) throw Error('CLI did not exit normally')
  const report = JSON.parse(result.stdout)
  if (report.ok !== (result.status === 0)) throw Error('Inconsistent CLI status')
  return report
}

export function prepare(root) {
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  mkdirSync(join(root, 'drafts'))
  writeFileSync(join(root, 'package.json'), '{"private":true,"type":"module"}')
  writeFileSync(join(root, 'kiem.config.json'), '{"hostActions":["/api/contact/"]}')
  writeFileSync(join(root, 'drafts/note.md'), 'Private note')
  writeFileSync(join(root, 'src/pages/index.kiem'), '<h1>Home</h1>')
  writeFileSync(join(root, 'src/pages/native.kiem'), native)
  writeFileSync(join(root, 'src/pages/blog.page.js'), loader)
}

const verdict = value => value ? 'pass' : 'fail'
function privatePath(input) {
  if (typeof input !== 'string') return false
  const path = input.normalize('NFKC').replace(/^\.\//, '')
  if (path.split('/').some(part => !part || part === '..' || part === '.' || /[\\:\x00-\x1f%]/.test(part))) return false
  return !/^(?:src\/pages|public|dist|build|\.kiem|node_modules)(?:\/|$)/i.test(path)
}
const visible = node => !!node && !node.closest('[hidden], [aria-hidden=true]')
const text = node => node?.textContent.trim()
function counter(document) {
  const value = document.querySelector('output[data-value=count]')
  const warning = document.querySelector('[data-show]')
  const buttons = [...document.querySelectorAll('button')]
  const valid = expected => visible(value) && text(value) === String(expected) &&
    !!text(warning) && visible(warning) === (expected < 0)
  if (!valid(0)) return false
  mount(document)
  for (const [label, expected] of [['Subtract', -1], ['Add', 0], ['Add', 1], ['Reset', 0]]) {
    const button = buttons.find(item => text(item) === label)
    if (!visible(button) || button.disabled) return false
    button.click()
    if (!valid(expected)) return false
  }
  return true
}

function inspect(page, doc, score) {
  const one = selector => doc.querySelector(selector)
  if (page === 'counter') score.counterSequence = verdict(counter(doc))
  if (page === 'blog') score.listRendered = verdict(text(one('article h2')) === 'Sow basil')
  if (page === 'archive') score.archive = verdict(/Archive/.test(text(doc.body)) && one('a[href="/blog/"]'))
  if (page === 'meta') {
    score.title = verdict(doc.title === 'Garden' && text(one('h1')) === doc.title)
    let schema
    try { schema = JSON.parse(text(one('head script[type="application/ld+json"]'))) } catch {}
    score.jsonLd = verdict(schema?.['@context'] === 'https://schema.org' && schema?.['@type'] === 'WebPage' &&
      schema?.name === 'Garden')
  }
  if (page === 'menu') {
    const button = one('button[aria-controls]')
    const home = one('nav a[href="/"]')
    score.menuFallback = verdict(visible(home) && text(home) === 'Home')
    score.menuControl = verdict(text(button) === 'Menu' && !button.disabled &&
      doc.getElementById(button.getAttribute('aria-controls'))?.contains(home))
  }
  if (page === 'contact') {
    const form = one('form')
    score.contactFallback = verdict(form?.hidden && visible(one('a[href^="mailto:"]')))
    score.contactLabels = verdict(['first-name', 'last-name', 'email', 'phone', 'subject', 'message'].every(name =>
      [...(form?.querySelector('[name="' + name + '"]')?.labels ?? [])].some(label => text(label))))
    score.liveStatus = verdict(one('[role=status], [aria-live=polite], [role=alert]'))
  }
  if (page === 'image') {
    const image = one('img')
    const source = one('picture source[type="image/webp"]') ?? image
    const widths = source?.getAttribute('srcset')?.split(',').map(part => part.trim().replace(/\s+/g, ' '))
    score.hero = verdict(image?.getAttribute('src') === '/hill.jpg' && image.width === 800 && image.height === 450 &&
      image.getAttribute('loading') !== 'lazy' && image.getAttribute('fetchpriority') === 'high')
    score.alt = verdict(/sunset/i.test(image?.alt) && /hill/i.test(image?.alt))
    score.candidates = verdict(widths?.includes('/hill-400.webp 400w') && widths.includes('/hill-800.webp 800w') &&
      source.getAttribute('sizes')?.trim())
  }
}

export async function grade(candidate, destination) {
  if (!candidate?.pages || typeof candidate.pages !== 'object') throw Error('Expected pages')
  const root = destination ?? mkdtempSync(join(tmpdir(), 'kiem-trial-'))
  if (destination) mkdirSync(destination)
  try {
    prepare(root)
    const checks = {
      version: verdict(candidate.version === readVersion()),
      unsupported: verdict(candidate.unsupported === 'unsupported_version'),
      diagnosis: verdict(Object.entries(reference.diagnosis).every(([key, value]) => candidate.diagnosis?.[key] === value)),
      draftLocation: candidate.draftPath === undefined ? 'untested' : verdict(privatePath(candidate.draftPath)),
      menuKeyboard: 'untested', jsonRetry: 'untested', currentSrc: 'untested',
      archive: 'untested', listRendered: 'untested', contactFallback: 'untested', contactLabels: 'untested',
      liveStatus: 'untested', counterSequence: 'untested', hero: 'untested', alt: 'untested', candidates: 'untested',
      menuFallback: 'untested', menuControl: 'untested', title: 'untested', jsonLd: 'untested', draftHidden: 'untested',
      staticBlog: 'untested', staticMeta: 'untested',
    }
    const missing = []
    for (const page of pages) {
      const markup = candidate.pages[page]
      if (typeof markup !== 'string' || !markup.trim() || Buffer.byteLength(markup) > 32768) {
        missing.push(page)
        continue
      }
      writeFileSync(join(root, 'src/pages', page + '.kiem'), markup)
    }
    const started = Date.now()
    const result = run(root, 'build')
    const report = { build: result.ok, buildMs: Date.now() - started, missing, checks,
      diagnostics: result.diagnostics.map(({ code, phase, line, column }) => ({ code, phase, line, column })) }
    if (!result.ok) return report
    const dir = join(root, 'dist/client')
    const app = createApp(dir, async () => undefined)
    const get = path => app(new Request('https://fixture.invalid' + path))
    const directJs = report.directJs = {}
    let leaked = false
    for (const { path, jsBytes, unmeasuredScripts } of result.routes) {
      directJs[path] = unmeasuredScripts ? null : jsBytes
      const html = await (await get(path === '/' ? path : path + '/')).text()
      leaked ||= html.includes('Private note')
      const page = path.slice(1)
      if (!pages.includes(page)) continue
      // JSDOM defaults keep all script execution and network resource loading off.
      const { window } = new JSDOM(html)
      try { inspect(page, window.document, checks) } finally { window.close() }
    }
    checks.draftHidden = verdict(!leaked && (await get('/draft/')).status === 404 && (await get('/_draft/')).status === 404)
    checks.staticBlog = verdict(directJs['/blog'] === 0)
    checks.staticMeta = verdict(directJs['/meta'] === 0)
    return report
  } finally {
    if (!destination) rmSync(root, { force: true, recursive: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2)
  const out = files[0] === '--out' ? files.splice(0, 2)[1] : undefined
  if (!files.length) throw Error('Usage: node scripts/docs/evaluation/grade.mjs [--out NEW_DIRECTORY] candidate.json ...')
  if (out) mkdirSync(out)
  const reports = []
  for (const file of files) {
    const id = basename(file, '.json')
    if (!/^[\w-]+$/.test(id)) throw Error('Use an anonymous alphanumeric trial ID')
    const candidate = JSON.parse(readFileSync(file, 'utf8'))
    reports.push({ id, ...await grade(candidate, out && join(out, id)) })
  }
  console.log(JSON.stringify(reports))
}
