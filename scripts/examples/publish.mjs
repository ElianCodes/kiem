import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { older } from './plan.mjs'
import { targets } from './targets.mjs'

const branch = 'automation/kiem'
const versionPattern = /^\d+\.\d+\.\d+(?:-alpha(?:\.\d+)?)?$/
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}

// Don't pass installation credentials, global Git config or a target-controlled PATH to Git.
function git(root, args) {
  return execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: '/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
}

function changes(root, name, version, base, run) {
  const pattern = name === 'examples'
    ? /^(?:demos|integrations)\/[a-z0-9][a-z0-9-]*\/package(?:-lock)?\.json$/
    : /^package(?:-lock)?\.json$/
  requireThat(run(root, ['rev-parse', 'HEAD']).trim() === base, 'Wrong local base')
  requireThat(!run(root, ['ls-files', '--others', '--exclude-standard', '-z']), 'Unexpected untracked files')
  const diff = run(root, ['diff', '--raw', '--no-abbrev', '--no-ext-diff', '--no-textconv',
    '--no-renames', '-z', base, '--']).split('\0')
  const files = new Map()
  for (let i = 0; i < diff.length - 1; i += 2) {
    const path = diff[i + 1]
    requireThat(/^:100644 100644 [a-f0-9]{40} [a-f0-9]{40} M$/.test(diff[i]) && pattern.test(path),
      'Only existing package manifests and lockfiles may change')
    const file = join(realpathSync(root), path)
    const stat = lstatSync(file)
    requireThat(stat.isFile() && stat.nlink === 1 && realpathSync(file) === file && stat.size <= 2_000_000,
      'Unexpected manifest file')
    files.set(path, readFileSync(file, 'utf8'))
  }
  for (const path of files.keys()) {
    const prefix = path.slice(0, path.lastIndexOf('/') + 1)
    const pkg = files.get(prefix + 'package.json')
    const lock = files.get(prefix + 'package-lock.json')
    requireThat(pkg && lock, 'Each project requires both manifest and lockfile')
    if (path.endsWith('package.json')) {
      requireThat(JSON.parse(pkg).devDependencies?.kiem === 'npm:@kiemlabs/kiem@' + version &&
        JSON.parse(lock).packages?.['node_modules/kiem']?.version === version, 'Unexpected Kiem pin')
    }
  }
  return [...files].map(([path, content]) => ({ path, content, type: 'blob', mode: '100644' }))
}

