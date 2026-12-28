import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { DiagnosticError, issue, type Diagnostic } from './diagnostic.js'
import { analyzeDocument } from './editor.js'
import { formatDocument } from './format.js'

interface Options { check?: boolean; fix?: boolean; scripts?: boolean }

function select(root: string, names: string[], scripts: boolean) {
  const files = new Set<string>()
  const accept = (file: string) => file.endsWith('.kiem') || (scripts && /\.(ts|js|mjs)$/.test(file))
  function visit(file: string, explicit = false) {
    const path = join(root, file)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat?.isDirectory()) {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || ['node_modules', 'dist'].includes(entry.name) || entry.isSymbolicLink()) continue
        if (entry.isDirectory() || (entry.isFile() && accept(entry.name))) visit(file + '/' + entry.name)
      }
    } else if (stat?.isFile() && accept(file)) files.add(file)
    else if (explicit) throw issue('SOURCE_PATH', 'cli', 'Expected a source file or directory under src/.', {
      file, hint: 'Use a .kiem file or include --scripts for TypeScript and JavaScript.',
    })
  }
  for (const name of names.length ? names : ['src']) {
    const file = relative(root, resolve(root, name))
    const parts = file.split(sep)
    if (isAbsolute(file) || parts[0] !== 'src' || parts.some(p => p.startsWith('.') || ['node_modules', 'dist'].includes(p)))
      throw issue('SOURCE_PATH', 'cli', 'Choose a path inside the project’s src/ directory.', { hint: 'Try src/pages/index.kiem.' })
    let part = root
    for (const next of parts) {
      part = join(part, next)
      if (lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink())
        throw issue('SOURCE_PATH', 'cli', 'Source tools do not follow symbolic links.', { file })
    }
    visit(parts.join('/'), true)
  }
  return [...files].sort()
}

// Apply only edits whose UTF-16 ranges still identify the exact compiler token.
// Right to left keeps offsets stable across multiple edits in one document.
function fixDocument(text: string, diagnostics: Diagnostic[]) {
  const starts = [0]
  for (const match of text.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length)
  const edits = []
  for (const { line, column, endColumn, edit, origin, code } of diagnostics) {
    if (!edit || !line || !column || !endColumn || origin === 'generated') continue
    // A likely spelling is a Quick Fix choice for a person. Batch fixes must
    // never silently switch a component or data source.
    if (code !== 'REDUNDANT_ROLE') continue
    const start = starts[line - 1] + column - 1
    const end = starts[line - 1] + endColumn - 1
    if (text.slice(start, end) === edit.before) edits.push({ start, end, after: edit.after })
  }
  for (const { start, end, after } of edits.sort((a, b) => b.start - a.start))
    text = text.slice(0, start) + after + text.slice(end)
  return text
}

export async function runSourceTools(root: string, command: 'fmt' | 'lint', names: string[], options: Options) {
  const files = select(root, names, !!options.scripts)
  const diagnostics: Diagnostic[] = []
  const changed: string[] = []
  const pending = new Map<string, { before: string; after: string }>()
  for (const file of files) {
    if (!file.endsWith('.kiem')) continue
    const before = readFileSync(join(root, file), 'utf8')
    let after = before
    if (command === 'fmt') {
      try {
        after = formatDocument(before, {}, file)
      } catch (error) {
        if (!(error instanceof DiagnosticError)) throw error
        diagnostics.push(error.diagnostic)
        continue
      }
      if (before !== after && options.check) {
        diagnostics.push(issue('FORMAT_REQUIRED', 'format', 'This file needs formatting.', {
          file, hint: 'Run kiem fmt to apply formatting.',
        }).diagnostic)
        continue
      }
    } else {
      let found = analyzeDocument(root, file, before)
      if (options.fix) {
        after = fixDocument(before, found)
        if (after !== before) found = analyzeDocument(root, file, after)
      }
      diagnostics.push(...found)
    }
    if (before !== after) pending.set(file, { before, after })
  }
  const scripts = files.filter(file => !file.endsWith('.kiem'))
  // Read-only checks should surface script and template errors in one pass.
  const readOnly = command === 'fmt' ? options.check : !options.fix
  if (scripts.length && (readOnly || !diagnostics.some(d => d.severity === 'error'))) {
    const { runOxc } = await import('./oxc.js')
    const result = await runOxc(root, command, scripts, options)
    diagnostics.push(...result.diagnostics)
    changed.push(...result.changed)
  }
  if (!diagnostics.some(d => d.severity === 'error')) {
    for (const [file, { before }] of pending) {
      if (readFileSync(join(root, file), 'utf8') !== before)
        throw issue('SOURCE_CHANGED', 'cli', 'The source changed while checking it. Run again.', { file })
    }
    for (const [file, { after }] of pending) {
      writeFileSync(join(root, file), after)
      changed.push(file)
    }
  } else if (command === 'lint' && pending.size) {
    // All template writes were deferred. Report diagnostics for the actual files.
    for (const [file, { before }] of pending) {
      for (let i = diagnostics.length - 1; i >= 0; i--) if (diagnostics[i].file === file) diagnostics.splice(i, 1)
      diagnostics.push(...analyzeDocument(root, file, before))
    }
  }
  return { files, changed, diagnostics }
}
