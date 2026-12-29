export function emit(plan: {
  redirects?: { canonical: Readonly<Record<string, string>>; rules: readonly { from: string; to: string; status: 301 | 302 }[] }
}, context: { move(from: string, to: string): void }): Map<string, Buffer>
