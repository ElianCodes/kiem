import { issue } from './diagnostic.js'
import { isRead, methodNotAllowed } from './endpoint.js'
import { match, type requestHandler } from './route.js'
import type { Route } from './project.js'

type Slash = 'always' | 'never' | 'ignore'
type Move = { from: string; to: string; status: 301 | 302 }
export type RedirectConfig = { redirects?: Move[]; trailingSlash?: Slash; redirectsInWorker?: boolean }
export type RedirectPlan = {
  schema: 1
  executor: 'node' | 'cloudflare-assets' | 'cloudflare-worker' | 'netlify' | 'vercel'
  requestPaths?: { slash: 'always' | 'never'; patterns: { pattern: string; page: boolean }[] }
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

// The CDN compares the serialized path. Keep a literal + distinct from %2B.
// Validate the whole path with literal() first, including any escaped separators.
function netlifySource(path: string) {
  return path.split('/').map(part => part.split('+').map(piece =>
    encodeURIComponent(decodeURIComponent(piece))).join('+')).join('/')
}

export function redirectConfig(value: Record<string, unknown>): RedirectConfig {
  if (value.redirectsInWorker !== undefined && typeof value.redirectsInWorker !== 'boolean')
    fail('INVALID_POLICY', 'Invalid redirectsInWorker.', 'Use a boolean to opt in to Worker-first routing.')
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
    return { from: value.netlify ? netlifySource(rule.from) : from, to, status: rule.status }
  })
  return {
    ...(value.redirectsInWorker !== undefined && { redirectsInWorker: value.redirectsInWorker }),
    ...(slash && { trailingSlash: slash }),
    ...(redirects.length && { redirects }),
  }
}

const base = (path: string) => path.replace(/\/$/, '') || '/'
export function pageURL(path: string, slash?: Slash, plan?: RedirectPlan) {
  if (path === '/' || slash === 'never') return path
  if (plan?.executor === 'netlify' && plan.canonical[literal(path) + '/']) return path
  return path + '/'
}

