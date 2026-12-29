import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSite } from '../lib/build.js'

const bin = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))

for (const trailingSlash of ['never', 'always']) {
  test('relative references follow the published URL of generated pages with trailingSlash ' + trailingSlash, async t => {
    const root = mkdtempSync(join(tmpdir(), 'kiem-relative-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const write = (name, value) => {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), value)
    }
    const check = (status, budget) => {
      const args = [bin, 'check', '/shows/next', '--links', '--max-js', String(budget), '--root', root, '--json']
      if (globalThis.Deno) args.unshift('run', '-A')
      const run = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 20000 })
      assert.ifError(run.error)
      assert.equal(run.status, status, run.stderr + run.stdout)
      return JSON.parse(run.stdout)
    }
    const site = 'https://tickets.example'
    const slashless = trailingSlash === 'never'
    const url = site + '/shows/next' + (slashless ? '' : '/')
    const base = new URL('.', url).pathname
    const action = base + 'book'
    const configure = target => write('kiem.config.json', JSON.stringify({ node: true, site, trailingSlash, hostActions: [target] }))
    write('src/pages/shows/[slug].kiem', `
      <link rel="stylesheet" href="theme.css">
      <a href="info#venue">Venue</a>
      <form method="post" action="book"><button type="submit">Reserve</button></form>
      <script type="module" src="view.js"></script>`)
    write('src/pages/shows/[slug].page.ts', 'export function paths() { return [{slug: "next"}] }')
    write('src/pages/shows/next/info.kiem', '<p id="venue">Box office</p>')
    write('public/shows/next/view.js', 'void 0')
    write('public/shows/view.js', 'console.log("venue")')
    write('public/shows/next/theme.css', 'p {}')
    write('public/shows/theme.css', 'body {}')
    write('public/root.js', 'void 0')
    for (const page of ['index', '404', '500'])
      write('src/pages/' + page + '.kiem', '<script src="root.js"></script>')

    // The nested info page and small module would give a false pass if the
    // analysis resolved everything against the output file's directory.
    if (slashless) {
      configure('/shows/next/book')
      const failure = check(1, 8)
      assert.deepEqual(failure.diagnostics.map(d => d.code).sort(), ['BROKEN_LINK', 'BROKEN_LINK', 'JS_BUDGET'])
      assert.ok(failure.routes[0].links.some(l => l.target === '/shows/info#venue' && l.problem))
      assert.ok(failure.routes[0].links.some(l => l.target === '/shows/book' && l.problem))
      write('src/pages/shows/info.kiem', '<p id="venue">Reception</p>')
    }
    configure(action)
    const [page] = check(0, 30).routes
    assert.deepEqual(page.scripts, [{ source: base + 'view.js', bytes: slashless ? 20 : 6 }])
    assert.deepEqual(page.stylesheets, [{ source: base + 'theme.css', bytes: slashless ? 7 : 4 }])
    assert.ok(page.links.some(l => l.target === base + 'info#venue' && l.kind === 'page'))
    assert.ok(page.links.some(l => l.target === action && l.kind === 'host' && l.method === 'POST'))

    const reports = await buildSite(root)
    const read = name => readFileSync(join(root, 'dist/client', name), 'utf8')
    assert.ok(read('sitemap.xml').includes('<loc>' + url + '</loc>'))
    assert.ok(read('shows/next/index.html').includes('view.js'))
    assert.deepEqual(reports.find(r => r.path === page.path).scripts, page.scripts)
    for (const path of ['/', '/404', '/500'])
      assert.equal(reports.find(r => r.path === path).scripts[0].source, '/root.js')
  })
}
