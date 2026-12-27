import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import { buildSite } from '../lib/build.js'

const count = 500
const root = await mkdtemp(join(tmpdir(), 'kiem-bench-'))
const pages = join(root, 'src/pages')
const node = join(root, 'node-app')
const percentile = (values, n) => values.toSorted((a, b) => a - b)[Math.ceil((values.length * n) / 100) - 1]
try {
  await mkdir(pages, { recursive: true })
  await writeFile(join(pages, '[slug].kiem'), '<main><h1>{{ title }}</h1><p>Made with Kiem.</p></main>')
  await writeFile(
    join(pages, '[slug].page.ts'),
    `
    export function paths() {
      return Array.from({length: ${count}}, (_, i) => ({slug: 'post-' + i}))
    }
    export function load({ params }: { params: { slug: string } }) {
      return { title: params.slug }
    }`,
  )
  await buildSite(root)
  const builds = []
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    const reports = await buildSite(root)
    builds.push(Math.round(performance.now() - start))
    assert.equal(reports.length, count)
    assert.ok(reports.every((route) => route.jsBytes === 0))
  }

  await cp(new URL('../examples/node/src/', import.meta.url), join(node, 'src'), { recursive: true })
  await writeFile(join(node, 'kiem.config.json'), '{"node":true}')
  await buildSite(node)
  const { handler } = await import(pathToFileURL(join(node, 'dist/server/entry.mjs')).href)
  const samples = []
  for (let i = 0; i < 1100; i++) {
    const req = new Request('https://bench.test/hello?name=Eli' + i)
    const start = performance.now()
    const response = await handler(req)
    const body = await response.text()
    const elapsed = (performance.now() - start) * 1000
    assert.equal(response.status, 200)
    assert.ok(body.includes('Hello, Eli' + i + '!'))
    if (i >= 100) samples.push(elapsed)
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        static: { pages: count, runsMs: builds, medianMs: percentile(builds, 50) },
        handler: {
          requests: samples.length,
          medianUs: Math.round(percentile(samples, 50)),
          p95Us: Math.round(percentile(samples, 95)),
        },
      },
      null,
      2,
    ),
  )
} finally {
  await rm(root, { recursive: true, force: true })
}
