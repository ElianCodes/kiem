// Named parameters and provider slugs are decoded strings. A single ASCII
// space can join words without changing the number of segments.
export function isPathSegment(value: unknown): value is string {
  return typeof value === 'string' && /^[\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)*$/u.test(value)
}

// Validate the serialized path before decoding. A slash inside one encoded
// component must never select a different route, action or static file.
export function decodePathname(raw: string): string | undefined {
  if (/%2f/i.test(raw)) return
  try {
    const path = decodeURIComponent(raw)
    if (!path.startsWith('/') || path.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(path)) return
    if (path.split('/').some(s => s === '.' || s === '..')) return
    return path
  } catch {
    return
  }
}
