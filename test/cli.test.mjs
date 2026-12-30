import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const bin = join(repo, 'bin/kiem.mjs')
function run(...args) {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd: repo, encoding: 'utf8', timeout: 20000 })
  assert.ifError(result.error)
  return result
}
function cli(status, ...args) {
  const result = run(...args, '--json')
  assert.equal(result.status, status, result.stderr + result.stdout)
  const payload = JSON.parse(result.stdout)
  assert.equal(payload.ok, status === 0)
  return payload
}
function emptyRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-cli-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('all version spellings use the same project-free JSON and text contract', t => {
  const missing = join(emptyRoot(t), 'absent')
  const { version } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
  for (const arg of ['version', '--version', '-v']) {
    assert.deepEqual(cli(0, arg, '--root', missing), {
      ok: true, command: 'version', version, diagnosticsVersion: 1, diagnostics: [],
    })
    assert.equal(run(arg, '--root', missing).stdout.trim(), version)
  }
  assert.equal(cli(0, '--help', '--root', missing).command, 'help')
})

test('version, help and invalid flags work before loading a project', () => {
  assert.match(run('--version').stdout, /^\d+\.\d+\.\d+/)
  assert.match(run('--help').stdout, /kiem why/)
  assert.equal(cli(1, 'dev', '--port', '99999').error.code, 'USAGE')
  assert.match(run('dev', '--port', 'xyz').stderr, /port/)
  assert.equal(cli(1, 'build', '--dry-run').error.code, 'USAGE')
  assert.equal(cli(1, 'check', '--max-js=NaN').error.code, 'USAGE')
  assert.equal(cli(1, 'make', 'component').error.code, 'USAGE')
  assert.equal(cli(1, 'inspect', '--unknown').error.code, 'USAGE')
  assert.equal(cli(1, 'mkae', 'page', 'oops').error.code, 'USAGE')
})

test('help topics and misspelled options suggest corrections for the selected command only', () => {
  for (const args of [['help', 'chekc'], ['chekc', '--help']]) {
    const result = cli(1, ...args)
    assert.equal(result.error.code, 'USAGE')
    assert.equal(result.diagnostics[0].suggestion, 'check')
    assert.match(result.diagnostics[0].hint, /kiem help check/)
  }
  const result = cli(1, '--root', 'no-such-directory', 'check', '--statci')
  assert.equal(result.command, 'check')
  assert.equal(result.diagnosticsVersion, 1)
  assert.equal(result.diagnostics[0].suggestion, '--static')
  assert.match(result.diagnostics[0].hint, /kiem check --help/)
  assert.match(run('check', '--max-j=0').stderr, /Did you mean "--max-js"/)
  const invalid = cli(1, 'check', '--static=true', '--lniks').diagnostics[0]
  assert.match(invalid.message, /--static/)
  assert.equal(invalid.suggestion, undefined)
  assert.doesNotMatch(invalid.hint, /--links/)
  assert.equal(cli(1, 'why', '--statci').diagnostics[0].suggestion, undefined)
  assert.match(cli(1, 'check', '--css').diagnostics[0].hint, /kiem check --help/)
  assert.equal(cli(1, 'dev', '--jsno').diagnostics[0].suggestion, undefined)
})

test('why explains filters and offers a next step before loading the project', () => {
  const help = run('why', '--help', '--root', 'no-such-directory').stdout
  assert.match(help, /^kiem why \[route\]/)
  assert.match(help, /kiem why \/ --js --css/)
  assert.match(help, /kiem why \/guide --server/)
  assert.match(help, /kiem why --css --json/)
  assert.match(help, /kiem inspect.*kiem check/)
  assert.equal(cli(0, 'help', 'why').help, help.trim())
  assert.match(cli(1, 'why', '--styles').error.message, /kiem why --help/)
  assert.match(cli(1, 'why', '--static').error.message, /kiem why --help/)
  assert.equal(cli(1, 'check', '--css').error.code, 'USAGE')
})

