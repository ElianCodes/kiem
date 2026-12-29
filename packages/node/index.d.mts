export function emit(plan: {
  site?: string
  requests: readonly unknown[]
  redirects?: object
  staticPaths: readonly string[]
  errorPage?: string
  runtime: { route: string; http: string; redirects: string }
  dispatch: { imports: string; entries: string }
}, context: {
  bundle(options: {
    name: string; entry: string; source: string; target: string; minify: boolean
    output: { entryFileNames: string; chunkFileNames: string }
    code: string; hint: string
  }): Promise<readonly (
    { type: 'chunk'; fileName: string; code: string } |
    { type: 'asset'; fileName: string; source: string | Uint8Array }
  )[]>
}): Promise<Map<string, Buffer>>
