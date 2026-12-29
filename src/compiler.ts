import { stateBindings, type StateBinding } from './compiler-state.js'
import { DiagnosticError, type Diagnostic } from './diagnostic.js'
import { compile, type Template } from './template.js'

// Internal, synchronous protocol. All values crossing the backend boundary
// can make a JSON round trip. File names are diagnostic labels, never paths to read.
export type CompileInput = {
  version: 1
  file: string
  source: string
  kind?: 'page' | 'component' | 'layout'
  layouts?: readonly string[]
  preserve?: readonly string[]
}
export type CompileResult =
  | { version: 1; ok: true; template: Template; bindings: StateBinding[] }
  | { version: 1; ok: false; diagnostic: Diagnostic }
export type Compiler = (input: CompileInput) => CompileResult

export const jsCompiler: Compiler = input => {
  if (input.version !== 1) throw new Error('Unsupported Kiem compiler input version')
  const { source, file, kind, layouts, preserve } = input
  try {
    const template = compile(source, file, {
      kind, layouts: layouts && new Set(layouts),
      preserve: preserve?.length ? name => preserve.includes(name) : undefined,
    })
    return { version: 1, ok: true, template, bindings: stateBindings.get(template) ?? [] }
  } catch (error) {
    if (!(error instanceof DiagnosticError)) throw error
    return { version: 1, ok: false, diagnostic: error.diagnostic }
  }
}

// A backend is supplied by the host, never selected by project source.
// A worker or native bridge may return a fresh object with no WeakMap identity.
export function compileDocument(input: CompileInput, backend: Compiler = jsCompiler): Template {
  const result = backend(input)
  if (result.version !== 1) throw new Error('Unsupported Kiem compiler result version')
  if (!result.ok) throw new DiagnosticError(result.diagnostic)
  if (result.template.file !== input.file) throw new Error('Kiem compiler returned a different file')
  if (result.bindings.length) stateBindings.set(result.template, result.bindings)
  return result.template
}