test('scaffolds local projects and diagnoses them without executing their code', (t) => {
  const root = emptyRoot(t)
  const local = (status, ...args) => cli(status, '--root', root, ...args)
  assert.equal(local(1, 'doctor').error.code, 'NO_PAGES')
  assert.equal(local(0, 'create', 'example', '--dry-run').name, 'example')
  assert.equal(existsSync(join(root, 'example')), false)
  assert.deepEqual(local(0, 'add', 'node', 'markdown', '--dry-run').added, ['node', 'markdown'])
  assert.equal(existsSync(join(root, 'kiem.config.json')), false)
  local(0, 'add', 'node')
  assert.deepEqual(local(0, 'make', 'component', 'Card', '--dry-run').files, ['src/components/Card.kiem'])
  assert.equal(existsSync(join(root, 'src/components/Card.kiem')), false)
  local(0, 'make', 'page', 'index')
  writeFileSync(join(root, 'src/pages/index.page.ts'), 'throw new Error("do not run")')
  const info = local(0, 'doctor')
  assert.deepEqual(info.config, { generator: true, node: true, markdown: false, cloudflare: false, tailwind: false })
  assert.deepEqual(info.pages, ['index.kiem'])
  assert.match(info.vite, /^\d+/)
  assert.match(info.rolldown, /^\d+/)
  assert.equal(info.pipeline.clientMinifier, 'Oxc')
  assert.deepEqual(local(0, 'add', 'cloudflare', 'tailwind').added, ['cloudflare', 'tailwind'])
  assert.equal(local(0, 'doctor').pipeline.css, 'Tailwind CSS + Oxide')
})

test('doctor recognizes API-only sites without importing handlers or counting sidecars', t => {
  const root = emptyRoot(t)
  const api = join(root, 'src/pages/api')
  mkdirSync(api, { recursive: true })
  const doctor = status => cli(status, 'doctor', '--root', root)
  writeFileSync(join(api, 'notes.d.ts'), 'export {}')
  writeFileSync(join(api, 'notes.page.mjs'), 'throw Error("do not import")')
  assert.equal(doctor(1).error.code, 'NO_PAGES')
  writeFileSync(join(api, 'signup.ts'), 'throw Error("do not import")')
  const missing = doctor(1)
  assert.equal(missing.error.code, 'MISSING_ADAPTER')
  assert.equal(missing.diagnostics[0].file, 'src/pages/api/signup.ts')
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true}')
  const info = doctor(0)
  assert.deepEqual(info.pages, [])
  assert.deepEqual(info.endpoints, ['api/signup.ts'])
  assert.match(run('doctor', '--root', root).stdout, /0 page files.*1 API endpoint\b/)
  writeFileSync(join(root, 'src/pages/index.kiem'), '<h1>Hi</h1>')
  assert.deepEqual(doctor(0).pages, ['index.kiem'])
})

test('doctor checks metadata and Markdown prerequisites with the same diagnostics as builds', t => {
  const root = emptyRoot(t)
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, 'src/pages/index.md'), '# Home')
  const checkConfig = (config, code) => {
    writeFileSync(join(root, 'kiem.config.json'), JSON.stringify(config))
    for (const command of ['doctor', 'build']) {
      const { diagnostics: [d] } = cli(1, command, '--root', root)
      assert.equal(d.code, code)
      assert.equal(d.phase, 'config')
      assert.ok(d.hint)
    }
  }
  checkConfig({}, 'MARKDOWN_DISABLED')
  checkConfig({ markdown: true, site: 'https://example.test/invalid' }, 'INVALID_SITE')
  const config = { markdown: true, cloudflareDomain: 'https://example.test' }
  checkConfig({ ...config, cloudflare: true }, 'INVALID_DOMAIN')
  writeFileSync(join(root, 'kiem.config.json'), JSON.stringify(config))
  assert.deepEqual(cli(0, 'doctor', '--root', root).pages, ['index.md'])
})

test('checkout commands consistently target the starter while create uses the cwd', () => {
  const starter = join(repo, 'starter')
  assert.equal(cli(0, 'make', 'component', 'DemoForDryRun', '--dry-run').root, starter)
  assert.equal(cli(0, 'add', 'node', '--dry-run').root, starter)
  assert.equal(join(cli(0, 'create', 'demo-dry-run', '--dry-run').root, 'starter'), starter)
})

