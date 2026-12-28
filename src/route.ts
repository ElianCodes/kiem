import { render, validate, type ClientTrace, type Template } from './template.js'

type Params = Record<string, string>
export type Data = Record<string, unknown>
export interface Loader {
  render?: 'static' | 'request'
  paths?: () => Params[] | Promise<Params[]>
  load?: (context: { params: Params; request?: Request }) => Data | Promise<Data>
}
export interface Page {
  pattern: string
  template: Template
  components: Record<string, Template>
  loader?: string
  clientSources: string[]
  tailwind?: boolean
}

export function match(pattern: string, pathname: string): Params | undefined {
  const values = pathname.replace(/\/$/, '').split('/')
  const keys = pattern.replace(/\/$/, '').split('/')
  if (keys.length !== values.length) return
  const params: Params = Object.create(null)
  for (const [index, segment] of keys.entries()) {
    if (segment.startsWith('[')) {
      if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_-]*$/u.test(values[index])) return
      params[segment.slice(1, -1)] = values[index]
    } else if (values[index] !== segment) return
  }
  return params
}

export function pathnameFor(pattern: string, params: Params) {
  return pattern.replace(/\[(\w+)\]/g, (_, key) => {
    const value = params?.[key]
    if (typeof value !== 'string' || !/^[\p{L}\p{N}_-]+$/u.test(value))
      throw new Error(`${pattern}: invalid or missing path parameter "${key}"`)
    return value
  })
}

export function documentFor(page: Page, data: Data, script: string, trace?: ClientTrace): string {
  let html = render(page.template, data, page.components, trace)
  if (!/^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\b|<html\b)/i.test(html)) {
    const title = page.pattern.replace(/^\//, '') || 'Home'
    html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body>${html}</body></html>`
  }
  if (page.tailwind) {
    const link = '<link rel="stylesheet" href="/_kiem/tailwind.css">'
    const head = /<head(?:\s[^>]*)?>/i
    if (head.test(html)) html = html.replace(head, (tag) => tag + link)
    else html = html.replace(/<html(?:\s[^>]*)?>/i, (tag) => tag + '<head>' + link + '</head>')
  }
  if (page.clientSources.length && /\sdata-state\s*=/i.test(html)) {
    const tag = `<script type="module" src="${script}"></script>`
    const end = html.toLowerCase().lastIndexOf('</body>')
    html = end < 0 ? html + tag : html.slice(0, end) + tag + html.slice(end)
  }
  validate(html, page.template.file)
  return html
}

export async function renderPage(
  page: Page,
  mod: Loader,
  params: Params,
  script: string,
  request?: Request,
  trace?: ClientTrace,
) {
  const data = mod.load ? await mod.load({ params, request }) : {}
  if (!data || Array.isArray(data) || typeof data !== 'object')
    throw new Error(`${page.loader}: load() must return an object`)
  return documentFor(page, data, script, trace)
}

export function requestHandler(routes: [Page, Loader][], staticPaths: string[], script: string) {
  const files = new Set(staticPaths)
  return async (request: Request): Promise<Response | undefined> => {
    const path = decodeURIComponent(new URL(request.url).pathname).replace(/\/$/, '') || '/'
    if (files.has(path)) return
    for (const [page, mod] of routes) {
      const params = match(page.pattern, path)
      if (!params) continue
      const html = await renderPage(page, mod, params, script, request)
      return new Response(html, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' },
      })
    }
  }
}
