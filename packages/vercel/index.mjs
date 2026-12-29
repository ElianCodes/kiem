// The Build Output API takes regular expressions. Kiem routes are literal.
const literal = path => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const reads = { methods: ['GET', 'HEAD'], caseSensitive: true }

export function emit(plan, { assets, issue }) {
  const files = new Map()
  const output = '.vercel/output/'
  const routes = (plan.redirects?.rules ?? []).map(({ from, to, status }) => {
    const src = '^' + literal(from) + '$'
    // The routing schema limits the escaped expression, including anchors.
    if (src.length > 4096)
      throw issue('REDIRECT_LIMIT', 'config', 'Vercel redirect pattern exceeds 4,096 characters.', {
        file: 'kiem.config.json', hint: 'Shorten the source path, allowing for escaped punctuation and slash variants.',
      })
    return { src, ...reads, headers: { Location: to }, status }
  })
  for (const [file, bytes] of assets) {
    files.set(output + 'static' + file, bytes)
    if (!file.endsWith('/index.html')) continue
    const path = file.slice(0, -'/index.html'.length)
    const src = path ? '^' + literal(path.split('/').map(encodeURIComponent).join('/')) + '/?$' : '^/$'
    if (src.length > 4096 || (file.length > 4096 && [...file].length > 4096))
      throw issue('VERCEL_ROUTE_LIMIT', 'build', 'Vercel page route exceeds 4,096 characters.', {
        file, hint: 'Shorten the generated page path, including any encoded characters.',
      })
    routes.push({ src, ...reads, dest: file })
  }
  routes.push({ handle: 'filesystem' })
  if (plan.notFound) routes.push({ src: '^/.*$', ...reads, dest: '/404.html', status: 404 })
  files.set(output + 'config.json', Buffer.from(JSON.stringify({ version: 3, routes }, null, 2) + '\n'))
  return files
}
