// Shared by the compiler and server adapters. Keep this module Web-compatible.
export type Phase =
  | 'parse' | 'compile' | 'render' | 'validate' | 'loader' | 'project' | 'config'
  | 'build' | 'server' | 'scaffold' | 'cli' | 'check' | 'client' | 'lint' | 'format'

export interface Location {
  file: string
  line?: number
  column?: number
}
export interface Context extends Partial<Location> {
  endLine?: number
  endColumn?: number
  origin?: 'source' | 'generated'
  route?: string
  edition?: import('./publication.js').EditionKey
  hint?: string
  suggestion?: string
  edit?: { before: string; after: string }
  related?: Array<Location & { message: string }>
}
export interface Diagnostic extends Context {
  severity: 'error' | 'warning'
  phase: Phase
  code: string
  message: string
}

// Preserve the terse Error.message used by programmatic callers. Consumers
// never need to recover structured data by splitting that string.
export class DiagnosticError extends Error {
  constructor(readonly diagnostic: Diagnostic, cause?: unknown) {
    const { file, line, message } = diagnostic
    super(file ? file + (line ? ':' + line : '') + ': ' + message : message, { cause })
    this.name = 'DiagnosticError'
  }
}

export class DiagnosticGroup extends Error {
  constructor(readonly errors: DiagnosticError[]) {
    super(errors.map((error) => error.message).join('\n'))
    this.name = 'DiagnosticGroup'
  }
}

export function issue(code: string, phase: Phase, message: string, context: Context = {}): DiagnosticError {
  return new DiagnosticError({ ...context, code, phase, message, severity: 'error' })
}

// Keep the original exception for Vite source positions, never serialize it.
export function contextualize(error: unknown, code: string, phase: Phase, context: Context): DiagnosticError {
  if (error instanceof DiagnosticError) {
    return new DiagnosticError({ ...context, ...error.diagnostic }, error.cause)
  }
  const message = error instanceof Error ? error.message : String(error)
  return new DiagnosticError({ ...context, code, phase, message, severity: 'error' }, error)
}

// Short, unique matches only. A tie is less helpful than no suggestion.
export function suggest(input: string, choices: Iterable<string>): string | undefined {
  if (!input || input.length > 128) return
  const word = input.toLowerCase()
  let best = Math.min(3, Math.max(1, Math.floor(input.length / 3)))
  let match: string | undefined
  for (const choice of choices) {
    if (Math.abs(choice.length - word.length) > best) continue
    const candidate = choice.toLowerCase()
    let previous = Array.from({ length: word.length + 1 }, (_, i) => i)
    let before = previous
    for (let j = 1; j <= candidate.length; j++) {
      const row = [j]
      for (let i = 1; i <= word.length; i++) {
        const cost = Number(candidate[j - 1] !== word[i - 1])
        row[i] = Math.min(row[i - 1] + 1, previous[i] + 1, previous[i - 1] + cost)
        if (i > 1 && j > 1 && word[i - 1] === candidate[j - 2] && word[i - 2] === candidate[j - 1])
          row[i] = Math.min(row[i], before[i - 2] + 1)
      }
      before = previous
      previous = row
    }
    const distance = previous[word.length]
    if (distance > best) continue
    if (distance === best && match !== undefined && match !== choice) match = ''
    else match = choice
    best = distance
  }
  return match && match !== input ? match : undefined
}
