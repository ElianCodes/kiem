// Fresh process per sample. Include the peak RSS of startup and framework imports.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const loader = `
  export const paths = () => Array.from({length: 30}, (_, i) => ({ id: String(i) }))
  export async function load({ params }) {
    let n = Number(params.id)
    if (process.env.KIEM_BENCH_TASK === 'wait')
      await new Promise(resolve => setTimeout(resolve, 100))
    else for (let i = 0; i < 7500000; i++) n = Math.imul(n ^ (n >>> 12), 16777619) + i | 0
    return { id: params.id, n }
  }
`

async function sample(renderConcurrency) {
  const { buildSite } = await import('../lib/build.js')
  const root = mkdtempSync(join(tmpdir(), 'kiem-render-'))
  try {
    const pages = join(root, 'src/pages')
    mkdirSync(pages, { recursive: true })
    writeFileSync(join(pages, '[id].kiem'), '<main><h1>{{ id }}</h1><p>{{ n }}</p></main>')
    writeFileSync(join(pages, '[id].page.ts'), loader)
    writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ renderConcurrency, site: 'https://bench.example' }))
    const cpuStart = process.cpuUsage()
    const start = performance.now()
    const reports = await buildSite(root)
    const ms = Math.round(performance.now() - start)
    const cpu = process.cpuUsage(cpuStart)
    const cpuMs = Math.round((cpu.user + cpu.system) / 1000)
    const peakKiB = process.resourceUsage().maxRSS
    assert.equal(reports.length, 30)
    const dist = join(root, 'dist')
    const hash = createHash('sha256')
    for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile()).map(f => relative(dist, join(f.parentPath, f.name)).split(sep).join('/')).sort()) {
      const bytes = readFileSync(join(dist, file))
      hash.update(file).update('\0' + bytes.length + '\0').update(bytes)
    }
    return { ms, cpuMs, peakKiB, hash: hash.digest('hex') }
  } finally {
    rmSync(root, { force: true, recursive: true })
  }
}

if (process.argv[2] === '--sample') console.log(JSON.stringify(await sample(Number(process.argv[3]))))
else {
  const count = Number(process.argv[2] ?? 3)
  assert.ok(Number.isInteger(count) && count > 0, 'Use a positive sample count')
  console.log(process.version, process.platform, process.arch, count, 'samples per setting')
  for (const task of ['wait', 'cpu']) {
    const rows = { 1: [], 4: [] }
    let hash
    for (let i = 0; i < count; i++) for (const limit of (i % 2 ? [4, 1] : [1, 4])) {
      const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--sample', String(limit)], {
        encoding: 'utf8', env: { ...process.env, KIEM_BENCH_TASK: task }, timeout: 120000,
      })
      assert.ifError(result.error)
      assert.equal(result.status, 0, result.stderr)
      const row = JSON.parse(result.stdout)
      hash ??= row.hash
      assert.equal(row.hash, hash, 'Expected byte-identical complete dist directories')
      rows[limit].push(row)
      console.log(task, limit, row.ms, 'ms', row.cpuMs, 'CPU ms', row.peakKiB, 'KiB')
    }
    for (const [limit, samples] of Object.entries(rows)) {
      function median(key) {
        const sorted = samples.map(r => r[key]).sort((a, b) => a - b)
        return (sorted[Math.floor((count - 1) / 2)] + sorted[Math.floor(count / 2)]) / 2
      }
      console.log(task, limit, 'median', median('ms'), 'ms', median('cpuMs'), 'CPU ms', median('peakKiB'), 'KiB', hash)
    }
  }
}
