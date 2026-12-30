import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDevServer } from '../lib/dev.js'
import { createApp } from '../lib/http.js'
import { files } from '../lib/route-files.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
const sentinel = 'synthetic-private-d830'
const flag = 'KIEM_DEMO_PUBLISH'
const marker = 'KIEM_DEMO_UNUSED'
const tracking = '/* Demo only */'

test('Node static loaders depend on explicit process flags, preview uses the last build',
  { skip: !!globalThis.Deno || !!globalThis.Bun }, async t => {
    const root = mkdtempSync(join(tmpdir(), 'kiem-environment-'))
    t.after(() => rmSync(root, { force: true, recursive: true }))
    mkdirSync(join(root, 'src/pages'), { recursive: true })
    mkdirSync(join(root, 'public'))
    for (const name of ['.env', '.env.local', '.env.development', '.env.production']) {
      writeFileSync(join(root, name), flag + '=1\nKIEM_DEMO_FILE_ONLY=yes\n')
    }
    writeFileSync(join(root, 'public/analytics.js'), tracking)
    writeFileSync(join(root, 'src/pages/index.page.ts'), `
      export function load() {
        if (process.env.KIEM_DEMO_FILE_ONLY) throw Error('Read a project env file')
        const mode = import.meta.env.MODE
        const publish = process.env.KIEM_DEMO_PUBLISH === '1'
        return {
          mode, publish,
          title: publish ? 'Garden' : 'Preview',
          robots: publish ? 'index,follow' : 'noindex,nofollow',
        }
      }`)
    writeFileSync(join(root, 'src/pages/index.kiem'), `<!doctype html><html lang="en"><head>
      <title>{{ title }}</title>
      <meta name="robots" data-bind-content="robots">
      <script data-if="publish" type="module" src="/analytics.js"></script>
    </head><body><p>{{ mode }}</p></body></html>`)
    const clean = { ...process.env, [marker]: sentinel }
    delete clean[flag]
    delete clean.KIEM_DEMO_FILE_ONLY
    const release = { ...clean, [flag]: '1' }
    function run(env, ...args) {
      const result = spawnSync(process.execPath, [bin, ...args, '--json'], { cwd: root, env, encoding: 'utf8', timeout: 30000 })
      assert.ifError(result.error)
      assert.ok(!(result.stdout + result.stderr).includes(sentinel))
      return JSON.parse(result.stdout)
    }
    function verify(html, mode, publish) {
      assert.ok(!html.includes(sentinel))
      assert.ok(html.includes('<p>' + mode + '</p>'))
      assert.ok(html.includes('<title>' + (publish ? 'Garden' : 'Preview') + '</title>'))
      assert.ok(html.includes('name="robots" content="' + (publish ? 'index,follow' : 'noindex,nofollow') + '"'))
      assert.equal(html.includes('src="/analytics.js"'), publish)
    }
    for (const name of [flag, marker, 'KIEM_DEMO_FILE_ONLY']) {
      const previous = process.env[name]
      t.after(() => {
        if (previous === undefined) delete process.env[name]
        else process.env[name] = previous
      })
      delete process.env[name]
    }
    process.env[marker] = sentinel
    for (const publish of [false, true]) {
      if (publish) process.env[flag] = '1'
      const dev = await createDevServer(root, 0)
      try {
        await dev.listen()
        const res = await fetch('http://127.0.0.1:' + dev.httpServer.address().port)
        assert.equal(res.status, 200)
        verify(await res.text(), 'development', publish)
      } finally { await dev.close() }
    }
    const output = join(root, 'dist')
    const preview = createApp(join(output, 'client'), async () => undefined)
    const served = () => preview(new Request('https://example.test/')).then(res => res.text())
    for (const [env, publish] of [[clean, false], [{ ...clean, [flag]: 'false' }, false], [release, true]]) {
      const report = run(env, 'check', '--static', '--links')
      assert.equal(report.ok, true)
      assert.equal(report.routes[0].jsBytes, publish ? Buffer.byteLength(tracking) : 0)
      assert.equal(run(env, 'build').ok, true)
      for (const file of files(output)) assert.ok(!readFileSync(join(output, file)).includes(sentinel), file)
      verify(await served(), 'production', publish)
    }
    delete process.env[flag]
    assert.equal(run(clean, 'check', '--max-js', '0').ok, true)
    assert.equal(run(clean, 'check', '--mode', 'staging').error.code, 'USAGE')
    verify(await served(), 'production', true)
  })