export function planRedirects(
  config: RedirectConfig & { node: boolean; cloudflare: boolean; netlify?: boolean; vercel?: boolean; hostActions?: string[] },
  routes: Route[], files: string[], site?: string,
): RedirectPlan | undefined {
  const { redirects = [], trailingSlash: slash, node, cloudflare } = config
  if (!redirects.length && !slash) return
  const host = config.netlify ? 'netlify' : config.vercel ? 'vercel' : undefined
  if ([node, cloudflare, config.netlify, config.vercel].filter(Boolean).length !== 1)
    fail('UNSUPPORTED', 'Redirects require one adapter.', 'Choose node, cloudflare, netlify or vercel.')
  const requests = routes.filter(r => r.mode === 'request')
  // Keep the adapter's existing dispatch for APIs and actions. With only
  // request pages the default is assets first, so switching costs extra.
  const hasHandlers = routes.some(r => r.methods)
  const worker = cloudflare && (requests.length > 0 || hasHandlers)
  if (config.redirectsInWorker === true && !worker)
    fail('INVALID_POLICY', 'There is no Cloudflare Worker to execute the redirect policy.',
      'Remove redirectsInWorker or use a Cloudflare project with request routes.')
  if (worker && hasHandlers && config.redirectsInWorker === false)
    fail('INVALID_POLICY', 'An API or action already requires Worker-first routing.',
      'Remove redirectsInWorker to keep that dispatch, or manage redirects outside Kiem.')
  if (worker && !hasHandlers && !config.redirectsInWorker)
    fail('UNSUPPORTED', 'Handling redirects before static assets adds Worker invocations.',
      'Set "redirectsInWorker": true to run the Worker first, or keep redirects on the host.')
  // Use the same order and segment rules as requestHandler. Static pages win for reads.
  const requestOwner = (key: string) => {
    const path = decodeURIComponent(key)
    return requests.find(r => match(r.pattern, path))
  }
  const actions = new Set<string>()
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
    if (route.mode === 'request' || !('template' in route) || route.pattern === '/404' || route.pattern === '/500') continue
    for (const path of route.paths) {
      const key = literal(path)
      if (!key) fail('INVALID_PATH', 'Unsupported published path in ' + route.template.file, 'Use an unambiguous page path.')
      pages.set(key, route.template.file)
      if (route.methods) actions.add(key)
      reserved.add((key === '/' ? '' : key) + '/index.html')
      if (key !== '/' && slash && slash !== 'ignore')
        canonical[slash === 'never' ? key + '/' : key] = pageURL(key, slash)
    }
  }
  const pretty = new Map<string, string>()
  for (const file of assets) {
    if (file.endsWith('/index.html')) reserved.add(file.slice(0, -11) || '/')
    // Unforced Netlify moves lose to existing assets. Its local static handler
    // also probes .html and .htm before the generated page's index.html.
    if (host === 'netlify' && /\.html?$/.test(file)) {
      const alias = file.replace(/\.html?$/, '')
      pretty.set(alias, file)
      if (alias.endsWith('/index')) pretty.set(alias.slice(0, -6) || '/', file)
    }
  }
  const directories = new Set<string>()
  if (host === 'netlify') {
    for (const path of [...assets, ...pages.keys()]) {
      for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1))
        directories.add(path.slice(0, i))
    }
  }
  // Compare ownership with the same encoding used for pages and public files.
  const ownerKey = (path: string) => base(path.replaceAll('+', '%2B'))
  const sources = new Map<string, number>()
  for (const [i, rule] of redirects.entries()) {
    const key = ownerKey(rule.from)
    const previous = sources.get(base(rule.from))
    const owner = previous !== undefined ? 'redirects[' + previous + ']' : pages.get(key) ?? requestOwner(key)?.loader ??
      (assets.has(key) ? 'public' + key : pretty.has(key) ? 'public' + pretty.get(key) : undefined)
    if (owner || reserved.has(key) || /^\/(?:_kiem|node_modules|%40[^/]*)(?:\/|$)/.test(key))
      fail('CONFLICT', 'redirects[' + i + '] shadows ' + (owner || 'a reserved URL') + ' at ' + key, 'Choose an unowned source.')
    sources.set(base(rule.from), i)
  }

  const rules: Move[] = []
  const destinations = new Map<string, string>()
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
    const request = pages.has(key) ? undefined : requestOwner(key)
    if (actions.has(key) || (request && (!('template' in request) || request.methods)))
      fail('UNSUPPORTED', owner + ' targets an API or form action at ' + key, 'Choose a read-only page or public file.')
    const page = pages.has(key) || !!request
    if (page && pretty.has(key))
      fail('CONFLICT', owner + ' targets both a page and public' + pretty.get(key), 'Rename the public HTML file or choose an unambiguous page.')
    if (host === 'netlify' && page && key !== '/') {
      // Netlify redirects directory indexes to /page/ and flat HTML to /page.
      // Choose one physical file per target so an alias needs just one hop.
      const prior = destinations.get(key)
      if (prior && prior !== rule.to)
        fail('INVALID_POLICY', owner + ' disagrees with another destination at ' + key,
          'Use ' + prior + ' for every move to this page.')
      destinations.set(key, rule.to)
      if (rule.to === key) {
        const html = key + '.html'
        if (sources.has(html) || pages.has(html) || assets.has(key) || reserved.has(html) ||
            directories.has(html))
          fail('CONFLICT', owner + ' needs a free output at ' + html, 'Use ' + key + '/ or rename the conflicting file.')
        canonical[key + '/'] = key
      } else canonical[key] = rule.to
    }
    if ((cloudflare || (host === 'netlify' && !page)) && /\.html$/i.test(key))
      fail('UNSUPPORTED', owner + ' points to a raw HTML file.', 'Use a published page URL to avoid an extra asset redirect.')
    if (reserved.has(key) || (!page && !assets.has(rule.to)))
      fail('MISSING_TARGET', owner + ' has no published target at ' + rule.to, 'Choose a published page or a public file.')
    if (page && slash && slash !== 'ignore' && pageURL(key, slash) !== rule.to)
      fail('INVALID_POLICY', owner + ' contradicts trailingSlash.', 'Use ' + pageURL(key, slash))
    rules.push(rule)
    if (page && source !== '/') rules.push({ ...rule, from: rule.from === source ? source + '/' : source })
  }
  // A move rejects POST, including on the expanded slash spelling. A host
  // rewrite for the identical URL would make the result depend on dispatch order.
  const delegated = new Set(config.hostActions)
  for (const { from } of rules) {
    const key = ownerKey(from)
    const normalized = host === 'netlify' && (delegated.has(key) || delegated.has(key + '/') ||
      delegated.has(base(from)) || delegated.has(base(from) + '/'))
    if (delegated.has(from) || normalized)
      fail('CONFLICT', 'A redirect shadows the host POST at ' + from,
        'Use separate URLs for a page move and a host-managed form submission.')
  }
  const plan: RedirectPlan = {
    schema: 1, executor: host ?? (node ? 'node' : worker ? 'cloudflare-worker' : 'cloudflare-assets'), rules, canonical,
  }
  if (requests.length && slash && slash !== 'ignore')
    plan.requestPaths = { slash, patterns: requests.map(route => ({ pattern: route.pattern, page: 'template' in route })) }
  return plan
}