test('doctor and create identify the runtime executing the CLI', (t) => {
  const name = globalThis.Deno ? 'deno' : globalThis.Bun ? 'bun' : 'node'
  const version = globalThis.Deno?.version.deno ?? globalThis.Bun?.version ?? process.versions.node
  const label = { node: 'Node', bun: 'Bun', deno: 'Deno' }[name]
  assert.deepEqual(cli(0, 'doctor').runtime, { name, version })
  assert.ok(run('doctor').stdout.includes(label + ' v' + version))
  const root = emptyRoot(t)
  const dry = cli(0, 'create', 'example', '--root', root, '--dry-run')
  assert.equal(dry.nextSteps, undefined)
  const created = cli(0, 'create', 'example', '--root', root)
  assert.ok(created.nextSteps[0].includes(join(root, 'example')))
  if (name === 'bun') assert.deepEqual(created.nextSteps.slice(1), ['bun install', 'bun --bun run dev'])
  else if (name === 'deno') assert.deepEqual(created.nextSteps.slice(1), ['deno install', 'deno task dev'])
  else assert.match(created.nextSteps[1], /^(npm|pnpm|yarn) install$/)
  const layout = cli(0, 'make', 'layout', 'Shell', '--root', join(root, 'example'))
  assert.deepEqual(layout.files, ['src/layouts/Shell.kiem'])
})

test('reports provenance and checks the requested route against a byte budget', () => {
  const reports = cli(0, 'routes').routes
  assert.ok(reports.some((r) => r.path === '/guide'))
  assert.ok(reports.some((r) => r.path === '/'))
  const inspect = cli(0, 'inspect', '/')
  assert.equal(inspect.routes.length, 1)
  assert.ok(inspect.routes[0].components.includes('Counter'))
  assert.ok(cli(0, 'why', '/', '--js').reasons['/'].some((line) => line.includes('Counter.kiem')))
  const guide = cli(0, 'check', '/guide/', '--max-js', '0', '--static')
  assert.equal(guide.routes[0].jsBytes, 0)
  const violation = cli(1, 'check', '/', '--max-js=0')
  assert.equal(violation.error.code, 'CONSTRAINT')
  assert.equal(violation.hint, 'kiem why / --js')
  assert.equal(cli(1, 'inspect', '/missing').error.code, 'ROUTE_NOT_FOUND')
})

