// CLI and development only. No filesystem reads or source excerpts in shipped handlers.
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import type { ViteDevServer } from 'vite'
import { DiagnosticError, DiagnosticGroup, issue, type Diagnostic, type Location } from './diagnostic.js'

interface Options { dev?: boolean }

type Summary = Pick<Diagnostic, 'code' | 'message'>
export type DiagnosticReport = { command: string; diagnosticsVersion: 1 } & (
  | { ok: true; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[]; error: Summary }
)

export function report(command: string, diagnostics: Diagnostic[] = [], summary?: Summary): DiagnosticReport {
  const first = diagnostics.find(d => d.severity === 'error')
  if (!first && !summary) return { ok: true, command, diagnosticsVersion: 1, diagnostics }
  const { code, message } = summary ?? first!
  return { ok: false, command, diagnosticsVersion: 1, diagnostics, error: { code, message } }
}

function clean(value: string) {
  return stripVTControlCharacters(value).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
}

function redact(value: string) {
  return clean(value)
    .replace(/(https?:\/\/)[^\s/]+@/gi, '$1')
    .replace(/((?:https?:\/\/|\/)[^\s?]*)\?[^\s]*/g, '$1')
    .replace(/\b(authorization|cookie|password|token|secret|api[_-]?key)\b["']?\s*[:=]\s*.+/gi, '$1=[redacted]')
}

export function localFile(root: string, file: string): string | undefined {
  try {
    const path = file.startsWith('file://') ? fileURLToPath(file) : file
    const base = realpathSync(root)
    const resolved = realpathSync(resolve(base, path))
    const local = relative(base, resolved).split(sep).join('/')
    if (isAbsolute(local) || local.split('/').some(s => s.startsWith('.') || s === 'node_modules')) return
    if (local === 'kiem.config.json' || /^src\/.+\.(?:kiem|html|md|[cm]?[jt]sx?|css)$/.test(local)) return local
  } catch {
    // A missing file or an invalid root must not replace the original diagnostic.
  }
}

// Map an exception inside load() while Vite still has its module graph. Import
// failures can already have been mapped by Vite, which tracks that itself.
export function fixLoaderStack(error: unknown, vite: ViteDevServer): void {
  if (error instanceof DiagnosticGroup) {
    for (const child of error.errors) fixLoaderStack(child, vite)
  } else if (error instanceof DiagnosticError && error.diagnostic.phase === 'loader' && error.cause instanceof Error) {
    try {
      const cause = error.cause
      // Deno appends ", <anonymous>" to eval source URLs. Restore the
      // original module id so Vite can map that frame back to TypeScript.
      if (cause.stack?.includes(', <anonymous>:')) {
        cause.stack = cause.stack.split('\n').map(line => {
          if (!/^\s+at .+, <anonymous>:\d+:\d+\)?$/.test(line)) return line
          return vite.ssrRewriteStacktrace(line.replace(/, <anonymous>(?=:\d+:\d+\)?$)/, ''))
        }).join('\n')
      } else vite.ssrFixStacktrace(cause)
    } catch {
      // Some runtimes expose a non-writable stack.
    }
  }
}

type ToolError = Error & {
  code?: string
  id?: string
  loc?: { file?: string; line: number; column: number }
  errors?: ToolError[]
}

// A single matching quoted specifier provides a reliable range when Vite
// only supplies ERR_LOAD_URL. Don't guess between multiple occurrences.
export function importRange(file: string, root: string, specifier: string) {
  const local = localFile(root, file)
  if (!local) return
  const lines = sourceLines(root, local)
  if (!lines) return
  const matches = []
  for (const [i, text] of lines.entries()) {
    for (const token of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])([^'"]+)\1/g)) {
      if (token[2] !== specifier) continue
      const column = token.index + token[0].length - specifier.length
      matches.push({ line: i + 1, column, endColumn: column + specifier.length })
    }
  }
  return matches.length === 1 ? matches[0] : undefined
}

