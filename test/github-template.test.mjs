import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchGithubTemplate, parseGithubTemplate } from '../lib/github-template.js'

const repository = 'Example-Org/Starter.one'
const revision = 'a'.repeat(40)
const tree = 'b'.repeat(40)
const commit = { sha: revision, commit: { tree: { sha: tree } } }
const blob = (path, size = 1) => ({ path, type: 'blob', mode: '100644', size })
const folder = path => ({ path, type: 'tree', mode: '040000' })
const diagnostic = code => error => {
  assert.equal(error.diagnostic?.phase, 'scaffold')
  assert.equal(error.diagnostic.code, code)
  assert.doesNotMatch(JSON.stringify(error.diagnostic), /secret-value|https?:|api\.github|raw\.github/)
  return true
}

function fixture(entries, body = () => new Response('x'), spec = repository) {
  const calls = []
  const result = fetchGithubTemplate(spec, async (url, options) => {
    calls.push({ url, options })
    if (calls.length === 1) return Response.json(commit)
    if (calls.length === 2) return Response.json({ sha: tree, truncated: false, tree: entries })
    return body(url)
  })
  return { calls, result }
}

test('GitHub template names support a public repository and an optional tag, branch or commit', () => {
  assert.deepEqual(parseGithubTemplate(repository), { repository })
  for (const ref of ['v2.0.0-beta.1', 'feature/landing', '2026+build', revision])
    assert.deepEqual(parseGithubTemplate(repository + '#' + ref), { repository, ref })
})

test('invalid selectors fail before any request and never echo credentials', async () => {
  for (const spec of ['https://secret-value@example.org/repo', 'example/repo.git', 'git@example.org:owner/repo',
    'owner', '//owner/repo', 'owner/repo/path', 'owner/..', 'a--b/c', 'a-/b', 'owner/%2f', 'owner/repo?',
    'owner/repo#', 'owner/repo#x#y', 'owner/repo#../src', 'owner/repo#//main', 'owner/repo#dev.lock',
    'owner/repo#foo?token=secret-value', 'owner/repo#%23', 'owner/repo#main\n', 'x'.repeat(40) + '/repo']) {
    const { result, calls } = fixture([], undefined, spec)
    await assert.rejects(result, diagnostic('UNKNOWN_TEMPLATE'))
    assert.equal(calls.length, 0)
  }
})

test('only anonymous HTTPS requests to fixed hosts at one revision, with byte-exact binary files', async () => {
  const path = 'public/café #1.png'
  const bytes = Uint8Array.of(0, 0xff, 0x80)
  for (const ref of [undefined, 'feature/new', revision]) {
    const { calls, result } = fixture([folder('public'), { ...blob(path, 3), mode: '100755' }, blob('empty', 0)],
      url => new Response(url.endsWith('/empty') ? null : bytes), repository + (ref ? '#' + ref : ''))
    assert.deepEqual(await result, { repository, revision,
      files: new Map([[path, bytes], ['empty', new Uint8Array()]]) })
    const api = 'https://api.github.com/repos/' + repository
    const raw = 'https://raw.githubusercontent.com/' + repository + '/' + revision
    assert.deepEqual(calls.map(c => c.url), [
      api + '/commits/' + encodeURIComponent(ref ?? 'HEAD'),
      api + '/git/trees/' + tree + '?recursive=1', raw + '/public/caf%C3%A9%20%231.png', raw + '/empty',
    ])
    for (const { options } of calls) {
      assert.equal(options.credentials, 'omit')
      assert.equal(options.redirect, 'error')
      assert.equal(options.signal, calls[0].options.signal)
      assert.ok(options.signal instanceof AbortSignal)
      assert.deepEqual(Object.keys(options.headers).map(key => key.toLowerCase()), ['user-agent'])
    }
  }
})

test('skip secrets, tool hooks, dependencies and generated output before fetching any file', async () => {
  const keep = ['package.json', '.gitignore', 'kiem.config.json', 'src/pages/index.kiem', 'public/.well-known/api-catalog']
  const skip = ['.github/workflows/publish.yml', '.git/config', '.git/hooks/post-checkout', 'folder/.env.local',
    '.npmrc', 'a/.NPMRC', '.yarnrc.yml', '.pnpmfile.cjs', 'pnpm-workspace.yaml', 'bunfig.toml', 'binding.gyp',
    '.vscode/tasks.json', 'node_modules/bin', 'a/DIST/app.js', '.kiem/cache', 'package-lock.json', 'pnpm-lock.yaml',
    'yarn.lock', 'bun.lockb', 'deno.json', 'folder/package.json', 'secrets.json', 'tls/server.key', 'id_rsa']
  const { calls, result } = fixture([...keep, ...skip].map(path => blob(path)))
  assert.deepEqual([...(await result).files.keys()], keep)
  assert.equal(calls.length, 2 + keep.length)
})

