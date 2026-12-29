export function emit(plan: {
  redirects?: { rules: readonly { from: string; to: string; status: 301 | 302 }[] }
}): Map<string, Buffer>