test('route lookups discard query and fragment values and only suggest a unique match', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  for (const name of ['guide', 'team', 'term']) writeFileSync(join(pages, name + '.kiem'), '<script>run()</script>')
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  for (const command of ['why', 'inspect', 'check']) {
    const report = local(0, command, 'guide/?key=private-value#section')
    assert.deepEqual(report.routes.map(r => r.path), ['/guide'])
    const failure = local(1, command, '/gudie?key=private-value#section')
    assert.equal(failure.error.code, 'ROUTE_NOT_FOUND')
    assert.equal(failure.diagnostics[0].suggestion, '/guide')
    assert.doesNotMatch(JSON.stringify([failure, report]), /private-value|#section/)
  }
  const text = run('inspect', '/gudie#private-value', '--root', root).stderr
  assert.match(text, /Did you mean "\/guide"/)
  assert.doesNotMatch(text, /private-value/)
  const ambiguous = local(1, 'why', '/tem').diagnostics[0]
  assert.equal(ambiguous.suggestion, undefined)
  assert.match(ambiguous.hint, /kiem routes/)
  const violation = local(1, 'check', '/guide/?key=private-value#section', '--max-js', '0')
  assert.match(violation.hint, /^kiem why \/guide --js /)
  assert.doesNotMatch(JSON.stringify(violation), /private-value|#section/)
})

test('the CLI accepts encoded paths from link reports and handles malformed escapes', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  writeFileSync(join(pages, 'index.kiem'), '<a href="/café/">Menu</a>')
  writeFileSync(join(pages, 'café.kiem'), '<p>Menu</p>')
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  const [link] = local(0, 'why', '/', '--links').routes[0].links
  assert.equal(link.target, '/caf%C3%A9/')
  for (const command of ['check', 'inspect', 'why']) {
    const report = local(0, command, link.target + '?token=private-value#section')
    assert.equal(report.routes[0].path, '/café')
    assert.doesNotMatch(JSON.stringify(report), /private-value|#section/)
  }
  assert.equal(local(1, 'check', '/bad%zz').error.code, 'ROUTE_NOT_FOUND')
})

test('why defaults to every route and allows independent or combined filters', () => {
  const all = cli(0, 'why').reasons
  assert.match(all['/'].join('\n'), /index\.kiem.*No page loader/)
  assert.match(all['/'].join('\n'), /index\.kiem → src\/components\/CounterDemo\.kiem → src\/components\/Counter\.kiem/)
  assert.match(all['/'].join('\n'), /public\/style\.css/)
  assert.match(all['/guide'].join('\n'), /build time.*guide\.page\.ts/)
  assert.match(all['/guide'].join('\n'), /No browser JavaScript/)
  const css = cli(0, 'why', '/', '--css').reasons['/']
  assert.ok(css.length && css.every((line) => line.startsWith('CSS')))
  assert.deepEqual(cli(0, 'inspect', '/', '--css').reasons['/'], css)
  const assets = cli(0, 'why', '/', '--js', '--css').reasons['/']
  assert.deepEqual(assets, [...cli(0, 'why', '/', '--js').reasons['/'], ...css])
  assert.deepEqual(cli(0, 'why', '/', '--css', '--server', '--js').reasons['/'], all['/'])
})

test('why traces emitted styles and mixed scripts without counting CSS against the JS budget', (t) => {
  const root = emptyRoot(t)
  const page = join(root, 'src/pages')
  mkdirSync(page, { recursive: true })
  mkdirSync(join(root, 'public'))
  const css = 'h1 {color: green}'
  const inline = 'p::after {content: "🌱"}'
  const js = 'console.log(42)'
  writeFileSync(join(root, 'public/theme.css'), css)
  writeFileSync(join(root, 'public/app.js'), js)
  writeFileSync(join(page, 'blog.page.ts'), 'export const load = () => ({ visible: false })')
  writeFileSync(
    join(page, 'blog.kiem'),
    `<base href="/">
    <link rel="stylesheet" href="theme.css?v=1">
    <link rel="alternate Stylesheet" href="/theme.css?v=1#same">
    <link rel="stylesheet" href="https://cdn.invalid/theme.css?token=redacted">
    <link rel="stylesheet" href="/missing.css">
    <link rel="stylesheet" data-if="visible" href="/hidden.css">
    <link rel="icon" href="/icon.svg">
    <style>${inline}</style>
    <div data-state='{"n":1}'><span data-value="n">1</span></div>
    <script src="/app.js"></script>
    <script>1</script>`,
  )
  const why = cli(0, 'why', '/blog', '--root', root)
  const [route] = why.routes
  assert.deepEqual(route.stylesheets, [
    { source: '/theme.css', bytes: Buffer.byteLength(css) },
    { source: 'https://cdn.invalid/theme.css', bytes: null },
    { source: '/missing.css', bytes: null },
    { source: 'inline <style>', bytes: Buffer.byteLength(inline) },
  ])
  const reasons = why.reasons['/blog'].join('\n')
  assert.match(reasons, /\/missing\.css \(unknown size\)/)
  assert.match(reasons, /Script · \/app\.js/)
  assert.match(reasons, /Kiem runtime/)
  assert.match(reasons, /Runtime features · data-value/)
  assert.deepEqual(route.clientFeatures, ['value'])
  assert.doesNotMatch(JSON.stringify(why), /redacted/)
  const runtime = route.scripts.find((s) => s.source.startsWith('/_kiem/client-'))
  assert.equal(route.jsBytes, runtime.bytes + Buffer.byteLength(js) + 1)
  assert.equal(route.unmeasuredScripts, false)
  cli(0, 'check', '/blog', '--max-js', String(route.jsBytes), '--root', root)
})

test('request routes match concrete paths and unknown script sizes fail closed', (t) => {
  const root = emptyRoot(t)
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  local(0, 'make', 'page', 'post/[id]')
  local(0, 'add', 'node')
  writeFileSync(
    join(root, 'src/pages/post/[id].page.ts'),
    `export const render = 'request'
    export function load() { throw new Error('must not fake a request') }`,
  )
  writeFileSync(join(root, 'src/pages/tracker.html'), '<script src="https://example.invalid/a.js"></script>')
  assert.match(local(0, 'why', '/post/abc', '--server').reasons['/post/[id]'][0], /request/)
  assert.equal(local(0, 'inspect', '/post/abc?key=value#title').routes[0].path, '/post/[id]')
  assert.match(local(0, 'why', '/tracker', '--css').reasons['/tracker'][0], /No stylesheet/)
  local(0, 'add', 'tailwind')
  const reports = local(0, 'why', '--css')
  for (const route of reports.routes) {
    assert.match(route.stylesheets[0].source, /^\/_kiem\/tailwind-[0-9a-f]{12}\.css$/)
    assert.ok(route.stylesheets[0].bytes > 0)
    assert.match(reports.reasons[route.path][0], /generated by Tailwind/)
  }
  assert.match(reports.reasons['/post/[id]'].join('\n'), /No request was simulated/)
  assert.equal(local(1, 'check', '/post/abc', '--static').error.code, 'CONSTRAINT')
  assert.match(local(1, 'check', '/tracker', '--max-js=10kb').error.message, /unmeasured/)
  assert.equal(existsSync(join(root, 'dist')), false)
})

test('link diagnostics trace generated anchors, static assets and request routes without revealing query data', (t) => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(join(pages, 'users'), { recursive: true })
  mkdirSync(join(root, 'public'))
  writeFileSync(join(root, 'public/banner.svg'), '<svg></svg>')
  writeFileSync(join(root, 'kiem.config.json'), '{"site":"https://example.test","node":true}')
  writeFileSync(join(pages, 'users/[name].kiem'), 'Profile')
  writeFileSync(join(pages, 'users/[name].page.ts'), "export const render='request'")
  writeFileSync(join(pages, 'guide.kiem'), '<h1 id="hôtel">Welcome</h1><a href="../">Back</a>')
  const source = `<a href="guide/#h%C3%B4tel">Guide</a>
    <a href="https://example.test/guide#h%C3%B4tel">Also local</a>
    <a href="https://elsewhere.test/#missing">External</a>
    <a href="/users/sam?name=private">Sam</a>
    <img src="/banner.svg" alt="">`
  const file = join(pages, 'index.kiem')
  writeFileSync(file, source)
  const local = (status, ...args) => cli(status, ...args, '--links', '--root', root)
  const good = local(0, 'check', '/')
  assert.deepEqual(good.routes[0].links.map((link) => link.kind), ['page', 'page', 'request', 'file'])
  assert.doesNotMatch(JSON.stringify(good), /private"|name=private|elsewhere/)
  assert.match(local(1, 'check', '/users/sam').error.message, /no static HTML/)
  writeFileSync(file, source + '\n<a href="/guide/#missing">Bad</a><img src="/lost.svg?key=private">')
  const bad = local(1, 'check')
  assert.equal(bad.error.code, 'CONSTRAINT')
  assert.equal(bad.violations.length, 2)
  assert.match(bad.hint, /why --links/)
  assert.doesNotMatch(JSON.stringify(bad), /key=private/)
  const reasons = local(0, 'why', '/').reasons['/'].join('\n')
  assert.match(reasons, /missing anchor/)
  assert.match(reasons, /missing page or file/)
  assert.match(reasons, /HTML line 6/)
  assert.doesNotMatch(reasons, /CSS ·|Static HTML generated/)
  local(0, 'check', '/guide')
})

test('link checks resolve responsive and social images against the rendered page', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  const pub = join(root, 'public')
  mkdirSync(pages, { recursive: true })
  mkdirSync(pub)
  writeFileSync(join(root, 'kiem.config.json'), '{"site":"https://example.test"}')
  for (const file of ['one,two.jpg', 'fallback.jpg']) writeFileSync(join(pub, file), 'asset')
  writeFileSync(join(pages, 'nested.kiem'), `<!doctype html><html><head>
<meta property="og:image" content="https://example.test/share.png?token=private">
</head><body><picture>
<source srcset="data:image/png;base64,AAAA 1x, ../dense.png 2x">
<img src="/fallback.jpg" alt="Example"
 srcset="../one,two.jpg 320w, /wide.png?token=private 640w, https://other.test/x 960w">
</picture></body></html>`)
  const args = ['check', '--links', '--root', root]
  const text = run(...args)
  assert.equal(text.status, 1)
  assert.doesNotMatch(text.stdout + text.stderr, /private/)
  const missing = ['share.png', 'dense.png', 'wide.png']
  for (const name of missing) assert.ok((text.stdout + text.stderr).includes('/' + name), text.stdout + text.stderr)
  const result = cli(1, ...args)
  assert.doesNotMatch(JSON.stringify(result), /private|AAAA|other\.test/)
  assert.deepEqual(result.diagnostics.map(d => [d.code, d.route, d.line]),
    [2, 4, 6].map(line => ['BROKEN_LINK', '/nested', line]))
  for (const file of missing) writeFileSync(join(pub, file), 'asset')
  for (const [i, file] of missing.entries()) {
    rmSync(join(pub, file))
    const isolated = cli(1, ...args)
    assert.deepEqual(isolated.diagnostics.map(d => [d.code, d.origin, d.route, d.line]),
      [['BROKEN_LINK', 'generated', '/nested', [2, 4, 6][i]]])
    assert.doesNotMatch(JSON.stringify(isolated), /private|AAAA|other\.test/)
    writeFileSync(join(pub, file), 'asset')
  }
  cli(0, ...args)
})

