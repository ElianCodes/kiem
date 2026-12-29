// Fixed, read-only migration fixture from the portable redirects RFC.
// Network access requires an explicit --origin. Never request a Location.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const tags = ['web development', 'open source', 'react native', 'open web',
  'github actions', 'google cloud', 'static hosting', 'google fonts']
const pages = tags.map(tag => ({
  from: '/blog/tags/' + encodeURIComponent(tag), to: '/blog/tags/' + tag.replaceAll(' ', '-'), status: 301,
}))
const feed = { from: '/rss.xml', to: '/blog.xml', status: 301 }
const extras = [
  { from: '/legacy/a(b).v1', to: '/docs/start/', status: 302 },
  { from: '/caf%C3%A9', to: '/docs/start/', status: 302 },
  { from: '/a%2Bb', to: '/docs/start/', status: 302 },
]

export const targets = {
  node: 'Node server', cloudflare: 'Cloudflare static assets',
  netlify: 'Netlify _redirects and reviewed TOML', vercel: 'Vercel Build Output API v3',
}

// These hosts need independent HTTP configuration. A 404 page or a
// successful HTML response with a refresh tag is never a redirect.
export const handoffs = {
  firebase: 'Configure and verify Hosting redirects in firebase.json.',
  cloudfront: 'Review viewer request rules and cache behavior.',
  nginx: 'Configure exact location blocks and preserve the query string.',
  apache: 'Configure exact redirect rules in the active virtual host.',
  files: 'Choose a host that can return HTTP redirects.',
}

export async function buildFixture(root, target) {
  if (!Object.hasOwn(targets, target)) throw Error('Unsupported executor')
  mkdirSync(root) // Never merge or overwrite a project.
  const write = (file, content) => {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, { flag: 'wx' })
  }
  for (const { to } of pages) write('src/pages' + to + '.kiem', '<h1>' + to + '</h1>')
  write('src/pages/index.kiem', '<h1>Migration fixture</h1>')
  write('src/pages/docs/start.kiem', '<h1>Start here</h1>')
  write('src/pages/404.kiem', '<h1>Missing fixture page</h1>')
  write('public/blog.xml', '<feed/>')
  write('public/icons/mark.bin', Buffer.from([0, 255, 13, 10]))
  const netlify = target === 'netlify'
  if (netlify) {
    // Whitespace cannot be emitted safely in _redirects. This explicit,
    // disposable native config is part of the fixture, never an adapter write.
    const rules = pages.map(({ from, to }) =>
      '[[redirects]]\nfrom = "' + decodeURIComponent(from) + '"\nto = "' + to + '"\nstatus = 301\n')
    write('netlify.toml', '[build]\npublish = "dist/client"\n\n' + rules.join('\n'))
  }
  write('kiem.config.json', JSON.stringify({
    [target]: true, ...(target === 'cloudflare' && { trailingSlash: 'never' }),
    redirects: [...(netlify ? [] : pages), feed, ...(target === 'cloudflare' ? [] : extras)],
  }, null, 2) + '\n')
  const { buildSite } = await import('../lib/build.js')
  await buildSite(root)
}

export function migrationChecks() {
  const cases = []
  for (const method of ['GET', 'HEAD']) {
    for (const query of ['', '?a=one&a=two&empty=&escaped=%2B&utm_source=old']) {
      for (const { from, to } of pages) {
        cases.push({ method, query, path: from, to }, { method, query, path: from + '/', to })
      }
      cases.push({ method, query, path: feed.from, to: feed.to })
      for (const { to } of [...pages, feed]) cases.push({ method, query, path: to })
    }
  }
  return cases
}

function bareOrigin(value) {
  const url = new URL(value)
  if (url.href !== url.origin + '/' || !/^https?:\/\/[^\s@/?#\\]+\/?$/i.test(value))
    throw Error('Use a bare HTTP(S) origin without credentials')
  return url.origin
}

export async function probe({ target, origin, revision = 'unknown' }, request = fetch) {
  if (!/^(?:[\da-f]{7,64}|unknown)$/i.test(revision)) throw Error('Invalid revision')
  if (Object.hasOwn(handoffs, target))
    return { target, revision, executor: 'unsupported', evidence: 'No HTTP checks', fix: handoffs[target] }
  if (!Object.hasOwn(targets, target)) throw Error('Unsupported target')
  const base = bareOrigin(origin)
  const checks = migrationChecks()
  const failures = []
  // Never echo raw URL, Location, query values or fetch errors.
  async function check({ method, query, path, to }) {
    const url = base + path + query
    const fail = (why, fix) => failures.push({ method, path, query: !!query, stage: to ? 'move' : 'destination', why, fix })
    let response
    try {
      response = await request(url, {
        method, redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(10000),
      })
      if (response.status !== (to ? 301 : 200))
        return fail('HTTP ' + response.status, to ? 'Check redirect priority and path encoding.' : 'Serve the destination directly.')
      if (method === 'HEAD' && response.body) return fail('Unexpected body', 'Return headers only for HEAD.')
      if (to) {
        const location = response.headers.get('location')
        if (!location || !URL.canParse(location, url) || new URL(location, url).href !== base + to + query)
          fail('Unexpected Location', 'Check the destination, slash policy and query forwarding.')
      }
    } catch {
      fail('Request failed', 'Check the specified preview origin and timeout.')
    } finally {
      await response?.body?.cancel().catch(() => {})
    }
  }
  for (let i = 0; i < checks.length; i += 4) await Promise.all(checks.slice(i, i + 4).map(check))
  return { target, executor: targets[target], revision, evidence: 'HTTP responses at supplied origin',
    origin: base, total: checks.length, passed: checks.length - failures.length, failures }
}

async function main() {
  const string = { type: 'string' }
  const { values } = parseArgs({ options: {
    target: string, fixture: string, origin: string, revision: string, json: { type: 'boolean' },
  } })
  const { target, fixture, origin } = values
  if (!!fixture === !!origin) throw Error()
  if (fixture) {
    await buildFixture(resolve(fixture), target)
    console.log('Built ' + targets[target] + ' fixture locally. No HTTP checks or deployment.')
    return
  }
  const report = await probe(values)
  if (values.json) console.log(JSON.stringify(report, null, 2))
  else if (report.fix) console.log(report.target, report.executor, report.evidence, report.fix)
  else {
    console.log(report.target + ' · ' + report.executor + ' · ' + report.revision + ' · ' + report.evidence)
    for (const f of report.failures)
      console.log(f.method, f.path, f.query ? '(query)' : '', f.stage, f.why, f.fix)
    console.log(report.passed + '/' + report.total + ' checks passed')
  }
  if (report.fix || report.failures.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => {
    console.error('Use --target node|cloudflare|netlify|vercel with --fixture <new directory> after npm run build, or --origin <bare HTTP(S) origin> [--revision <commit>] [--json].')
    process.exitCode = 1
  })
