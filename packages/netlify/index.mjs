// The CDN treats both slash spellings as one source. Only generate rules for
// moves owned by the project. Netlify already serves the client directory.
export function emit(plan, context) {
  // With Pretty URLs, a directory index adds a second hop for a slashless
  // destination. Leave all unrelated pages and public files in place.
  for (const to of Object.values(plan.redirects?.canonical ?? {})) {
    if (to.endsWith('/')) continue
    const path = decodeURIComponent(to)
    context.move(path + '/index.html', path + '.html')
  }
  const sources = new Set()
  const lines = []
  for (const { from, to, status } of plan.redirects?.rules ?? []) {
    // The CDN matches the percent-encoded path. Decoding it would split
    // whitespace into tokens and change the meaning of escaped plus signs.
    const source = from.replace(/\/$/, '') || '/'
    if (sources.has(source)) continue
    sources.add(source)
    lines.push([source, to, status].join(' '))
  }
  const files = new Map()
  if (lines.length) files.set('client/_redirects', Buffer.from(lines.join('\n') + '\n'))
  return files
}
