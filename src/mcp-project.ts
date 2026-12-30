import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { projectManifest } from './feature-packages.js'

// Only the selected installation can supply the executable. Never resolve a
// global CLI, search PATH, use a manifest's bin string or install on demand.
function manifest(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size > 4_000_000) return
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return }
}

export function project(root: string) {
  const pkg = projectManifest(root)
  const names = ['kiem', '@kiemlabs/kiem']
  const declared = names.filter(name => ['dependencies', 'devDependencies', 'optionalDependencies']
    .some(field => typeof pkg[field]?.[name] === 'string'))
  const candidates = (declared.length ? declared : names)
    .map(name => ({ name, path: join(root, 'node_modules', name) }))
    .filter(({ path }) => lstatSync(path, { throwIfNoEntry: false }))
  if (!candidates.length)
    throw Error('Missing local Kiem. Install the project dependencies before running kiem mcp.')
  const { name, path } = candidates[0]
  const dir = realpathSync(path)
  if (candidates.some(c => realpathSync(c.path) !== dir))
    throw Error('Multiple local Kiem installations. Keep one kiem alias or @kiemlabs/kiem dependency.')
  const installed = manifest(join(dir, 'package.json'))
  const cli = join(dir, 'bin/kiem.mjs')
  if (installed?.name !== '@kiemlabs/kiem' || typeof installed.version !== 'string' ||
      !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(installed.version) || /^0\.0\.1-alpha\.[0-3]$/.test(installed.version) ||
      !lstatSync(cli, { throwIfNoEntry: false })?.isFile() || realpathSync(cli) !== cli)
    throw Error('Incompatible local Kiem. Expected @kiemlabs/kiem with its CLI and JSON diagnostics v1 (alpha.4 or newer).')

  const version: string = installed.version
  const lock = manifest(join(root, 'package-lock.json'))?.packages?.['node_modules/' + name]
  // A matching npm lock record describes a source, not a byte-for-byte attestation.
  const source = dir !== path ? 'linked' :
    lock?.version === version && typeof lock?.integrity === 'string' && /^https?:\/\//.test(lock.resolved)
      ? 'registry-lock' : 'unknown'
  const warning = version === '0.0.1-alpha.4'
    ? 'alpha.4 counts inert JSON/JSON-LD as JS. Check the actual installed build before interpreting a budget failure.'
    : undefined
  return { root, cli, identity: { name, version, source, warning }, hasCheckScript: typeof pkg.scripts?.check === 'string' }
}

export type Project = ReturnType<typeof project>

// The project may link the framework itself. Project inputs remain confined to
// the selected root. A trusted loader has normal process privileges, not a sandbox.
function verifyInputs(root: string) {
  const pending = ['src', 'public', 'kiem.config.json', 'tsconfig.json', 'wrangler.jsonc'].map(p => join(root, p))
  const visited = new Set<string>()
  for (const file of pending) {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) continue
    let path = file
    if (stat.isSymbolicLink()) {
      path = realpathSync(file)
      const local = relative(root, path)
      if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep))
        throw Error('A project symlink points outside the selected workspace.')
    }
    if (visited.has(path)) continue
    visited.add(path)
    const target = file === path ? stat : lstatSync(path)
    if (target.isDirectory()) {
      for (const name of readdirSync(path)) {
        if (pending.length >= 100_000) throw Error('Too many workspace inputs. Run the CLI directly.')
        pending.push(join(path, name))
      }
    } else if (!target.isFile()) throw Error('Expected regular files as project inputs.')
  }
}

export async function runCli(context: Project, args: string[], signal: AbortSignal, timeout = 30_000) {
  const { root, cli } = context
  if (realpathSync(root) !== root) throw Error('The project root moved. Restart the local server.')
  const current = project(root)
  if (cli !== current.cli || current.identity.version !== context.identity.version)
    throw Error('Kiem changed. Restart the local server.')
  verifyInputs(root)
  signal.throwIfAborted()
  const argv = [...args, '--json']
  const { output, exit } = await new Promise<{ output: string; exit: number | null }>((resolve, reject) => {
    const group = process.platform !== 'win32'
    const child = spawn(process.execPath, [cli, ...argv], {
      cwd: root, shell: false, windowsHide: true, detached: group, stdio: ['ignore', 'pipe', 'ignore'],
    })
    let failed: string | undefined
    const chunks: Buffer[] = []
    let size = 0
    function stop(reason: string) {
      if (failed) return
      failed = reason
      if (!child.pid) return
      try {
        if (group) process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch { /* The process already exited. */ }
    }
    const timer = setTimeout(() => stop('Local Kiem timed out.'), timeout)
    const cancel = () => stop('Cancelled.')
    signal.addEventListener('abort', cancel, { once: true })
    child.stdout.on('data', chunk => {
      size += chunk.length
      if (size > 2_000_000) stop('Local report exceeds 2 MB. Run the CLI directly.')
      else chunks.push(chunk)
    })
    child.on('error', () => stop('Could not launch the local CLI.'))
    child.on('close', exit => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      if (failed) reject(Error(failed))
      else resolve({ output: Buffer.concat(chunks).toString('utf8'), exit })
    })
  })
  let report
  try { report = JSON.parse(output) } catch { throw Error('Expected one JSON report from the local CLI.') }
  if ((exit !== 0 && exit !== 1) || report?.command !== args[0] || report.diagnosticsVersion !== 1 ||
      !Array.isArray(report.diagnostics) || report.ok !== (exit === 0) || report.error?.code === 'USAGE')
    throw Error('The local CLI did not return a supported report. Check its version and command options.')
  return { ...report, execution: { argv, exit, installation: context.identity,
    ...(current.hasCheckScript && { projectCheck: 'Separate package script "check" was not run.' }) } }
}
