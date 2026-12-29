// The Build Output API takes regular expressions. Kiem routes are literal.
const literal = path => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const reads = { methods: ['GET', 'HEAD'], caseSensitive: true }

export function emit(plan, { assets }) {
  const files = new Map()
  const output = '.vercel/output/'
  const routes = (plan.redirects?.rules ?? []).map(({ from, to, status }) => ({
    src: '^' + literal(from) + '$', ...reads, headers: { Location: to }, status,
  }))
  for (const [file, bytes] of assets) {
    files.set(output + 'static' + file, bytes)
    if (!file.endsWith('/index.html')) continue
    const path = file.slice(0, -'/index.html'.length)
    const src = path ? '^' + literal(path.split('/').map(encodeURIComponent).join('/')) + '/?$' : '^/$'
    routes.push({ src, ...reads, dest: file })
  }
  routes.push({ handle: 'filesystem' })
  if (plan.notFound) routes.push({ src: '^/.*$', ...reads, dest: '/404.html', status: 404 })
  files.set(output + 'config.json', Buffer.from(JSON.stringify({ version: 3, routes }, null, 2) + '\n'))
  return files
}
