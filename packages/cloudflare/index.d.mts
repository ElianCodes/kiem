export function emit(plan: {
  root: string
  requests: readonly unknown[]
  staticPaths: readonly string[]
  errorPage?: string
  slash?: 'always' | 'never' | 'ignore'
  notFound: boolean
  hasHandlers: boolean
  redirects?: { executor: string }
  runtime: { route: string; serverError: string; redirects: string }
  dispatch: { imports: string; entries: string }
}, context: {
  domain?: string
  bindings?: object
  issue(code: string, phase: 'build' | 'config', message: string, details: { file?: string; hint: string }): Error
  importLocation(id: string, importer?: string): { file?: string; route?: string }
  bundle(options: {
    name: string; entry: string; source: string; target: string; minify: boolean
    conditions: string[]; output: { entryFileNames: string; codeSplitting: false }
    checkImport(id: string, importer?: string): void
    code: string; hint: string
  }): Promise<readonly (
    { type: 'chunk'; code: string; isEntry: boolean; imports: readonly string[] } |
    { type: 'asset' }
  )[]>
}): Promise<Map<string, Buffer>>
