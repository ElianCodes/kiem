import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { issue, type Diagnostic } from './diagnostic.js'
import { localFile } from './reporter.js'

interface Result { changed: string[]; diagnostics: Diagnostic[] }
interface Finding {
  message: string
  filename?: string
  severity?: string
  code?: string
  help?: string
  labels?: { span?: { offset: number; length: number; line: number } }[]
}

// Only the CLI is allowed to launch project tools. Never fall back to global tools.
function execute(root: string, bin: string, args: string[], write: boolean) {
  const prefix = process.versions.deno
    ? ['run', '--ext=js', '--allow-read', '--allow-env', '--allow-sys', '--allow-ffi', ...(write ? ['--allow-write'] : [])]
    : []
  return new Promise<{ status: number; stdout: string }>(resolve => {
    const child = execFile(process.execPath, [...prefix, bin, ...args], {
      cwd: root, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' },
    }, (error, stdout) => {
      const status = !error ? 0 : typeof error.code === 'number' ? error.code : -1
      resolve({ status, stdout })
    })
    child.stdin?.end()
  })
}

function lintDiagnostic(item: Finding, files: Map<string, Buffer>): Diagnostic {
  if (typeof item.message !== 'string') throw new Error('Invalid Oxlint result')
  const name = item.filename?.replaceAll('\\', '/').replace(/^\.\//, '')
  const rule = item.code?.match(/\(([^()]+)\)$/)?.[1] ?? item.code ?? 'parse-error'
  const diagnostic: Diagnostic = {
    code: 'OXLINT_' + rule.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
    phase: 'lint', severity: item.severity === 'warning' ? 'warning' : 'error',
    message: stripVTControlCharacters(item.message),
    ...(item.help && { hint: stripVTControlCharacters(item.help) }),
  }
  if (!name || !files.has(name)) return diagnostic
  diagnostic.file = name
  const span = item.labels?.[0]?.span
  if (span && span.line > 0) {
    // Oxlint spans count UTF-8 bytes. Kiem and the editor use UTF-16 columns.
    const source = files.get(name)!
    const start = span.offset ? source.lastIndexOf(10, span.offset - 1) + 1 : 0
    const column = source.toString('utf8', start, span.offset).length + 1
    const lines = source.toString('utf8', span.offset, span.offset + span.length).split(/\r\n?|\n/)
    diagnostic.origin = 'source'
    diagnostic.line = span.line
    diagnostic.column = column
    if (lines.length > 1) diagnostic.endLine = span.line + lines.length - 1
    diagnostic.endColumn = (lines.length === 1 ? column : 1) + lines.at(-1)!.length
  }
  return diagnostic
}

export async function runOxc(
  root: string, command: 'fmt' | 'lint', files: string[], options: { check?: boolean; fix?: boolean },
): Promise<Result> {
  const result: Result = { changed: [], diagnostics: [] }
  if (!files.length) return result
  const fmt = command === 'fmt'
  const tool = fmt ? 'oxfmt' : 'oxlint'
  const phase = fmt ? 'format' : 'lint'
  const bin = resolve(root, 'node_modules', tool, 'bin', tool)
  function failure(code: string, message: string, hint: string) {
    result.diagnostics.push(issue(code, phase, message, { hint }).diagnostic)
    return result
  }
  if (!existsSync(bin)) return failure('OXC_NOT_INSTALLED', tool + ' is missing from this project.',
    'Run npm install -D ' + tool + ' in the project or omit --scripts to check only Kiem templates.')
  for (const file of files) {
    if (!/^src\/.+\.(?:ts|m?js)$/.test(file) || localFile(root, file) !== file || /[\r\n]/.test(file))
      return failure('SOURCE_PATH', 'Expected a local JavaScript or TypeScript source.', 'Choose files under src/.')
  }
  const write = !options.check && (fmt || !!options.fix)
  const snapshot = () => new Map(files.map(file => [file, readFileSync(resolve(root, file))]))
  const before = write ? snapshot() : undefined
  const failed = () => failure('OXC_FAILED', tool + ' could not process the selected files.',
    'Check the local installation and project configuration with ./node_modules/.bin/' + tool +
    (fmt ? ' --check src' : ' src') + '.')
  if (fmt) {
    const check = await execute(root, bin, ['--list-different', '--', ...files], false)
    if (check.status === 0) return result
    if (check.status !== 1) return failed()
    const unformatted = new Set(check.stdout.replaceAll('\\', '/').split(/\r?\n/))
    const pending = files.filter(file => unformatted.has(file))
    if (!pending.length) return failed()
    if (!write) {
      for (const file of pending) result.diagnostics.push(issue('FORMAT_REQUIRED', phase, 'This file needs formatting.', {
        file, hint: 'Run kiem fmt --scripts to apply formatting.',
      }).diagnostic)
      return result
    }
  }
  const flags = fmt ? ['--write'] : ['--format=json', ...(write ? ['--fix'] : [])]
  const { status, stdout } = await execute(root, bin, [...flags, '--', ...files], write)
  const after = snapshot()
  if (before) result.changed = files.filter(file => !before.get(file)!.equals(after.get(file)!))
  if (fmt) return status === 0 ? result : failed()
  if (status !== 0 && status !== 1) return failed()
  try {
    const findings = JSON.parse(stdout).diagnostics
    if (!Array.isArray(findings) || (status && !findings.length)) return failed()
    result.diagnostics = findings.map(item => lintDiagnostic(item, after))
  } catch {
    return failed()
  }
  return result
}
