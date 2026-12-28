// Keep development installations separate from the user's default extensions.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const local = join(root, '.kiem/vscode')
const mac = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'
const code = process.env.KIEM_CODE || (existsSync(mac) ? mac : 'code')
const args = ['--user-data-dir', join(local, 'data'), '--extensions-dir', join(local, 'extensions')]
const pkg = JSON.parse(readFileSync(join(root, 'packages/vscode/package.json'), 'utf8'))
const file = join(root, 'packages/vscode/dist', pkg.name + '-' + pkg.version + '.vsix')
const flags = process.argv.slice(2)
const directory = resolve(flags.find(arg => !arg.startsWith('-')) ?? join(root, 'starter'))
const env = { ...process.env }
delete env.VSCODE_IPC_HOOK_CLI
const run = (...options) => execFileSync(code, [...args, ...options], { env, stdio: 'inherit' })
if (!existsSync(file)) throw new Error('Run npm run vscode:package first.')
mkdirSync(local, { recursive: true })
// Local rebuilds often keep the same marketplace version. Do not silently
// start an older extension after the developer has just packaged a new one.
const version = pkg.publisher + '.' + pkg.name + '-' + pkg.version
const stamp = join(local, 'installed-vsix.sha256')
const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
const installed = existsSync(join(local, 'extensions', version, 'server.mjs')) &&
  existsSync(stamp) && readFileSync(stamp, 'utf8') === digest
if (flags.includes('--install-only') || !installed) {
  run('--install-extension', file, '--force')
  run('--list-extensions', '--show-versions')
  writeFileSync(stamp, digest)
}
if (!flags.includes('--install-only')) {
  const page = join(directory, 'src/pages/index.kiem')
  run('--new-window', directory, ...(existsSync(page) ? [page] : []))
}
