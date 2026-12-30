import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { nextVersion, releasePackages, versionFiles } from '../scripts/release.mjs'
import { prepare, proposalIdentity, verifyPush } from '../scripts/release-pr.mjs'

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
  const optional = releasePackages().slice(1, -1).map(pkg => pkg.path + '/package.json')
  for (const file of ['scripts/release-packages.json', ...optional,
    'package.json', 'package-lock.json', 'packages/create-kiem/package.json', 'packages/vscode/package.json',
    'README.md', 'packages/create-kiem/README.md', 'starter/src/pages/index.kiem', 'starter/src/pages/guide.kiem',
    'starter/src/content/guide.md', 'site/src/components/SiteHeader.kiem', 'site/src/pages/index.kiem',
    'site/src/content/docs/getting-started.md', 'site/src/content/docs/cli.md', 'site/src/content/docs/runtimes.md',
    'site/src/content/docs/troubleshooting.md']) {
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
  const repo = { full_name: 'Kiemlabs/kiem' }
  const pr = { user: { login: 'github-actions[bot]' }, number: 42, base: { ref: 'main', repo }, head: { ref: branch, repo } }
  const verify = (patch = {}, pages, botId) => {
    const sha = head()
    const list = pages ?? [[{ number: pr.number, merge_commit_sha: sha }]]
    return verifyPush(dir, sha, (...args) => {
      if (args[1].includes('/commits/')) {
        assert.deepEqual(args, ['api', `repos/Kiemlabs/kiem/commits/${sha}/pulls`, '--paginate', '--slurp'])
        return JSON.stringify(list)
      }
      assert.deepEqual(args, ['api', 'repos/Kiemlabs/kiem/pulls/42'])
      return JSON.stringify({ ...pr, merged: true, merge_commit_sha: sha, ...patch })
    }, () => {}, botId)
  }
  function gh(...args) {
    if (args[0] === 'api' && args[1].includes('pulls?')) {
      assert.equal(args[1], 'repos/Kiemlabs/kiem/pulls?state=open&base=main&head=Kiemlabs:' + branch)
      if (!pr.title) return '[]'
      pr.head.sha = git('rev-parse', 'origin/' + branch)
      return JSON.stringify([pr])
    }
    if (args[0] === 'pr') {
      assert.equal(args[1], 'create')
      assert.equal(args[args.indexOf('--head') + 1], branch)
      assert.equal(pr.title, undefined, 'The same release must reuse the existing PR')
      pr.title = args[args.indexOf('--title') + 1]
      pr.body = args[args.indexOf('--body') + 1]
    } else {
      assert.ok(args.includes('PATCH') && args.includes('repos/Kiemlabs/kiem/pulls/42'))
      pr.title = args.find(arg => arg.startsWith('title=')).slice(6)
      pr.body = args.find(arg => arg.startsWith('body=')).slice(5)
    }
  }
  return { dir, git, head, commit, verify, pr, current, gh, read, branch }
}

test('main changes refresh one proposal without tags, and only its exact merge is eligible', async t => {
  const { dir, git, head, commit, verify, pr, current, gh, read, branch } = project(t)
  const nothing = () => assert.fail('Unexpected GitHub request')
  prepare(dir, 'auto', nothing)
  commit('First feature')
  const base = head()
  assert.equal(await verifyPush(dir, base, nothing), undefined)
  prepare(dir, 'auto', gh)
  const bump = current.includes('-') ? 'alpha' : 'patch'
  const version = nextVersion(current, bump)
  assert.equal(read('package.json').version, current, 'Never bump main directly')
  assert.equal(JSON.parse(git('show', 'origin/' + branch + ':package.json')).version, version)
  assert.equal(pr.title, 'Release Kiem v' + version)
  assert.match(pr.body, /Marketplace: unchanged/)
  assert.equal(pr.body.includes('tracks alpha'), bump === 'alpha')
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
  const info = await verify()
  assert.equal(info.extension, extension.version)
  assert.equal(info.version, version)
  for (const patch of [
    { merged: false }, { user: { login: 'someone' } }, { merge_commit_sha: latest },
    { head: { ...pr.head, ref: 'feature' } }, { head: { ...pr.head, repo: { full_name: 'fork/kiem' } } },
    { base: { ...pr.base, ref: 'develop' } }, { base: { ...pr.base, repo: { full_name: 'fork/kiem' } } },
    { base: { ...pr.base, repo: { full_name: 'ElianCodes/kiem' } } },
    { head: { ...pr.head, repo: { full_name: 'ElianCodes/kiem' } } },
  ]) await assert.rejects(verify(patch))
  await assert.rejects(verifyPush(dir, latest, nothing), /Checkout does not match/)
  prepare(dir, 'auto', nothing) // release push before the tag exists
  git('tag', 'v' + version)
  prepare(dir, 'auto', nothing) // no changes since the release
  assert.equal((await verify()).version, version, 'Same-commit retry')
  git('tag', '-f', 'v' + version, latest)
  await assert.rejects(verify(), /Tag already points elsewhere/)
})

