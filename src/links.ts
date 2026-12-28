import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { match } from './route.js'
import type { Report } from './build.js'

export interface LocalLink {
  target: string
  line: number
  kind: 'page' | 'file' | 'request' | 'broken'
  problem?: string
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
export function traceLinks(routes: Report[], assets: Map<string, Buffer>, site = 'https://kiem.invalid') {
  const anchors = new Map<string, Set<string>>()
  const dynamic = routes.filter((r) => r.mode === 'request')
  const sources: { route: Report; base: URL; refs: { value: string; line: number }[] }[] = []
  for (const route of routes) {
    if (route.mode !== 'static') continue
    const path = route.path === '/' ? '/' : route.path + '/'
    const file = route.errorStatus ? route.path + '.html' : path + 'index.html'
    const doc = parse(assets.get(file)!.toString(), { sourceCodeLocationInfo: true })
    const ids = new Set<string>()
    const refs: { value: string; line: number }[] = []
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
        if (value !== undefined) refs.push({ value, line: el.sourceCodeLocation?.startLine ?? 1 })
        const line = (name: string) => el.sourceCodeLocation?.attrs?.[name]?.startLine ?? el.sourceCodeLocation?.startLine ?? 1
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
    for (const { value, line } of refs) {
      const url = URL.parse(value, base)
      // No network access. Never put credentials or query values into reports.
      if (url && (url.origin !== site || !['https:', 'http:'].includes(url.protocol))) continue
      const target = url ? url.pathname + url.hash : '(invalid URL)'
      if (seen.has(target)) continue
      seen.add(target)
      let path, hash
      try {
        if (!url) throw new Error()
        path = decodeURIComponent(url.pathname)
        hash = decodeURIComponent(url.hash.slice(1))
      } catch {
        links.push({ line, target, kind: 'broken', problem: 'invalid URL' })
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