test('check every path and filesystem conflict before requesting file contents', async () => {
  for (const invalid of [
    ...['', '.', '../out', 'a//b', './a', 'a/', '/abs', 'a/../b', 'a/%2e%2e/b', 'C:/etc', 'a\\b',
      'a\r\n', 'a\0b', 'a\u202eb', 'extra:stream', 'name. ', 'trailing.', 'con.TXT', 'aux', 'Lpt1',
      'COM².txt', '.git~1/config', 'PACKAGE.JSON', 'kiem.config.json/hooks', 'a'.repeat(256)].map(path => [blob(path)]),
    [blob('a'), blob('a')], [blob('A'), blob('a')], [blob('a/b'), blob('A/C')], [blob('a'), blob('a/b')],
    [blob('a/b'), blob('a')], [folder('public'), blob('Public/a')], [blob('café'), blob('cafe\u0301')],
    [{ ...blob('link'), mode: '120000' }], [{ type: 'commit', mode: '160000', path: 'module' }],
  ]) {
    const { calls, result } = fixture([blob('first'), ...invalid])
    await assert.rejects(result, diagnostic('UNSAFE_TEMPLATE'))
    assert.equal(calls.length, 2)
  }
})

test('reject truncated trees and excessive counts, declared sizes and streamed bytes', async () => {
  const mib = 1024 * 1024
  for (const entries of [Array.from({ length: 201 }, (_, i) => blob('a' + i)), [blob('large', 2 * mib + 1)],
    Array.from({ length: 6 }, (_, i) => blob('a' + i, 2 * mib))]) {
    const { result, calls } = fixture(entries)
    await assert.rejects(result, diagnostic('TEMPLATE_TOO_LARGE'))
    assert.equal(calls.length, 2)
  }
  let n = 0
  await assert.rejects(fetchGithubTemplate(repository, () =>
    Response.json(n++ ? { truncated: true, tree: [] } : commit)), diagnostic('TEMPLATE_TOO_LARGE'))
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(1))
      controller.enqueue(Uint8Array.of(2))
      controller.close()
    },
  })
  await assert.rejects(fixture([blob('x')], () => new Response(stream)).result, diagnostic('TEMPLATE_TOO_LARGE'))
  await assert.rejects(fetchGithubTemplate(repository, () => new Response(new Uint8Array(2 * mib + 1))),
    diagnostic('TEMPLATE_TOO_LARGE'))
})

test('batch downloads stay bounded and ordered', async () => {
  let active = 0
  let peak = 0
  const files = Array.from({ length: 15 }, (_, i) => 'file-' + i)
  const { result } = fixture(files.map(path => blob(path)), async () => {
    peak = Math.max(peak, ++active)
    await new Promise(resolve => setTimeout(resolve, 1))
    active--
    return new Response('x')
  })
  assert.deepEqual([...(await result).files.keys()], files)
  assert.equal(peak, 6)
})

test('a failed download cancels the batch without requesting later files', async () => {
  const files = Array.from({ length: 10 }, (_, i) => blob('file-' + i))
  const { calls, result } = fixture(files, () => new Response(null, { status: 404 }))
  await assert.rejects(result, diagnostic('TEMPLATE_FETCH_FAILED'))
  assert.equal(calls.length, 2 + 6)
  assert.equal(calls[2].options.signal.aborted, true)
})

test('network failures, invalid metadata, altered refs and incomplete bodies omit URLs and server payloads', async () => {
  const bad = diagnostic('TEMPLATE_FETCH_FAILED')
  for (const status of [301, 403, 404, 429, 500])
    await assert.rejects(fetchGithubTemplate(repository, () => new Response('secret-value', { status })), bad)
  await assert.rejects(fetchGithubTemplate(repository, url => { throw Error(url + '?secret-value') }), bad)
  await assert.rejects(fetchGithubTemplate(repository, () => new Response('secret-value')), bad)
  await assert.rejects(fetchGithubTemplate(repository + '#' + tree, () => Response.json(commit)), bad)
  await assert.rejects(fetchGithubTemplate(repository, () => Response.json({ ...commit, sha: '../secret-value' })), bad)
  await assert.rejects(fixture([blob('x', -1)]).result, bad)
  await assert.rejects(fixture([blob('x', 2)]).result, bad)
  await assert.rejects(fixture([blob('x')], () => new Response('secret-value', { status: 404 })).result, bad)
})