export async function publish(folder, name, version, base, {
  request = fetch, token = process.env.GH_TOKEN, bot = process.env.GH_BOT, run = git,
} = {}) {
  requireThat(targets.includes(name) && versionPattern.test(version) && sha(base), 'Invalid release target')
  requireThat(token && /^[a-z0-9-]+(?:\[bot\])?$/i.test(bot ?? ''), 'Missing GitHub App credentials')
  const login = bot.endsWith('[bot]') ? bot : bot + '[bot]'
  const tree = changes(folder, name, version, base, run)
  if (!tree.length) return { status: 'current' }
  const repo = 'Kiemlabs/' + name
  async function api(path, method = 'GET', body, optional = false) {
    const response = await request('https://api.github.com/repos/' + repo + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2026-03-10' },
      body: body && JSON.stringify(body),
    })
    if (optional && response.status === 404) return null
    requireThat(response.ok, 'GitHub ' + method + ' failed with HTTP ' + response.status)
    return response.json()
  }
  async function head(ref) {
    const data = await api('/git/ref/heads/' + ref, 'GET', undefined, ref === branch)
    if (!data) return null
    requireThat(data.ref === 'refs/heads/' + ref && sha(data.object?.sha), 'Unexpected Git reference')
    return data.object.sha
  }
  async function verify(expected) {
    requireThat(await head('main') === base && await head(branch) === expected,
      'The target changed during planning. Retry on a fresh checkout.')
  }
  async function openPull() {
    const pulls = await api('/pulls?state=open&head=' + encodeURIComponent('Kiemlabs:' + branch))
    const [pr] = pulls
    requireThat(pulls.length === 0 || (pulls.length === 1 && pr.base?.ref === 'main' &&
      pr.head?.ref === branch && pr.head.repo?.full_name === repo && pr.user?.login === login &&
      !pr.auto_merge && Number.isSafeInteger(pr.number)), 'Unexpected pull request on automation branch')
    return pr
  }

  const previous = await head(branch)
  await verify(previous)
  const open = await openPull()
  requireThat(!open || previous, 'Pull request has no matching branch')
  const message = 'Update Kiem to ' + version + '\n\nKiem-Example-Base: ' + base
  let old
  if (previous) {
    const tip = await api('/commits/' + previous)
    old = tip.commit
    const marker = /^Update Kiem to (\S+)\n\nKiem-Example-Base: ([a-f0-9]{40})$/.exec(old?.message)
    const ours = actor => actor?.login === login && actor.type === 'Bot'
    // GitHub signs installation commits as web-flow. Require the exact
    // example app author and the signed base parent on that path as well.
    const hosted = tip.committer?.login === 'web-flow' && tip.committer.id === 19864447 &&
      tip.committer.type === 'User' && tip.author?.id === 375237722 &&
      old?.verification?.reason === 'valid' && marker &&
      tip.parents?.at(-1)?.sha === marker[2]
    requireThat(tip.sha === previous && ours(tip.author) && (ours(tip.committer) || hosted) &&
      old?.verification?.verified === true && marker && versionPattern.test(marker[1]),
      'Refusing to overwrite an unrecognised branch or a manual change')
    requireThat(!older(version, marker[1]), 'Refusing to downgrade the pending Kiem update')
  }
  const baseTree = run(folder, ['rev-parse', base + '^{tree}']).trim()
  requireThat(sha(baseTree), 'Missing base tree')
  const next = await api('/git/trees', 'POST', { base_tree: baseTree, tree })
  requireThat(sha(next.sha) && next.sha !== baseTree, 'Unexpected update tree')
  let revision = previous
  if (old?.tree?.sha !== next.sha || old.message !== message) {
    // Use main's full tree, not the previous PR tree. Keep the bot tip as a
    // parent so the ref update is fast-forward only, even after a squash merge.
    const parents = previous && previous !== base ? [previous, base] : [base]
    // Let GitHub attribute and sign the commit using the installation token.
    const commit = await api('/git/commits', 'POST', { message, tree: next.sha, parents })
    requireThat(sha(commit.sha), 'Missing commit ID')
    requireThat((await openPull())?.number === open?.number, 'Pull request changed during planning')
    await verify(previous)
    if (previous) await api('/git/refs/heads/' + branch, 'PATCH', { sha: commit.sha, force: false })
    else await api('/git/refs', 'POST', { sha: commit.sha, ref: 'refs/heads/' + branch })
    revision = commit.sha
  }
  await verify(revision)
  const existing = await openPull()
  requireThat(!open || existing?.number === open.number, 'Pull request changed during update')
  const pr = existing ?? await api('/pulls', 'POST', {
    head: branch, base: 'main', title: 'Update Kiem dependencies',
    body: 'Review the Kiem version and lockfile changes in the latest commit. Check the build and example tests before merging.',
  })
  requireThat(Number.isSafeInteger(pr.number), 'Missing pull request number')
  return { status: existing ? 'open' : 'created', number: pr.number, revision }
}

if (import.meta.main) {
  try {
    requireThat(process.argv.length === 6, 'Expected folder, target, version and base')
    console.log(JSON.stringify(await publish(...process.argv.slice(2))))
  } catch (error) {
    // Do not echo response bodies, file contents, subprocess errors or tokens.
    console.error(/^GitHub (?:GET|POST|PATCH) failed with HTTP \d{3}$/.test(error?.message)
      ? error.message : 'Example update stopped. Check the release pins, current main and automation branch ownership.')
    process.exitCode = 1
  }
}
