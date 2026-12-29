export function emit(plan: {
  notFound: boolean
  redirects?: { rules: readonly { from: string; to: string; status: 301 | 302 }[] }
}, context: { assets: ReadonlyMap<string, Buffer> }): Map<string, Buffer>