test('doctor reads server exports without evaluating loaders and points to the exact mixed route', t => {
  const root = join(emptyRoot(t), 'my site')
  const pages = join(root, 'src/pages')
  mkdirSync(join(pages, 'blog'), { recursive: true })
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  const write = (file, source) => writeFileSync(join(pages, file), source)
  write('index.kiem', '<p>Static</p>')
  write('index.page.ts', `throw Error('must never be imported')
    // export function POST() {}
    export type { POST } from './types'
    export declare const POST: string
    export const render = 'static' as const`)
  write('orphan.page.js', 'export function POST() {}')
  assert.deepEqual(local(0, 'doctor').serverRequirements, [])
  write('signup.kiem', '<form method="post"></form>')
  write('signup.page.ts', `throw Error('do not execute'); export async function POST() {}`)
  const missing = local(1, 'doctor').diagnostics[0]
  assert.equal(missing.code, 'MISSING_ADAPTER')
  assert.equal(missing.file, 'src/pages/signup.page.ts')
  assert.equal(missing.route, '/signup')
  const trace = `kiem why /signup --server --root '${root}'`
  assert.ok(missing.hint.includes(`kiem add node --root '${root}'`))
  assert.ok(missing.hint.endsWith(trace + '.'))
  writeFileSync(join(root, 'kiem.config.json'), '{"cloudflare":true}')
  write('blog/index.html', '<p>Blog</p>')
  write('blog/index.page.mjs', "export const render = 'request'")
  write('index.page.ts', "export { save as POST } from './missing'; export const render = getMode()")
  const evidence = local(0, 'doctor').serverRequirements
  assert.deepEqual(evidence.map(x => [x.route, x.reason]), [['/blog', 'request'], ['/', 'POST'], ['/', 'unknown'], ['/signup', 'POST']])
  assert.equal(evidence.at(-1).command, trace)
  assert.ok(run('doctor', '--root', root).stdout.includes(trace))
  write('index.page.ts', "export * from './unknown'")
  assert.equal(local(0, 'doctor').serverRequirements[1].reason, 'unknown')
  mkdirSync(join(pages, 'posts'))
  write('posts/[slug].kiem', '<p>Post</p>')
  write('posts/[slug].page.ts', 'export const POST = () => new Response()')
  const dynamic = local(0, 'doctor').serverRequirements.find(item => item.route === '/posts/[slug]')
  assert.equal(dynamic.command, `kiem why --server --root '${root}'`)
})

