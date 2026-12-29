import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DiagnosticError, issue } from './diagnostic.js'
import { lockfiles, projectManifest, resolveFeature, type Extracted, type featurePlan, type Manager } from './feature-packages.js'

export type Installer = (root: string, manager: Manager) => void

// Only fixed commands, never shell input from project settings. Deno disables
// lifecycle scripts by default. Yarn Classic and Berry have different flags.
const install: Installer = (root, manager) => {
  const args = ['install']
  if (manager === 'npm') args.push('--workspaces=false')
  if (manager === 'pnpm') args.push('--ignore-workspace')
  if (manager !== 'deno' && manager !== 'yarn') args.push('--ignore-scripts')
  const shim = process.platform === 'win32' && ['npm', 'pnpm', 'yarn'].includes(manager)
  const result = spawnSync(shim ? 'cmd.exe' : manager, shim ? ['/d', '/c', manager, ...args] : args, {
    cwd: root, stdio: 'ignore', timeout: 120000,
    env: { ...process.env, YARN_ENABLE_SCRIPTS: 'false', YARN_IGNORE_SCRIPTS: 'true' },
  })
  if (result.error || result.status !== 0) throw new Error('Installation failed')
}

function snapshot(root: string, file: string) {
  const path = join(root, file)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isFile())
    throw issue('UNSAFE_INSTALL_TARGET', 'scaffold', 'Expected a regular project file.', { file })
  return { path, file, mode: stat?.mode, bytes: stat && readFileSync(path) }
}

function replace(path: string, bytes: string | Buffer, mode?: number) {
  const temp = path + '.' + randomUUID()
  writeFileSync(temp, bytes, { flag: 'wx', mode })
  try {
    renameSync(temp, path)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

// An install inside a workspace can mutate a lockfile outside the project.
// Leave that update to the workspace manager and verify the result on retry.
function checkBoundary(root: string) {
  for (let dir = dirname(resolve(root)); ; dir = dirname(dir)) {
    const file = join(dir, 'package.json')
    if (existsSync(join(dir, 'pnpm-workspace.yaml')) ||
        (existsSync(file) && projectManifest(dir).workspaces))
      throw issue('WORKSPACE_INSTALL', 'scaffold', 'This install may change a workspace outside the project.', {
        file: 'package.json', hint: 'Install the requested packages in this workspace first, then repeat kiem add.',
      })
    if (dir === dirname(dir)) return
  }
}

export function prepareInstall(root: string, plan: ReturnType<typeof featurePlan>, registry?: Extracted) {
  const manager = plan.packageManager!
  const manifest = projectManifest(root)
  const requested: string[] = []
  let changed = false
  for (const pkg of plan.providers) {
    if (pkg.source !== 'package') continue
    const { name, version } = pkg
    try {
      resolveFeature(root, pkg.feature, registry)
      continue
    } catch (error) {
      if (!(error instanceof DiagnosticError) ||
          !['MISSING_INTEGRATION', 'INCOMPATIBLE_INTEGRATION'].includes(error.diagnostic.code)) throw error
    }
    const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
    const declared = fields.filter(field => Object.hasOwn(manifest[field] ?? {}, name))
    if (declared.length) {
      if (declared.length !== 1 || !['dependencies', 'devDependencies'].includes(declared[0]) ||
          manifest[declared[0]][name] !== version)
        throw issue('INTEGRATION_VERSION_CONFLICT', 'scaffold', 'A different dependency is already declared for ' + name + '.', {
          file: 'package.json', hint: `Review the existing entry and install ${name}@${version} before retrying.`,
        })
    } else {
      (manifest.devDependencies ??= {})[name] = version
      changed = true
    }
    requested.push(name + '@' + version)
  }
  if (!requested.length) return
  checkBoundary(root)
  const original = snapshot(root, 'package.json')
  const config = snapshot(root, 'kiem.config.json')
  const locks = lockfiles[manager].map(file => snapshot(root, file))
  const lock = locks.find(file => file.bytes)?.file ?? locks[0].file
  const files = [...(changed ? ['package.json'] : []), lock]
  function apply(commit: () => void, run: Installer = install) {
    try {
      if (changed) replace(original.path, JSON.stringify(manifest, null, 2) + '\n', original.mode)
      run(root, manager)
      for (const pkg of plan.providers) resolveFeature(root, pkg.feature, registry)
      // No config change until the entire dependency set is usable.
      const current = snapshot(root, config.file)
      if (current.bytes ? !config.bytes?.equals(current.bytes) : config.bytes) throw new Error('Config changed')
      commit()
    } catch {
      const failed: string[] = []
      for (const file of [original, ...locks]) {
        try {
          const current = snapshot(root, file.file)
          if (file.bytes) {
            if (!current.bytes?.equals(file.bytes)) replace(file.path, file.bytes, file.mode)
          } else if (current.bytes) unlinkSync(file.path)
        } catch { failed.push(file.file) }
      }
      // Never forward package manager output or exceptions. They may contain credentials.
      const reason = failed.length ? 'Could not restore ' + failed.join(', ') + '.' : 'Restored the original package files.'
      throw issue('INTEGRATION_INSTALL_FAILED', 'scaffold', `Could not finish ${manager} install. ${reason}`, {
        file: 'package.json', hint: `Check your manifest, lockfiles and network. node_modules may be incomplete. Run "${manager} install" before retrying.`,
      })
    }
  }
  return { requested, files, apply }
}
