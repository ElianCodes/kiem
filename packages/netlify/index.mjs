// The CDN treats both slash spellings as one source. Only generate rules for
// moves owned by the project. Netlify already serves the client directory.
export function emit(plan) {
  const sources = new Set()
  const lines = []
  for (const { from, to, status } of plan.redirects?.rules ?? []) {
    // Netlify matches the decoded pathname. The planner already rejected
    // whitespace, which would split the source into multiple tokens.
    const source = decodeURIComponent(from).replace(/\/$/, '') || '/'
    if (sources.has(source)) continue
    sources.add(source)
    lines.push([source, to, status].join(' '))
  }
  const files = new Map()
  if (lines.length) files.set('client/_redirects', Buffer.from(lines.join('\n') + '\n'))
  return files
}