test('doctor distinguishes local type exports from same-name server handlers', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  writeFileSync(join(pages, 'index.kiem'), '<p>Static</p>')
  const loader = join(pages, 'index.page.ts')
  const types = `type POST = { name: string }
    interface Mode {}
    export { POST, Mode as render }
    export function load() { return {} }`
  writeFileSync(loader, types)
  assert.deepEqual(cli(0, 'doctor', '--root', root).serverRequirements, [])
  writeFileSync(loader, types + '\nconst POST = () => new Response()')
  assert.equal(cli(1, 'doctor', '--root', root).diagnostics[0].code, 'MISSING_ADAPTER')
})

test('Cloudflare resources require a Worker in doctor, check and build', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  const set = kv_namespaces => writeFileSync(join(root, 'kiem.config.json'),
    JSON.stringify({ cloudflare: true, cloudflareBindings: { kv_namespaces } }))
  const loader = join(pages, 'index.page.ts')
  writeFileSync(join(pages, 'index.kiem'), '<h1>Static</h1>')
  set([])
  local(0, 'doctor')
  local(0, 'check', '--static')
  const kv = { binding: 'SIGNUPS', id: '00000000000000000000000000000000' }
  set([kv])
  for (const args of [['check', '--static', '--links'], ['why', '--server'], ['build'], ['doctor']]) {
    if (args[0] === 'doctor') writeFileSync(loader, "throw Error('must never be imported'); export const render = 'static'")
    const report = local(1, ...args)
    assert.equal(report.diagnostics[0].code, 'INVALID_CLOUDFLARE_BINDINGS')
    assert.equal(report.diagnostics[0].file, 'kiem.config.json')
    assert.doesNotMatch(JSON.stringify(report), /SIGNUPS|00000000000000000000000000000000/)
  }
  writeFileSync(loader, 'export const render = resolveMode()')
  assert.equal(local(0, 'doctor').serverRequirements[0].reason, 'unknown')
  writeFileSync(loader, 'export function POST() { return new Response() }')
  local(0, 'doctor')
  local(0, 'check')
})

