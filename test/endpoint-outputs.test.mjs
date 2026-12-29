import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analyze, buildSite } from '../lib/build.js'

function fixture(t, slug) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-endpoint-outputs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const api = join(root, 'src/pages/api')
  mkdirSync(api, { recursive: true })
  writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ node: true }))
  writeFileSync(join(api, '[slug].kiem'), '<h1>Article</h1>')
  writeFileSync(join(api, '[slug].page.ts'), `export const paths = () => [{ slug: "${slug}" }]`)
  writeFileSync(join(api, 'subscribe.ts'), 'export const POST = () => new Response()')
  return root
}

test('a generated page cannot shadow a literal API endpoint', async t => {
  const root = fixture(t, 'subscribe')
  for (const run of [analyze, buildSite]) {
    await assert.rejects(run(root), ({ diagnostic }) => {
      assert.equal(diagnostic.code, 'DUPLICATE_OUTPUT')
      assert.equal(diagnostic.route, '/api/subscribe')
      assert.equal(diagnostic.file, 'src/pages/api/subscribe.ts')
      assert.equal(diagnostic.related[0].file, 'src/pages/api/[slug].page.ts')
      return true
    })
  }
})

test('a literal API endpoint can share a page pattern outside its generated paths', async t => {
  const reports = await buildSite(fixture(t, 'news'))
  assert.equal(reports.find(r => r.path === '/api/news').mode, 'static')
  assert.deepEqual(reports.find(r => r.path === '/api/subscribe').methods, ['POST'])
})
