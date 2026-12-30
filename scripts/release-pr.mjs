// Plan a release with Git and the existing version updater. This runs before
// installing dependencies, including in the job that writes the bot branch.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { nextVersion, releasePackages, versionFiles } from './release.mjs'

const repo = 'Kiemlabs/kiem'
const [owner] = repo.split('/')
const bot = 'github-actions[bot]'
// Keep existing Actions proposals refreshable during the transition. A
// renamed App still has the same numeric bot account. Never trust a suffix.
function trustedAuthor(user, botId) {
  return user.login === bot || (user.type === 'Bot' && /^[1-9]\d*$/.test(botId) && String(user.id) === botId)
}

export function proposalIdentity(env, gh) {
  const { KIEM_RELEASE_APP_CLIENT_ID: client, KIEM_RELEASE_BOT_ID: id, APP_SLUG: slug } = env
  if (!client && !id && !slug) return
  assert.ok(client && id && slug && /^[a-z0-9-]+$/.test(slug), 'Incomplete release App configuration')
  const user = JSON.parse(gh('api', 'users/' + slug + '[bot]'))
  assert.ok(user.login === slug + '[bot]' && user.login !== bot && trustedAuthor(user, id),
    'Unexpected release App identity')
  return id
}

const branchFor = version => 'release/from-v' + version
const run = (cwd, command, args) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim()
const git = (cwd, ...args) => run(cwd, 'git', args)
const versionAt = (cwd, ref, file = 'package.json') => JSON.parse(git(cwd, 'show', ref + ':' + file)).version

function bumpFor(before, after) {
  const options = ['alpha', 'patch', 'minor', 'major']
  if (before.includes('-')) options.push('stable')
  const bump = options.find(bump => nextVersion(before, bump) === after)
  assert.ok(bump, 'Unexpected release version ' + after)
  return bump
}

function extensionChange(dir, tag) {
  const file = 'packages/vscode/package.json'
  const before = versionAt(dir, tag, file)
  const after = versionAt(dir, 'HEAD', file)
  const numeric = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
  assert.match(before, numeric)
  assert.match(after, numeric)
  if (before === after) return
  const parts = before.split('.')
  const next = after.split('.')
  const i = parts.findIndex((part, i) => part !== next[i])
  assert.ok(BigInt(next[i]) > BigInt(parts[i]), 'VS Code extension version must increase')
  return after
}

// Use the same deterministic edits to prepare a PR and check its merge. No
// timestamp, PR title, labels or mutable branch name determine what gets tagged.
function generate(dir, bump, options) {
  const { version: current, repository } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  // Only an existing proposal can use the original repository's commit links.
  const links = repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
  if (links !== 'https://github.com/' + repo)
    assert.ok(options?.historical && links === 'https://github.com/ElianCodes/kiem', 'Unexpected release repository')
  const base = 'v' + current
  git(dir, 'merge-base', '--is-ancestor', 'refs/tags/' + base, 'HEAD')
  const log = git(dir, 'log', '--first-parent', '--format=%H %s', base + '..HEAD')
  assert.ok(log, 'No changes since ' + base)
  const extension = extensionChange(dir, base)
  const { version, tag } = versionFiles(dir, bump, options)
  const path = join(dir, 'CHANGELOG.md')
  const previous = existsSync(path) ? readFileSync(path, 'utf8').replace(/^# Changelog\s*/, '') : ''
  const entries = log.split('\n').map(line => {
    const sha = line.slice(0, 40)
    const subject = line.slice(41).replace(/[\\\[\]<>*_~\x60]/g, '\\$&')
    return `- ${subject} ([${sha.slice(0, 8)}](${links}/commit/${sha}))`
  })
  writeFileSync(path, `# Changelog\n\n## ${version}\n\n${entries.join('\n')}\n` + (previous ? '\n' + previous : ''))
  git(dir, 'add', '-u')
  git(dir, 'add', 'CHANGELOG.md')
  return { version, tag, extension, tree: git(dir, 'write-tree') }
}

// Keep the checked-out main and its index untouched, including on retries.
function proposal(dir, parent, bump, options) {
  const scratch = mkdtempSync(join(tmpdir(), 'kiem-verify-'))
  try {
    git(dir, 'worktree', 'add', '--quiet', '--detach', scratch, parent)
    return generate(scratch, bump, options)
  } finally {
    if (existsSync(join(scratch, '.git'))) git(dir, 'worktree', 'remove', '--force', scratch)
    else rmSync(scratch, { recursive: true, force: true })
  }
}

function verifyTree(dir, commit, from, options) {
  const parent = commit + '^1'
  assert.equal(versionAt(dir, parent), from, 'Release branch is for a different version')
  const bump = bumpFor(from, versionAt(dir, commit))
  const expected = proposal(dir, parent, bump, options)
  assert.equal(git(dir, 'rev-parse', commit + '^{tree}'), expected.tree,
    'Release changes do not match the reviewed base. Refresh the release PR on main.')
  return { ...expected, bump }
}

// The push can arrive before GitHub indexes the PR or marks it merged. Only
// accept the PR that produced this exact commit, even if main has moved on.
async function mergedPull(sha, gh, wait) {
  const path = `repos/${repo}/commits/${sha}/pulls`
  for (let attempt = 0; attempt <= 6; attempt++) {
    if (attempt) await wait(10_000)
    const pages = JSON.parse(gh('api', path, '--paginate', '--slurp'))
    const matches = pages.flat().filter(pr => pr.merge_commit_sha === sha)
    assert.ok(matches.length <= 1, 'Multiple PRs claim merge commit ' + sha)
    if (!matches.length) continue
    const { number } = matches[0]
    assert.ok(Number.isSafeInteger(number))
    const pr = JSON.parse(gh('api', `repos/${repo}/pulls/${number}`))
    assert.equal(pr.number, number)
    if (pr.merged === true && pr.merge_commit_sha === sha) return pr
  }
  assert.fail('No merged PR found for version change at ' + sha + '. Check the merge and retry this run.')
}

export async function verifyPush(dir, sha, gh, wait = sleep, botId) {
  assert.equal(git(dir, 'rev-parse', 'HEAD'), sha, 'Checkout does not match the pushed commit')
  const from = versionAt(dir, 'HEAD^1')
  if (versionAt(dir, 'HEAD') === from) return
  const pr = await mergedPull(sha, gh, wait)
  assert.equal(pr.base.repo.full_name, repo)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.repo.full_name, repo)
  assert.ok(trustedAuthor(pr.user, botId), 'Unexpected release PR author')
  assert.equal(pr.head.ref, branchFor(from))
  const release = verifyTree(dir, 'HEAD', from)
  const tag = 'v' + release.version
  if (git(dir, 'tag', '--list', tag)) assert.equal(git(dir, 'rev-list', '-1', tag), sha, 'Tag already points elsewhere')
  return release
}