test('static GET with POST shows the server deployment requirement in check and why', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  writeFileSync(join(pages, 'signup.kiem'), '<form method="post" action="/signup/"></form>')
  writeFileSync(join(pages, 'signup.page.js'), 'export const POST = () => new Response("OK")')
  const missing = local(1, 'build').diagnostics[0]
  assert.equal(missing.route, '/signup')
  assert.match(missing.message, /POST/)
  writeFileSync(join(root, 'kiem.config.json'), '{"node":true}')
  const report = local(1, 'check', '--static')
  const d = report.diagnostics[0]
  assert.equal(d.code, 'REQUEST_ROUTE')
  assert.equal(d.route, '/signup')
  assert.equal(d.file, 'src/pages/signup.page.js')
  assert.ok(d.hint.includes('kiem why /signup --server --root ' + root))
  const reason = local(0, 'why', '/signup', '--server').reasons['/signup'].join(' ')
  assert.match(reason, /Static HTML.*POST.*signup.page.js.*kiem build.*dist\/client/)
  assert.match(run('why', '/signup', '--server', '--root', root).stdout, /static \+ POST[\s\S]*Deploy.*kiem build/)
})

test('site-wide static checks account for Node-only redirect handling', t => {
  const root = emptyRoot(t)
  const pages = join(root, 'src/pages')
  mkdirSync(pages, { recursive: true })
  const local = (status, ...args) => cli(status, ...args, '--root', root)
  const configure = adapter => writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({
    [adapter]: true, trailingSlash: 'always', redirects: [{ from: '/old', to: '/hello/', status: 302 }],
  }))
  writeFileSync(join(pages, 'hello.kiem'), '<h1>Hello</h1>')
  configure('node')
  const result = local(1, 'check', '--static')
  assert.equal(result.redirectExecutor, 'node')
  assert.equal(result.diagnostics[0].code, 'REDIRECT_SERVER')
  assert.equal(result.diagnostics[0].file, 'kiem.config.json')
  assert.equal(local(0, 'check', '/hello', '--static').routes[0].mode, 'static')
  assert.match(local(0, 'why', '--server').reasons['/hello'].join(' '), /Node serves the redirect policy/)
  assert.match(run('why', '--server', '--root', root).stdout, /Node serves the redirect policy/)
  configure('cloudflare')
  assert.equal(local(0, 'check', '--static').redirectExecutor, 'cloudflare-assets')
})