export function flatPagePaths(plan?: RedirectPlan) {
  const paths = plan?.executor === 'netlify' ? Object.values(plan.canonical) : []
  return new Set(paths.filter(to => !to.endsWith('/')).map(decodeURIComponent))
}

export function redirectHandler(plan: RedirectPlan) {
  // Netlify normalizes sources even for public-file destinations.
  const source = plan.executor === 'netlify' ? base : (key: string) => key
  const moves = new Map(plan.rules.map(rule => [source(rule.from), rule]))
  const handle = async (request: Request): Promise<Response | undefined> => {
    const url = new URL(request.url)
    const key = literal(url.pathname)
    if (!key) return
    if ((plan.executor === 'cloudflare-assets' || plan.executor === 'netlify') && key === '/_redirects') return new Response(null, { status: 404 })
    const move = moves.get(source(plan.executor === 'netlify' ? netlifySource(url.pathname) : key))
    // Never consume an action body while normalizing a page URL.
    if (!isRead(request.method)) return move ? methodNotAllowed() : undefined
    let to = move?.to ?? plan.canonical[key]
    if (!to && plan.requestPaths) {
      const path = base(key)
      const canonical = pageURL(path, plan.requestPaths.slash)
      if (canonical !== key) {
        const decoded = decodeURIComponent(path)
        if (plan.requestPaths.patterns.find(r => match(r.pattern, decoded))?.page) to = canonical
      }
    }
    if (!to) return
    return new Response(null, { status: move?.status ?? 301, headers: { Location: to + url.search } })
  }
  if (plan.executor !== 'netlify') return handle
  return Object.assign(handle, { flatPages: flatPagePaths(plan) })
}

export function withRedirects(plan: RedirectPlan, next: ReturnType<typeof requestHandler>) {
  const redirect = redirectHandler(plan)
  const handle = async (...args: Parameters<typeof next>) =>
    (await redirect(args[0])) ?? next(...args)
  return Object.assign(handle, { acceptsWrites: true })
}

export function assetRedirects(plan: RedirectPlan) {
  const lines = plan.rules.map(({ from, to, status }) => [from, to, status].join(' '))
  if (lines.length > 2000 || lines.some(line => line.length > 1000))
    fail('LIMIT', 'Expanded redirects exceed Cloudflare asset limits.', 'Use at most 2,000 static rules of 1,000 characters each.')
  return lines.join('\n') + '\n'
}
