import test from 'node:test'
import assert from 'node:assert/strict'
import { emit as vercel } from '../packages/vercel/index.mjs'
import { emit as node } from '../packages/node/index.mjs'
import { emit as cloudflare } from '../packages/cloudflare/index.mjs'
import { planOutput } from '../lib/output-plan.js'
import { issue } from '../lib/diagnostic.js'

function plan(requests = []) {
  return planOutput({ root: process.cwd(), reports: [], requests, assets: new Map() })
}

test('the Cloudflare package emits static configuration without asking core to bundle a Worker', async () => {
  const files = await cloudflare(plan(), { issue, domain: 'example.com', bundle: () => assert.fail() })
  assert.deepEqual([...files.keys()], ['wrangler.jsonc'])
  const config = JSON.parse(files.get('wrangler.jsonc'))
  assert.deepEqual(config.assets, { directory: './client' })
  assert.deepEqual(config.routes, [{ pattern: 'example.com', custom_domain: true }])
})

test('the Cloudflare package rejects split or externally linked Worker output', async () => {
  const input = plan([{ pattern: '/api', loader: 'api.ts', mode: 'request', methods: ['GET'] }])
  const chunk = { type: 'chunk', isEntry: true, imports: [], code: 'export default {}' }
  for (const output of [[chunk, chunk], [{ ...chunk, imports: ['external'] }]]) {
    await assert.rejects(cloudflare(input, { issue, bundle: async () => output }), /single portable Worker/)
  }
})

test('the Node package preserves extra chunks and binary assets in a redirect-only server', async () => {
  const input = { ...plan(), redirects: { executor: 'node', rules: [], canonical: {}, schema: 1 } }
  const bytes = new Uint8Array([0, 128, 255])
  const files = await node(input, {
    async bundle({ source }) {
      assert.match(source, /redirectHandler/)
      assert.doesNotMatch(source, /requestHandler/)
      return [
        { type: 'chunk', fileName: 'entry.mjs', code: 'entry' },
        { type: 'chunk', fileName: 'part.mjs', code: 'part' },
        { type: 'asset', fileName: 'fixture.bin', source: bytes },
      ]
    },
  })
  assert.equal(files.get('server/part.mjs').toString(), 'part')
  assert.deepEqual(files.get('server/fixture.bin'), Buffer.from(bytes))
  assert.match(files.get('server.mjs').toString(), /\.\/server\/entry\.mjs/)
})

test('Vercel validates encoded page routes against the published schema limit', () => {
  const page = '/' + 'é'.repeat(700) + '/index.html'
  const assets = new Map([[page, Buffer.from('<h1>Page</h1>')]])
  assert.throws(() => vercel(plan(), { assets, issue }), error =>
    error.diagnostic.code === 'VERCEL_ROUTE_LIMIT' && error.diagnostic.file === page)
})