export function prepare(dir, choice, gh, botId) {
  const { version } = versionFiles(dir)
  const tag = 'v' + version
  // The release merge also produces a push. Wait for its tag rather than
  // making an empty next PR. The release workflow catches up later pushes.
  if (!git(dir, 'tag', '--list', tag)) return console.log('Waiting for release tag ' + tag)
  if (git(dir, 'rev-list', '-1', tag) === git(dir, 'rev-parse', 'HEAD')) return console.log('Nothing to release')
  const branch = branchFor(version)
  const ref = 'refs/heads/' + branch
  const remote = 'refs/remotes/origin/' + branch
  const old = git(dir, 'branch', '-r', '--list', 'origin/' + branch) ? git(dir, 'rev-parse', remote) : ''
  const pulls = JSON.parse(gh('api', `repos/${repo}/pulls?state=open&base=main&head=${owner}:${branch}`))
  assert.ok(pulls.length <= 1)
  const [pr] = pulls
  if (pr) {
    assert.ok(trustedAuthor(pr.user, botId), 'Refusing to overwrite a manually managed PR')
    assert.equal(pr.head.sha, old, 'Release branch changed during checkout')
  }
  // Reconstruct a pre-transfer proposal only to recover its reviewed bump.
  // New proposals and actual releases always use today's owner and npm scope.
  const prior = old && verifyTree(dir, old, version, { historical: true })
  const bump = choice === 'auto' ? prior?.bump ?? (version.includes('-') ? 'alpha' : 'patch') : choice
  assert.ok(['alpha', 'stable', 'patch', 'minor', 'major'].includes(bump))
  const plan = proposal(dir, 'HEAD', bump)
  const title = 'Release Kiem v' + plan.version
  const body = [
    'Review the changelog and version changes. Merging this PR publishes the tested merge commit.',
    '', '- npm + GitHub Release: ' + releasePackages(dir).map(pkg => '`' + pkg.name + '`').join(', ')
      + ' ' + plan.version + ' (`' + plan.tag + '`)',
    ...(plan.tag === 'alpha' ? ['  The `latest` tag also tracks alpha until a stable release is available.'] : []),
    plan.extension ? '- VS Code Marketplace: `kiem-build.kiem` ' + plan.extension : '- VS Code Marketplace: unchanged',
    '', 'Use **Prepare version** on main to change the bump. Keep feature work in separate PRs.',
  ].join('\n')
  if (plan.tree !== prior?.tree) {
    const commit = git(dir, '-c', 'user.name=' + bot, '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit-tree', plan.tree, '-p', 'HEAD', '-m', title)
    git(dir, 'push', '--force-with-lease=' + ref + ':' + old, 'origin', commit + ':' + ref)
  }
  if (!pr) gh('pr', 'create', '--base', 'main', '--head', branch, '--title', title, '--body', body)
  else if (pr.title !== title || pr.body !== body)
    gh('api', '--method', 'PATCH', `repos/${repo}/pulls/${pr.number}`, '-f', 'title=' + title, '-f', 'body=' + body)
  console.log(title + ' · ' + branch)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.cwd()
  const env = process.env
  const gh = (...args) => run(dir, 'gh', args)
  assert.equal(env.GITHUB_REPOSITORY, repo)
  assert.equal(env.GITHUB_REF, 'refs/heads/main')
  if (process.argv[2] === 'prepare') {
    prepare(dir, process.argv[3] || 'auto', gh, proposalIdentity(env, gh))
  } else {
    assert.equal(process.argv[2], 'verify')
    assert.equal(env.GITHUB_EVENT_NAME, 'push')
    const release = await verifyPush(dir, env.GITHUB_SHA, gh, sleep, env.KIEM_RELEASE_BOT_ID)
    if (release) {
      const { version, tag, extension } = release
      appendFileSync(env.GITHUB_OUTPUT, `publish=true\nversion=${version}\ntag=${tag}\nextension=${extension ?? ''}\n`)
    } else {
      console.log('Package version unchanged. Nothing to publish.')
      appendFileSync(env.GITHUB_OUTPUT, 'publish=false\n')
    }
  }
}
