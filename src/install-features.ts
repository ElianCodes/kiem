import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DiagnosticError, issue } from './diagnostic.js'
import { lockfiles, projectManifest, resolveFeature, type Extracted, type featurePlan, type Manager } from './feature-packages.js'

export type Installer = (root: string, manager: Manager) => void

// Only fixed commands, never shell input from project settings. Deno disables
// lifecycle scripts by default. Yarn Classic and Berry have different flags.
const install: Installer = (root, manager) => {
  const args = ['install']
  // npm 11 can keep removed packages in node_modules with --workspaces=false.
  // The workspace guard runs first. Anchor npm to this project explicitly.
  if (manager === 'npm') args.push('--prefix', '.')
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
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const file = join(dir, 'package.json')
    if (existsSync(join(dir, 'pnpm-workspace.yaml')) ||
        (existsSync(file) && projectManifest(dir).workspaces))
      throw issue('WORKSPACE_INSTALL', 'scaffold', 'This install may change a workspace outside the project.', {
        file: 'package.json', hint: 'Manage dependencies with the workspace package manager, then retry.',
      })
    if (dir === dirname(dir)) return
  }
}

type Plan = ReturnType<typeof featurePlan>
const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const exact = (spec: unknown) => typeof spec === 'string' && /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(spec)

export function prepareInstall(root: string, plan: Plan, registry?: Extracted, update = false) {
  const manifest = projectManifest(root)
  const requested: string[] = []
  let changed = false
  for (const pkg of plan.providers) {
    if (pkg.source !== 'package') continue
    const { name, version } = pkg
    const declared = fields.filter(field => Object.hasOwn(manifest[field] ?? {}, name))
    const field = declared[0]
    const current = manifest[field]?.[name]
    let compatible = false
    try {
      resolveFeature(root, pkg.feature, registry)
      compatible = true
    } catch (error) {
      if (!(error instanceof DiagnosticError) ||
          !['MISSING_INTEGRATION', 'INCOMPATIBLE_INTEGRATION'].includes(error.diagnostic.code)) throw error
    }
    if (compatible && (!update || current === version)) continue
    if (declared.length) {
      if (declared.length !== 1 || !['dependencies', 'devDependencies'].includes(field) ||
          (current !== version && (!update || !exact(current))))
        throw issue('INTEGRATION_VERSION_CONFLICT', 'scaffold', 'A different dependency is already declared for ' + name + '.', {
          file: 'package.json', hint: `Review the existing entry and install ${name}@${version} before retrying.`,
        })
      if (current !== version) {
        manifest[field][name] = version
        changed = true
      }
    } else {
      (manifest.devDependencies ??= {})[name] = version
      changed = true
    }
    requested.push(name + '@' + version)
  }
  if (!requested.length) return
  return prepareChanges(root, plan.packageManager!, manifest, requested, changed, run => {
    const features = plan.providers.filter(pkg => pkg.source === 'package').map(pkg => pkg.feature)
    // A previous resolve can cache a missing package or an older exports map
    // for the process lifetime. Verify real installs in a fresh resolver.
    if (run === install && !registry) {
      const flags = process.versions.deno ? ['run', '--allow-read'] : []
      const verify = fileURLToPath(new URL('./verify-features.js', import.meta.url))
      const result = spawnSync(process.execPath, [...flags, verify, resolve(root), ...features], {
        stdio: 'ignore', timeout: 15000,
      })
      if (result.error || result.status !== 0) throw new Error('Verification failed')
    } else for (const feature of features) resolveFeature(root, feature, registry)
  })
}

// Only remove the direct, exact development pins that Kiem itself writes.
// Other fields, ranges, workspace links and shared imports belong to the user.
export function prepareRemoval(root: string, plan: Plan, shared: Set<string>) {
  const manifest = projectManifest(root)
  const requested: string[] = []
  const retained: string[] = []
  for (const pkg of plan.providers) {
    if (pkg.source !== 'package') continue
    const { name } = pkg
    const declared = fields.filter(field => Object.hasOwn(manifest[field] ?? {}, name))
    if (!declared.length) continue
    if (declared.length !== 1 || declared[0] !== 'devDependencies' ||
        !exact(manifest.devDependencies[name]) || shared.has(name) ||
        Object.values(manifest.scripts ?? {}).some(cmd => typeof cmd === 'string' && cmd.includes(name))) {
      retained.push(name)
      continue
    }
    delete manifest.devDependencies[name]
    requested.push(name)
  }
  const pending = requested.length ? prepareChanges(root, plan.packageManager!, manifest, requested, true, () => {
    const installed = projectManifest(root)
    if (requested.some(name => installed.devDependencies?.[name])) throw new Error('Dependency retained')
  }) : undefined
  return { pending, retained }
}

function prepareChanges(root: string, manager: Manager, manifest: ReturnType<typeof projectManifest>,
  requested: string[], changed: boolean, verify: (run: Installer) => void) {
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
      verify(run)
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