function position(error: ToolError, root: string): Location | undefined {
  const { loc } = error
  if (loc) {
    const file = localFile(root, loc.file ?? error.id ?? '')
    if (file) return { file, line: loc.line, column: loc.column + 1 }
  }
  for (const frame of error.stack?.split('\n') ?? []) {
    const at = /^\s*at (?:.*? \()?((?:file:\/\/|\/|[A-Za-z]:[\\/]).*?):(\d+):(\d+)\)?$/.exec(frame)
    if (!at) continue
    const file = localFile(root, at[1])
    if (file) return { file, line: Number(at[2]), column: Number(at[3]) }
  }
}

const systemErrors: Record<string, [string, string]> = {
  EADDRINUSE: ['PORT_IN_USE', 'Stop the process using this port or pass a different --port.'],
  EACCES: ['ACCESS_DENIED', 'Check the permissions for the project directory or requested port.'],
  EPERM: ['OPERATION_DENIED', 'Check that your environment permits this filesystem or network operation.'],
  ENOSPC: ['NO_SPACE', 'Free disk space and check the file watcher limit.'],
  ENOENT: ['MISSING_FILE', 'Check the path and the spelling of the file name.'],
}

export function diagnosticsFor(error: unknown, root: string, options: Options = {}): Diagnostic[] {
  if (error instanceof DiagnosticGroup) return error.errors.flatMap(e => diagnosticsFor(e, root, options))
  if (error instanceof AggregateError && error.errors.length)
    return error.errors.flatMap(e => diagnosticsFor(e, root, options))

  const typed = error instanceof DiagnosticError
  const cause = (typed ? error.cause : error) as ToolError | undefined
  let d: Diagnostic
  if (typed) d = { ...error.diagnostic }
  else {
    const system = cause?.code && Object.hasOwn(systemErrors, cause.code) ? systemErrors[cause.code] : undefined
    const message = error instanceof Error ? error.message : String(error)
    d = issue(system?.[0] ?? 'KIEM_ERROR', system ? 'server' : 'build', message, {
      hint: system?.[1] ?? 'Check the project configuration and run kiem doctor.',
    }).diagnostic
  }

  if (cause instanceof Error && (d.phase === 'loader' || d.phase === 'build')) {
    const detail = Array.isArray(cause.errors) && cause.errors[0]?.message ? cause.errors[0] : cause
    if (detail !== cause) d.message = detail.message
    const location = position(detail, root)
    if (location) {
      if (d.file && location.file !== d.file)
        d.related = [...d.related ?? [], { file: d.file, message: 'Loaded from here' }]
      Object.assign(d, location)
    }
    if (detail.code === 'PARSE_ERROR') {
      d.code = 'MODULE_SYNTAX'
      d.phase = 'parse'
      d.message = clean(detail.message).split('\n')[0].replace(/^\[PARSE_ERROR\]\s*/, '')
      d.hint = 'Check the syntax here and at the end of the preceding line.'
    } else if (['ERR_LOAD_URL', 'ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND'].includes(detail.code ?? '')) {
      d.code = 'MODULE_NOT_FOUND'
      const specifier = /Failed to load url (\S+) \(resolved id:/.exec(detail.message)?.[1]
      if (specifier) {
        d.message = `Cannot resolve import "${specifier.split('?')[0]}".`
        if (d.file && !location) Object.assign(d, importRange(d.file, root, specifier))
      }
      d.hint = 'Check the import path and file name, or install the missing dependency.'
    }
  }

  // Request/loader exceptions can contain form input, cookies and credentials.
  // Keep the actionable location without echoing arbitrary thrown text to HTTP clients.
  if (options.dev && (!typed || (d.phase === 'loader' && error.cause !== undefined))) {
    d.message = d.phase === 'loader' ? 'The page loader failed.' : 'The development server could not render this page.'
  }
  d.message = redact(d.message).split('\n')[0].trim() || 'Kiem could not complete this operation.'
  try {
    d.message = d.message.replaceAll(realpathSync(root) + sep, '')
  } catch {
    // Invalid --root. Keep the requested directory in the message.
  }
  if (root !== sep) d.message = d.message.replaceAll(root + sep, '')
  if (d.file && d.line !== undefined) d.origin ??= 'source'
  if (d.origin === 'generated') delete d.edit
  if (d.route) d.route = d.route.split(/[?#]/)[0]
  return [d]
}

function locationLabel(location: Location) {
  return [location.file, location.line, location.column].filter(Boolean).join(':')
}

function sourceLine(text: string) {
  return clean(text).replaceAll('\t', '  ')
}

function sourceLines(root: string, file: string) {
  try {
    const path = resolve(root, file)
    const info = statSync(path)
    if (info.isFile() && info.size <= 2_000_000) return readFileSync(path, 'utf8').split(/\r\n?|\n/)
  } catch {
    // The source may have moved since it was compiled.
  }
}

export function formatFrame(d: Diagnostic, root: string, options: Options = {}): string | undefined {
  if (!d.file || !d.line || d.line < 1 || d.origin === 'generated') return
  // A diagnostic in source metadata may be adjacent to a draft body or private keys.
  if (/^(CONTENT_|BLOG_|DOCS_|DOCUMENT_|DUPLICATE_DOCUMENT_|[A-Z_]*DATA_)/.test(d.code) &&
      /\.(?:md|json|ya?ml)$/i.test(d.file)) return
  const file = localFile(root, d.file)
  if (!file || (options.dev && !/\.(?:kiem|html|md)$/.test(file))) return
  const lines = sourceLines(root, file)
  if (!lines) return
  const current = lines[d.line - 1]
  if (current === undefined) return
  const width = String(d.line + 1).length
  const column = Math.max(0, Math.min(current.length, (d.column ?? current.search(/\S/) + 1) - 1))
  const start = Math.max(0, column - 72)
  const frame: string[] = []
  for (let i = Math.max(1, d.line - 1); i <= Math.min(lines.length, d.line + 1); i++) {
    const text = lines[i - 1]
    const from = i === d.line ? start : 0
    const prefix = from ? '…' : ''
    const excerpt = prefix + sourceLine(text.slice(from, from + 118)) + (text.length > from + 118 ? '…' : '')
    frame.push((i === d.line ? '> ' : '  ') + String(i).padStart(width) + ' | ' + redact(excerpt))
    if (i !== d.line) continue
    const end = d.endLine && d.endLine > d.line ? text.length : (d.endColumn ?? column + 2) - 1
    const left = prefix + sourceLine(text.slice(from, column))
    const token = sourceLine(text.slice(column, Math.min(end, from + 118)))
    frame.push(' '.repeat(width + 3) + '| ' + ' '.repeat(left.length) + '^'.repeat(Math.max(1, token.length)))
  }
  return frame.join('\n')
}

export function formatDiagnostics(items: Diagnostic[], root: string, options: Options = {}): string {
  const blocks = items.map(d => {
    const lines = [`${d.severity}[${d.code}]  ${d.message}`]
    const origin = d.origin === 'generated' ? 'generated HTML for ' : ''
    const where = d.file ? origin + locationLabel({ ...d, file: d.file }) : ''
    const route = d.route && 'route ' + d.route
    if (where || route) lines.push('  → ' + [where, route, d.phase].filter(Boolean).join('  ·  '))
    if (d.edition) lines.push('  Edition ' + JSON.stringify(d.edition))
    const frame = formatFrame(d, root, options)
    if (frame) lines.push('', frame)
    for (const note of d.related ?? []) lines.push('  ' + note.message + '  → ' + locationLabel(note))
    if (d.hint) lines.push('', '  Help  ' + d.hint)
    if (d.suggestion && !d.hint?.includes('Did you mean') && !d.hint?.includes(d.suggestion)) lines.push('  Did you mean "' + d.suggestion + '"?')
    return clean(lines.join('\n'))
  })
  if (items.length > 1) {
    const errors = items.filter(d => d.severity === 'error').length
    const warnings = items.length - errors
    blocks.push([errors && `${errors} error${errors === 1 ? '' : 's'}`, warnings && `${warnings} warning${warnings === 1 ? '' : 's'}`].filter(Boolean).join(', '))
  }
  return blocks.join('\n\n')
}
