export function emit(plan: {
  notFound: boolean
  redirects?: { rules: readonly { from: string; to: string; status: 301 | 302 }[] }
}, context: {
  assets: ReadonlyMap<string, Buffer>
  issue(code: string, phase: 'build' | 'config', message: string, details: { file?: string; hint: string }): Error
}): Map<string, Buffer>
