import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { deepStrictEqual, ok } from 'node:assert/strict'
import { compilerBuild } from '../src/validate.js'
import releases from '../../../scripts/docs/releases.json' with { type: 'json' }

const read = file => readFileSync(file, 'utf8')
const sha = value => createHash('sha256').update(value).digest('hex')

export function checkTarget(config) {
  deepStrictEqual(config, {
    name: 'kiem-docs-mcp', main: 'src/worker.js', compatibility_date: '2026-12-01',
    workers_dev: false, preview_urls: false, observability: { enabled: false },
    routes: [{ pattern: 'mcp.kiem.build', custom_domain: true }],
    ratelimits: [{ name: 'DOCS_LIMIT', namespace_id: '23090', simple: { limit: 120, period: 60 } }],
  })
}

export function checkRevision(expected, current) {
  ok(/^[0-9a-f]{40}$/.test(expected) && expected === current, 'Superseded or invalid revision')
}

export async function published(version, get) {
  const tag = 'v' + version
  const release = await get('https://api.github.com/repos/Kiemlabs/kiem/releases/tags/' + tag)
  ok(release.tag_name === tag && release.draft === false && release.published_at, 'Unpublished ' + tag)
  for (const name of ['@kiemlabs/kiem', 'create-kiem']) {
    const pkg = await get('https://registry.npmjs.org/' + name.replace('/', '%2F') + '/' + version)
    ok(pkg.name === name && pkg.version === version && pkg.dist?.integrity, 'Missing package ' + name)
  }
}

export function pack(revision) {
  const config = JSON.parse(read('wrangler.jsonc'))
  checkTarget(config)
  const worker = read('dist/worker.js')
  const pkg = JSON.parse(read('node_modules/kiem-snippet/package.json'))
  ok(pkg.name === '@kiemlabs/kiem' && pkg.version === compilerBuild.version, 'Compiler version mismatch')
  ok(worker.includes(compilerBuild.revision), 'Bundle missing the pinned compiler revision')
  const indexes = JSON.parse(read('src/indexes.json'))
  checkRevision(revision, indexes.find(i => i.version === 'main').revision)
  deepStrictEqual(indexes.map(i => i.version).sort(), [...Object.keys(releases), 'main'].sort())
  for (const index of indexes) {
    if (index.version !== 'main') {
      const pin = releases[index.version]
      checkRevision(pin.revision, index.revision)
      deepStrictEqual(sha(JSON.stringify(index) + '\n'), pin.sha256)
    }
    ok(worker.includes(index.revision), 'Bundle missing ' + index.version)
  }
  mkdirSync('dist/ready', { recursive: true })
  const target = JSON.stringify({ ...config, main: 'worker.js', no_bundle: true }) + '\n'
  writeFileSync('dist/ready/wrangler.jsonc', target)
  writeFileSync('dist/ready/worker.js', worker)
  writeFileSync('dist/ready/revision', revision + '\n')
  console.log(sha(target + worker))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  if (process.argv[2] === 'verify') {
    for (const version of Object.keys(releases)) await published(version, async url => {
      const headers = url.startsWith('https://api.github.com/') && process.env.GH_TOKEN
        ? { Authorization: 'Bearer ' + process.env.GH_TOKEN } : {}
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000), redirect: 'error' })
      if (!response.ok) throw Error('Publication check failed ' + url + ' ' + response.status)
      return response.json()
    })
  } else console.log('Prepared ' + revision)
  pack(revision)
}