test('a version change waits for a merged PR associated with the exact push', async t => {
  const { dir, git, head, commit, verify, pr, gh, branch } = project(t)
  commit('Feature')
  const base = head()
  prepare(dir, 'auto', gh)
  git('merge', '--squash', 'origin/' + branch)
  commit('Squash release')
  const sha = head()
  const other = { number: 41, merge_commit_sha: base }
  const match = { number: pr.number, merge_commit_sha: sha }
  await assert.rejects(verify({}, [[]]), /No merged PR/)
  await assert.rejects(verify({}, [[other]]), /No merged PR/)
  await assert.rejects(verify({}, [[match], [{ ...match, number: 43 }]]), /Multiple PRs/)
  let retries = 0
  const info = await verifyPush(dir, sha, (command, path) => {
    if (path.includes('/commits/')) return JSON.stringify(retries ? [[other], [match]] : [[]])
    return JSON.stringify({ ...pr, merged: retries > 1, merge_commit_sha: sha })
  }, () => { retries++ })
  assert.equal(retries, 2)
  assert.equal(info.extension, undefined)
})

test('an explicit bump persists across updates and unreviewed content fails closed', async t => {
  const { dir, git, head, commit, verify, current, gh, branch } = project(t)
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
  assert.equal((await verify()).extension, undefined)
  writeFileSync(join(dir, 'unexpected'), 'unreviewed')
  git('add', 'unexpected')
  git('commit', '--amend', '--no-edit')
  await assert.rejects(verify(), /do not match/)
})

test('a pre-transfer proposal can be refreshed under the new scope but cannot publish', async t => {
  const { dir, git, head, commit, verify, current, gh, branch, pr, read } = project(t)
  // Seed the remote bot branch as it existed before both the repo and npm move.
  const files = ['package.json', 'packages/create-kiem/package.json', 'package-lock.json']
  const restore = () => git('restore', '--source', 'v' + current, '--', ...files)
  function legacyNames() {
    for (const file of files) {
      const path = join(dir, file)
      writeFileSync(path, readFileSync(path, 'utf8')
        .replaceAll('Kiemlabs/kiem', 'ElianCodes/kiem').replaceAll('@kiemlabs/kiem', '@eliancodes/kiem'))
    }
  }
  legacyNames()
  commit('Before transfer')
  const before = head()
  restore()
  const { version } = versionFiles(dir, 'minor')
  legacyNames()
  const subject = `- Before transfer ([${before.slice(0, 8)}](https://github.com/ElianCodes/kiem/commit/${before}))`
  writeFileSync(join(dir, 'CHANGELOG.md'), `# Changelog\n\n## ${version}\n\n${subject}\n`)
  pr.title = 'Release Kiem v' + version
  pr.body = 'Release @eliancodes/kiem'
  commit(pr.title)
  git('push', '-q', 'origin', 'HEAD:refs/heads/' + branch)
  assert.equal(read('package-lock.json').packages['packages/create-kiem'].dependencies.kiem, 'npm:@eliancodes/kiem@' + version)
  await assert.rejects(verify(), /Unexpected release repository/)
  const remote = 'origin/' + branch

  git('switch', '-q', '--detach', before)
  restore()
  commit('Transfer to Kiemlabs')
  const after = head()
  prepare(dir, 'auto', gh)
  assert.ok(pr.body.includes('@kiemlabs/kiem'))
  assert.ok(!pr.body.includes('tracks alpha'))
  const log = git('show', remote + ':CHANGELOG.md')
  for (const sha of [before, after]) assert.ok(log.includes('https://github.com/Kiemlabs/kiem/commit/' + sha))
  git('merge', '--no-ff', '-m', 'Merge refreshed proposal', remote)
  assert.equal((await verify()).version, nextVersion(current, 'minor'))
  assert.equal(read('package.json').name, '@kiemlabs/kiem')
  assert.equal(read('packages/create-kiem/package.json').dependencies.kiem, 'npm:@kiemlabs/kiem@' + version)
  assert.equal(read('package-lock.json').packages['packages/create-kiem'].dependencies.kiem, 'npm:@kiemlabs/kiem@' + version)
})

