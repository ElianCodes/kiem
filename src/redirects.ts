import { issue } from './diagnostic.js'
import { isRead, methodNotAllowed } from './endpoint.js'
import type { Route } from './project.js'

type Slash = 'always' | 'never' | 'ignore'
type Move = { from: string; to: string; status: 301 | 302 }
export type RedirectConfig = { redirects?: Move[]; trailingSlash?: Slash }
export type RedirectPlan = {
  schema: 1
  executor: 'node' | 'cloudflare-assets'
  rules: Move[]
  canonical: Record<string, string>
}

function fail(code: string, message: string, hint: string): never {
  throw issue('REDIRECT_' + code, 'config', message, { file: 'kiem.config.json', hint })
}

// Validate before the URL parser can fold dot segments or change the authority.
// Use the same segment encoding for configuration, route ownership and requests.
function literal(path: string) {
  if (!path.startsWith('/') || path.includes('//') || /[?#]/.test(path)) return
  try {
    const parts = path.split('/').map(decodeURIComponent)
    if (parts.some(s => s === '.' || s === '..' || /[\x00-\x1f\x7f/\\?#%*:]/.test(s))) return
    return parts.map(encodeURIComponent).join('/')
  } catch {
    return
  }
}

export function redirectConfig(value: Record<string, unknown>): RedirectConfig {
  const slash = value.trailingSlash
  if (slash !== undefined && slash !== 'always' && slash !== 'never' && slash !== 'ignore')
    fail('INVALID_POLICY', 'Invalid trailingSlash.', 'Choose "always", "never" or "ignore".')
  const rules = value.redirects === undefined ? [] : value.redirects
  if (!Array.isArray(rules)) fail('INVALID_RULE', 'Invalid redirects.', 'Use an array of exact moves.')
  const redirects = rules.map((rule, i): Move => {
    const owner = 'redirects[' + i + ']'
    if (!rule || typeof rule !== 'object' || Object.keys(rule).some(k => !['from', 'to', 'status'].includes(k))
      || (rule.status !== 301 && rule.status !== 302))
      fail('INVALID_RULE', 'Invalid ' + owner + '.', 'Provide only from, to and an explicit numeric 301 or 302.')
    const from = typeof rule.from === 'string' && literal(rule.from)
    const to = typeof rule.to === 'string' && literal(rule.to)
    if (!from || !to) fail('INVALID_PATH', 'Invalid path in ' + owner + '.', 'Use local literal paths without query, fragment, pattern or encoded separators.')
    return { from, to, status: rule.status }
  })
  return { ...(slash && { trailingSlash: slash }), ...(redirects.length && { redirects }) }
}

const base = (path: string) => path.replace(/\/$/, '') || '/'
export const pageURL = (path: string, slash?: Slash) => path === '/' || slash === 'never' ? path : path + '/'

export function planRedirects(
  config: RedirectConfig & { node: boolean; cloudflare: boolean },
  routes: Route[], files: string[], site?: string,
): RedirectPlan | undefined {
  const { redirects = [], trailingSlash: slash, node, cloudflare } = config
  if (!redirects.length && !slash) return
  if (routes.some(r => r.mode === 'request' || r.methods))
    fail('UNSUPPORTED', 'Redirects cannot share a project with request routes or actions yet.', 'Keep existing redirects on the host for mixed projects.')
  if (node === cloudflare)
    fail('UNSUPPORTED', 'Redirects require one static site adapter in this preview.', 'Choose node or cloudflare for a site without request routes or actions.')
  if (files.includes('_redirects'))
    fail('OUTPUT_CONFLICT', 'public/_redirects already owns redirect rules.', 'Keep the native file alone or migrate all rules explicitly.')
  if (cloudflare && slash !== 'never' && slash !== 'always')
    fail('UNSUPPORTED', 'Cloudflare assets need an explicit slash policy.', 'Choose "never" or "always" to avoid an extra hop.')

  const pages = new Map<string, string>()
  const assets = new Set(files.map(file => '/' + file.split('/').map(encodeURIComponent).join('/')))
  const reserved = new Set(['/404', '/500', '/404.html', '/500.html', '/kiem.config.json', '/_redirects', '/_headers'])
  if (site) {
    for (const name of ['/sitemap.xml', '/robots.txt']) if (!assets.has(name)) reserved.add(name)
  }
  const canonical: Record<string, string> = {}
  for (const route of routes) {
    if (!('template' in route) || route.pattern === '/404' || route.pattern === '/500') continue
    for (const path of route.paths) {
      const key = literal(path)
      if (!key) fail('INVALID_PATH', 'Unsupported published path in ' + route.template.file, 'Use an unambiguous page path.')
      pages.set(key, route.template.file)
      reserved.add((key === '/' ? '' : key) + '/index.html')
      if (key !== '/' && slash && slash !== 'ignore')
        canonical[slash === 'never' ? key + '/' : key] = pageURL(key, slash)
    }
  }
  for (const file of assets) {
    if (file.endsWith('/index.html')) reserved.add(file.slice(0, -11) || '/')
  }
  const sources = new Map<string, number>()
  for (const [i, rule] of redirects.entries()) {
    const key = base(rule.from)
    const previous = sources.get(key)
    const owner = previous !== undefined ? 'redirects[' + previous + ']' : pages.get(key) ??
      (assets.has(key) ? 'public' + key : undefined)
    if (owner || reserved.has(key) || /^\/(?:_kiem|node_modules|%40[^/]*)(?:\/|$)/.test(key))
      fail('CONFLICT', 'redirects[' + i + '] shadows ' + (owner || 'a reserved URL') + ' at ' + key, 'Choose an unowned source.')
    sources.set(key, i)
  }

  const rules: Move[] = []
  for (const [i, rule] of redirects.entries()) {
    const key = base(rule.to)
    const source = base(rule.from)
    const owner = 'redirects[' + i + ']'
    if (sources.has(key)) {
      const seen = new Set([source])
      let next = key
      while (sources.has(next) && !seen.has(next)) {
        seen.add(next)
        next = base(redirects[sources.get(next)!].to)
      }
      fail(seen.has(next) ? 'LOOP' : 'CHAIN', owner + ': ' + [...seen, next].join(' → '), 'Point each source directly at a published destination.')
    }
    const page = pages.has(key)
    if (cloudflare && /\.html$/i.test(key))
      fail('UNSUPPORTED', owner + ' points to a raw HTML file.', 'Use a published page URL to avoid an extra asset redirect.')
    if (reserved.has(key) || (!page && !assets.has(rule.to)))
      fail('MISSING_TARGET', owner + ' has no published target at ' + rule.to, 'Choose a static page or a public file.')
    if (page && slash && pageURL(key, slash) !== rule.to)
      fail('INVALID_POLICY', owner + ' contradicts trailingSlash.', 'Use ' + pageURL(key, slash))
    rules.push(rule)
    if (page && source !== '/') rules.push({ ...rule, from: rule.from === source ? source + '/' : source })
  }
  return { schema: 1, executor: node ? 'node' : 'cloudflare-assets', rules, canonical }
}

export function redirectHandler(plan: RedirectPlan) {
  const moves = new Map(plan.rules.map(rule => [rule.from, rule]))
  return async (request: Request): Promise<Response | undefined> => {
    const url = new URL(request.url)
    const key = literal(url.pathname)
    if (!key) return
    if (plan.executor === 'cloudflare-assets' && key === '/_redirects') return new Response(null, { status: 404 })
    const move = moves.get(key)
    const to = move?.to ?? plan.canonical[key]
    if (!to) return
    if (!isRead(request.method)) return methodNotAllowed()
    return new Response(null, { status: move?.status ?? 301, headers: { Location: to + url.search } })
  }
}

export function assetRedirects(plan: RedirectPlan) {
  const lines = plan.rules.map(({ from, to, status }) => [from, to, status].join(' '))
  if (lines.length > 2000 || lines.some(line => line.length > 1000))
    fail('LIMIT', 'Expanded redirects exceed Cloudflare asset limits.', 'Use at most 2,000 static rules of 1,000 characters each.')
  return lines.join('\n') + '\n'
}
