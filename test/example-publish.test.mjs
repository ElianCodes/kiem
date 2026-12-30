import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publish } from '../scripts/examples/publish.mjs'

const base = 'a'.repeat(40)
const baseTree = 'b'.repeat(40)
const branch = 'automation/kiem'
const version = '0.0.1-alpha.9'

function fixture(t, name = 'starter-blog') {
  const dir = mkdtempSync(join(tmpdir(), 'kiem-update-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefix = name === 'examples' ? 'demos/forms/' : ''
  mkdirSync(join(dir, prefix), { recursive: true })
  const paths = ['package.json', 'package-lock.json'].map(file => prefix + file)
  writeFileSync(join(dir, paths[0]), JSON.stringify({ devDependencies: { kiem: 'npm:@kiemlabs/kiem@' + version } }))
  writeFileSync(join(dir, paths[1]), JSON.stringify({ packages: { 'node_modules/kiem': { version } } }))
  const run = (_, args) => {
    if (args[0] === 'rev-parse') {
      if (args[1] === 'HEAD') return base
      assert.equal(args[1], base + '^{tree}')
      return baseTree
    }
    if (args[0] === 'ls-files') return ''
    assert.equal(args[0], 'diff')
    assert.equal(args.at(-2), base)
    return paths.map(path => ':100644 100644 ' + base + ' ' + '0'.repeat(40) + ' M\0' + path + '\0').join('')
  }
  const repo = 'Kiemlabs/' + name
  const root = 'https://api.github.com/repos/' + repo
  const state = { main: base, writes: [], paths, nextTree: 'c'.repeat(40), nextCommit: 'd'.repeat(40) }
  const request = async (url, init) => {
    assert.ok(url.startsWith(root + '/'))
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.Authorization, 'Bearer private')
    const path = url.slice(root.length)
    const body = init.body && JSON.parse(init.body)
    if (init.method !== 'GET') state.writes.push(path)
    if (path.startsWith('/git/ref/heads/')) {
      const ref = path.slice('/git/ref/heads/'.length)
      const id = ref === 'main' ? state.main : state.tip
      return id ? Response.json({ ref: 'refs/heads/' + ref, object: { sha: id } }) : new Response(null, { status: 404 })
    }
    if (path.startsWith('/pulls?')) return Response.json(state.pr ? [state.pr] : [])
    if (path.startsWith('/commits/')) return Response.json(state.commit)
    if (path === '/git/trees') {
      assert.equal(body.base_tree, baseTree)
      assert.deepEqual(body.tree.map(f => f.path), paths)
      return Response.json({ sha: state.nextTree })
    }
    if (path === '/git/commits') {
      assert.deepEqual(body.parents, state.tip ? [state.tip, base] : [base])
      assert.deepEqual(Object.keys(body).sort(), ['message', 'parents', 'tree'])
      const bot = { login: 'garden[bot]', type: 'Bot' }
      state.commit = { sha: state.nextCommit, author: bot, committer: bot,
        commit: { message: body.message, tree: { sha: body.tree }, verification: { verified: true } } }
      if (state.race) state.race()
      return Response.json({ sha: state.nextCommit })
    }
    if (path === '/git/refs' || path === '/git/refs/heads/' + branch) {
      if (state.tip) {
        assert.equal(init.method, 'PATCH')
        assert.equal(body.force, false)
      } else assert.equal(body.ref, 'refs/heads/' + branch)
      state.tip = body.sha
      return Response.json({})
    }
    if (path === '/pulls') {
      assert.equal(body.base, 'main')
      assert.equal(body.head, branch)
      state.pr = { number: 12, user: { login: 'garden[bot]' }, base: { ref: 'main' },
        head: { ref: branch, repo: { full_name: repo } } }
      return Response.json(state.pr)
    }
    assert.fail('Unexpected GitHub route')
  }
  state.publish = (options = {}) => publish(dir, name, version, base,
    { run, request, token: 'private', bot: 'garden', ...options })
  return state
}

test('creates one PR, retries without another commit and fast-forwards changed files', async t => {
  const state = fixture(t)
  assert.equal((await state.publish()).status, 'created')
  assert.deepEqual(state.writes, ['/git/trees', '/git/commits', '/git/refs', '/pulls'])
  state.writes.length = 0
  assert.equal((await state.publish()).number, 12)
  assert.deepEqual(state.writes, ['/git/trees'])
  state.nextTree = 'e'.repeat(40)
  state.nextCommit = 'f'.repeat(40)
  assert.equal((await state.publish()).number, 12)
  assert.deepEqual(state.writes.slice(1), ['/git/trees', '/git/commits', '/git/refs/heads/' + branch])
})

test('recovers after the branch was pushed but the PR was not opened', async t => {
  const state = fixture(t, 'examples')
  await state.publish()
  state.pr = undefined
  state.writes.length = 0
  assert.equal((await state.publish()).status, 'created')
  assert.deepEqual(state.writes, ['/git/trees', '/pulls'])
})

test('rerunning an older release never downgrades a pending update', async t => {
  const state = fixture(t)
  await state.publish()
  state.writes.length = 0
  const message = state.commit.commit.message
  for (const newer of ['0.0.1-alpha.10', '0.0.1', '0.0.2-alpha']) {
    state.commit.commit.message = message.replace(version, newer)
    await assert.rejects(state.publish(), /downgrade/)
  }
  assert.deepEqual(state.writes, [])
})

test('leaves manual edits and pending auto-merge alone', async t => {
  const state = fixture(t)
  await state.publish()
  state.writes.length = 0
  state.pr.auto_merge = {}
  await assert.rejects(state.publish(), /Unexpected pull request/)
  state.pr.auto_merge = null
  state.commit.commit.verification.verified = false
  await assert.rejects(state.publish(), /manual change/)
  state.commit.commit.verification.verified = true
  const bot = state.commit.author
  state.commit.author = { login: 'owner', type: 'User' }
  await assert.rejects(state.publish(), /manual change/)
  state.commit.author = bot
  state.commit.committer = { login: 'owner', type: 'User' }
  await assert.rejects(state.publish(), /manual change/)
  assert.deepEqual(state.writes, [])
})

test('a GitHub-signed example update keeps its app author and recorded base', async t => {
  const state = fixture(t)
  await state.publish()
  state.writes.length = 0
  state.pr = undefined
  const tip = state.commit
  tip.author = { login: 'garden[bot]', type: 'Bot', id: 375237722 }
  tip.committer = { login: 'web-flow', type: 'User', id: 19864447 }
  tip.commit.verification.reason = 'valid'
  tip.parents = [{ sha: base }]
  for (const [object, key, wrong] of [
    [tip.author, 'login', 'different[bot]'], [tip.author, 'id', 11], [tip.author, 'type', 'User'],
    [tip.committer, 'id', 21], [tip.committer, 'login', 'other'], [tip.commit.verification, 'verified', false],
    [tip.commit.verification, 'reason', 'invalid'], [tip.parents[0], 'sha', 'f'.repeat(40)],
  ]) {
    const saved = object[key]
    object[key] = wrong
    await assert.rejects(state.publish(), /manual change/)
    object[key] = saved
  }
  assert.deepEqual(state.writes, [])
  state.nextTree = 'e'.repeat(40)
  state.nextCommit = 'f'.repeat(40)
  assert.equal((await state.publish()).status, 'created')
  assert.deepEqual(state.writes, ['/git/trees', '/git/commits', '/git/refs/heads/' + branch, '/pulls'])
})

test('stale base and mid-publish changes cannot advance a branch', async t => {
  for (const key of ['main', 'tip']) {
    const state = fixture(t)
    state.race = () => { state[key] = 'f'.repeat(40) }
    await assert.rejects(state.publish(), /target changed/)
    assert.deepEqual(state.writes, ['/git/trees', '/git/commits'])
  }
  const state = fixture(t)
  state.main = 'f'.repeat(40)
  await assert.rejects(state.publish(), /target changed/)
  assert.deepEqual(state.writes, [])
})

test('rejects other repositories and extra files before making writes', async t => {
  await assert.rejects(fixture(t, 'kiem').publish(), /Invalid release target/)
  const state = fixture(t, 'examples')
  state.paths.push('demos/forms/src/pages/index.kiem')
  await assert.rejects(state.publish(), /Only existing/)
  assert.deepEqual(state.writes, [])
})

test('does not echo the API error response', async t => {
  const state = fixture(t)
  await assert.rejects(state.publish({ request: async () => new Response('private', { status: 403 }) }),
    { message: 'GitHub GET failed with HTTP 403' })
})

test('a clean checkout makes no network requests', async t => {
  const state = fixture(t)
  state.paths.length = 0
  const current = await state.publish({ request: async () => assert.fail('Unexpected request') })
  assert.equal(current.status, 'current')
})