test('an existing pre-Markdown release PR can be refreshed without publishing its old tree', async t => {
  const { dir, git, head, commit, verify, current, gh, branch, pr } = project(t)
  const docs = ['starter/src/content/guide.md', 'site/src/content/docs']
  const former = ['starter/src/components/Guide.kiem', 'site/src/shared/reference.ts']
  git('rm', '-q', '-r', ...docs)
  for (const file of former) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), 'npm create kiem my-site\nnpm view create-kiem@alpha version\n')
  }
  commit('Existing proposal')
  const before = head()
  assert.throws(() => versionFiles(dir, 'minor'), /guide\.md/)
  const { version } = versionFiles(dir, 'minor', { historical: true })
  const subject = '- Existing proposal ([' + before.slice(0, 8) + '](https://github.com/Kiemlabs/kiem/commit/' + before + '))'
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## ' + version + '\n\n' + subject + '\n')
  pr.title = 'Release Kiem v' + version
  commit(pr.title)
  git('push', '-q', 'origin', 'HEAD:refs/heads/' + branch)
  await assert.rejects(verify(), /guide\.md/)
  git('switch', '-q', '--detach', before)
  git('rm', '-q', ...former)
  git('restore', '--source', 'v' + current, '--', ...docs)
  commit('Migrate documentation')
  prepare(dir, 'auto', gh)
  git('merge', '--no-ff', '-m', 'Merge refreshed Markdown proposal', 'origin/' + branch)
  assert.equal((await verify()).version, version)
  assert.match(readFileSync(join(dir, docs[0]), 'utf8'), /create-kiem@latest/)
})

test('the configured release App can refresh and merge only a verified proposal', async t => {
  const { dir, git, head, commit, verify, pr, current, gh, branch } = project(t)
  const env = { KIEM_RELEASE_APP_CLIENT_ID: 'client', KIEM_RELEASE_BOT_ID: '12345', APP_SLUG: 'release-agent' }
  const user = { login: 'release-agent[bot]', type: 'Bot', id: 12345 }
  const noRequest = () => assert.fail('Unexpected identity request')
  assert.equal(proposalIdentity({}, noRequest), undefined)
  for (const key of Object.keys(env))
    assert.throws(() => proposalIdentity({ ...env, [key]: '' }, noRequest), /Incomplete/)
  for (const patch of [{ id: 12346 }, { type: 'User' }, { login: 'other[bot]' }])
    assert.throws(() => proposalIdentity(env, () => JSON.stringify({ ...user, ...patch })), /Unexpected/)
  const id = proposalIdentity(env, (...args) => {
    assert.deepEqual(args, ['api', 'users/release-agent[bot]'])
    return JSON.stringify(user)
  })
  commit('First feature')
  const base = head()
  prepare(dir, 'auto', gh)
  git('switch', '-q', '--detach', base)
  commit('Next feature')
  // An existing Actions PR retains its author even after an App refresh.
  prepare(dir, 'auto', gh, id)
  pr.user = user
  assert.throws(() => prepare(dir, 'auto', gh, '9999'), /Refusing to overwrite/)
  prepare(dir, 'auto', gh, id)
  git('merge', '--squash', 'origin/' + branch)
  commit('Publish a reviewed release')
  assert.equal((await verify({}, undefined, id)).version, nextVersion(current, current.includes('-') ? 'alpha' : 'patch'))
  await assert.rejects(verify(), /Unexpected release PR author/)
  await assert.rejects(verify({ user: { ...user, type: 'User' } }, undefined, id), /Unexpected release PR author/)
  await assert.rejects(verify({ user: { ...user, id: 12346 } }, undefined, id), /Unexpected release PR author/)
})
