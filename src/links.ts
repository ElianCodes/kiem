import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { match } from './route.js'
import type { Report } from './build.js'

export interface LocalLink {
  target: string
  line: number
  kind: 'page' | 'file' | 'request' | 'host' | 'broken'
  method?: 'POST'
  problem?: string
}

interface Reference { value: string; line: number; method?: 'POST' }

export function describeLink(link: LocalLink) {
  const target = link.method ? link.method + ' ' + link.target : link.target
  return target + ' · ' + (link.kind === 'host' ? 'host-managed (unverified)' : link.problem ?? link.kind)
}

// A srcset URL runs to ASCII whitespace. Interior commas belong to the
// URL (including data URLs). Ignore descriptor text, not its candidate.
function* candidates(input: string) {
  const space = /[\t\n\f\r ]/
  let i = 0
  while (i < input.length) {
    if (space.test(input[i]) || input[i] === ',') { i++; continue }
    const start = i
    while (i < input.length && !space.test(input[i])) i++
    const token = input.slice(start, i)
    yield token.replace(/,+$/, '')
    if (token.endsWith(',')) continue
    let parens = false
    while (i < input.length) {
      const char = input[i++]
      if (char === ',' && !parens) break
      if (char === '(') parens = true
      if (char === ')') parens = false
    }
  }
}

// Parse generated documents only when requested. A link may point to a later
// route, so collect every anchor before resolving any destination.
export function traceLinks(routes: Report[], assets: Map<string, Buffer>, site = 'https://kiem.invalid', hostActions?: string[]) {
  const anchors = new Map<string, Set<string>>()
  const dynamic = routes.filter((r) => r.mode === 'request')
  const pages = new Map<string, Report>()
  const delegated = new Set(hostActions)
  const sources: { route: Report; base: URL; refs: Reference[] }[] = []
  for (const route of routes) {
    if (route.mode !== 'static') continue
    pages.set(route.path, route)
    const path = route.path === '/' ? '/' : route.path + '/'
    const file = route.errorStatus ? route.path + '.html' : path + 'index.html'
    const doc = parse(assets.get(file)!.toString(), { sourceCodeLocationInfo: true })
    const ids = new Set<string>()
    const refs: Reference[] = []
    const page = new URL(route.errorStatus ? file : path, site)
    let base: URL | null = null
    function visit(parent: DOM.ParentNode) {
      for (const el of parent.childNodes) {
        if (!('tagName' in el)) continue
        const tag = el.tagName
        const attr = (name: string) => el.attrs.find((a) => a.name === name)?.value
        const id = attr('id') ?? (tag === 'a' ? attr('name') : undefined)
        if (id) ids.add(id)
        if (tag === 'base' && !base && attr('href')) base = URL.parse(attr('href')!, page)
        const resource = tag === 'link' && /\b(stylesheet|icon|preload|modulepreload|manifest)\b/i.test(attr('rel') ?? '')
        const value = tag === 'a' || tag === 'area' || resource ? attr('href')
          : tag === 'form' ? attr('action') : attr('src')
        const line = (name: string) => el.sourceCodeLocation?.attrs?.[name]?.startLine ?? el.sourceCodeLocation?.startLine ?? 1
        if (value !== undefined) {
          if (tag === 'form' && attr('method')?.toLowerCase() === 'post')
            refs.push({ value, line: line('action'), method: 'POST' })
          else refs.push({ value, line: el.sourceCodeLocation?.startLine ?? 1 })
        }
        if (tag === 'img' || (tag === 'source' && 'tagName' in parent && parent.tagName === 'picture')) {
          for (const candidate of candidates(attr('srcset') ?? ''))
            refs.push({ value: candidate, line: line('srcset') })
        }
        if (tag === 'meta' && attr('property')?.toLowerCase() === 'og:image' && attr('content'))
          refs.push({ value: attr('content')!, line: line('content') })
        visit(el)
      }
    }
    visit(doc)
    anchors.set(file, ids)
    sources.push({ route, base: base ?? page, refs })
  }
  for (const { route, base, refs } of sources) {
    const seen = new Set<string>()
    const links: LocalLink[] = []
    for (const { value, line, method } of refs) {
      const url = URL.parse(value, base)
      // No network access. Never put credentials or query values into reports.
      if (url && (url.origin !== site || !['https:', 'http:'].includes(url.protocol))) continue
      const target = url ? url.pathname + (method ? '' : url.hash) : '(invalid URL)'
      const key = method ? method + ' ' + target : target
      if (seen.has(key)) continue
      seen.add(key)
      let path, hash
      try {
        if (!url) throw new Error()
        path = decodeURIComponent(url.pathname)
        hash = method ? '' : decodeURIComponent(url.hash.slice(1))
      } catch {
        links.push({ line, target, method, kind: 'broken', problem: 'invalid URL' })
        continue
      }
      if (method) {
        // A prerendered page shadows dynamic patterns. Its GET asset alone
        // cannot handle a write. Prefer a real Kiem handler over a declaration.
        const receiver = pages.get(path.replace(/\/$/, '') || '/') ?? dynamic.find(r => match(r.path, path))
        if (receiver?.methods?.includes(method)) links.push({ line, target, method, kind: 'request' })
        else if (delegated.has(url.pathname)) links.push({ line, target, method, kind: 'host' })
        else links.push({ line, target, method, kind: 'broken', problem: 'missing POST handler' })
        continue
      }
      const file = assets.has(path) ? path : path.replace(/\/$/, '') + '/index.html'
      const ids = anchors.get(file)
      if (ids && hash && !ids.has(hash) && hash.toLowerCase() !== 'top')
        links.push({ line, target, kind: 'broken', problem: 'missing anchor' })
      else if (ids) links.push({ line, target, kind: 'page' })
      else if (assets.has(file)) links.push({ line, target, kind: 'file' })
      else if (dynamic.some((r) => match(r.path, path))) links.push({ line, target, kind: 'request' })
      else links.push({ line, target, kind: 'broken', problem: 'missing page or file' })
    }
    route.links = links
  }
}
