import { DiagnosticError } from './diagnostic.js'

// Exceptions can echo a URL, form field or header, even across several lines.
// Keep only script locations from the stack, never the message or function names.
function locations(error: Error) {
  try {
    const { stack, message } = error
    if (typeof stack !== 'string' || typeof message !== 'string') return ''
    const frames = stack.split('\n').slice(message.split('\n').length)
    return frames.flatMap(frame => {
      const location = /(?:^|[\s(/@])([\w.-]+\.[cm]?[jt]s:\d+:\d+)\)?$/.exec(frame)
      return location ? [location[1]] : []
    }).join('\n')
  } catch {
    return ''
  }
}

export function logServerError(error: unknown, method: string, route?: string, recovery?: 'omitted') {
  try {
    const failure = error instanceof DiagnosticError ? error : undefined
    const source = failure?.cause instanceof Error ? failure.cause : error
    const { code = 'SERVER_ERROR', file, line, column } = failure?.diagnostic ?? {}
    console.error(JSON.stringify({
      method, route, code, file, line, column, recovery,
      stack: source instanceof Error ? locations(source) : '',
    }))
  } catch {
    // Error reporting must never replace a response or trigger a second report.
  }
}
