import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { nextVersion } from '../scripts/release.mjs'
import { prepare, verifyMerge } from '../scripts/release-pr.mjs'

// A real local remote, tags and merges. Only the GitHub PR API is simulated.
function project(t) {
  const temp = mkdtempSync(join(tmpdir(), 'kiem-release-pr-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const dir = join(temp, 'source')
  mkdirSync(dir)
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  git('init', '--bare', '-b', 'main', join(temp, 'remote'))
  git('remote', 'add', 'origin', join(temp, 'remote'))
  for (const file of ['package.json', 'package-lock.json', 'packages/create-kiem/package.json', 'packages/vscode/package.json',
    'README.md', 'packages/create-kiem/README.md', 'starter/src/pages/index.kiem', 'starter/src/pages/guide.kiem',
    'starter/src/components/Guide.kiem', 'site/src/components/SiteHeader.kiem', 'site/src/pages/index.kiem',
    'site/src/shared/reference.ts']) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    copyFileSync(new URL('../' + file, import.meta.url), join(dir, file))
  }
  const read = path => JSON.parse(readFileSync(join(dir, path), 'utf8'))
  const current = read('package.json').version
  const branch = 'release/from-v' + current
  const head = () => git('rev-parse', 'HEAD')
  const commit = message => {
    git('add', '.')
    git('commit', '--allow-empty', '-m', message)
  }
  commit('Previously published')
  git('tag', 'v' + current)
  const repo = { full_name: 'ElianCodes/kiem' }
  const pr = { user: { login: 'github-actions[bot]' }, number: 42, base: { ref: 'main', repo }, head: { ref: branch, repo } }
  const event = () => ({ action: 'closed', pull_request: { ...pr, merged: true, merge_commit_sha: head() } })
  let opens = 0
  function gh(...args) {
    if (args[0] === 'api' && args[1].includes('pulls?')) {
      if (!opens) return '[]'
      pr.head.sha = git('rev-parse', 'origin/' + branch)
      return JSON.stringify([pr])
    }
    if (args[0] === 'pr') {
      assert.equal(args[1], 'create')
      assert.equal(args[args.indexOf('--head') + 1], branch)
      assert.equal(++opens, 1)
      pr.title = args[args.indexOf('--title') + 1]
      pr.body = args[args.indexOf('--body') + 1]
    } else {
      assert.ok(args.includes('PATCH') && args.includes('repos/ElianCodes/kiem/pulls/42'))
      pr.title = args.find(arg => arg.startsWith('title=')).slice(6)
      pr.body = args.find(arg => arg.startsWith('body=')).slice(5)
    }
  }
  return { dir, git, head, commit, event, pr, current, gh, read, branch }
}

test('main changes refresh one proposal without tags, and only its exact merge is eligible', t => {
  const { dir, git, head, commit, event, pr, current, gh, read, branch } = project(t)
  const nothing = () => assert.fail('Unexpected GitHub request')
  prepare(dir, 'auto', nothing)
  commit('First feature')
  const base = head()
  prepare(dir, 'auto', gh)
  const bump = current.includes('-') ? 'alpha' : 'patch'
  const version = nextVersion(current, bump)
  assert.equal(read('package.json').version, current, 'Never bump main directly')
  assert.equal(JSON.parse(git('show', 'origin/' + branch + ':package.json')).version, version)
  assert.equal(pr.title, 'Release Kiem v' + version)
  assert.match(pr.body, /Marketplace: unchanged/)
  git('switch', '-q', '--detach', base)
  const extension = read('packages/vscode/package.json')
  extension.version = nextVersion(extension.version, 'patch')
  writeFileSync(join(dir, 'packages/vscode/package.json'), JSON.stringify(extension))
  commit('Second feature')
  const latest = head()
  prepare(dir, 'auto', gh)
  const proposal = git('rev-parse', 'origin/' + branch)
  assert.ok(pr.body.includes(extension.version))
  assert.equal(git('tag', '--list'), 'v' + current)
  const log = git('show', proposal + ':CHANGELOG.md')
  assert.match(log, /Second feature/)
  assert.match(log, /First feature/)
  git('switch', '-q', '--detach', latest)
  prepare(dir, 'auto', gh)
  assert.equal(git('rev-parse', 'origin/' + branch), proposal, 'Retry must not rewrite a matching PR')
  git('switch', '-q', '--detach', latest)
  git('merge', '--no-ff', '-m', 'Merge release proposal', proposal)
  const info = verifyMerge(dir, event(), head())
  assert.equal(info.extension, extension.version)
  assert.equal(info.version, version)
  const merged = event().pull_request
  for (const patch of [
    { merged: false }, { user: { login: 'someone' } }, { merge_commit_sha: latest },
    { head: { ...pr.head, ref: 'feature' } }, { head: { ...pr.head, repo: { full_name: 'fork/kiem' } } },
    { base: { ...pr.base, ref: 'develop' } },
  ]) assert.throws(() => verifyMerge(dir, { action: 'closed', pull_request: { ...merged, ...patch } }, head()))
  prepare(dir, 'auto', nothing) // release push before the tag exists
  git('tag', 'v' + version)
  prepare(dir, 'auto', nothing) // no changes since the release
  assert.equal(verifyMerge(dir, event(), head()).version, version, 'Same-commit retry')
})

test('an explicit bump persists across updates and unreviewed content fails closed', t => {
  const { dir, git, head, commit, event, current, gh, branch } = project(t)
  commit('One')
  const original = head()
  prepare(dir, 'minor', gh)
  git('switch', '-q', '--detach', original)
  commit('Two')
  const base = head()
  prepare(dir, 'auto', gh)
  assert.equal(JSON.parse(git('show', 'origin/' + branch + ':package.json')).version, nextVersion(current, 'minor'))
  const proposal = git('rev-parse', 'origin/' + branch)
  git('switch', '-q', '--detach', base)
  git('merge', '--squash', proposal)
  commit('Squash release')
  assert.equal(verifyMerge(dir, event(), head()).extension, undefined)
  writeFileSync(join(dir, 'unexpected'), 'unreviewed')
  git('add', 'unexpected')
  git('commit', '--amend', '--no-edit')
  assert.throws(() => verifyMerge(dir, event(), head()), /do not match/)
})
