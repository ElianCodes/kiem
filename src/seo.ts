import { html, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import type { Report } from './build.js'
import type { Diagnostic } from './diagnostic.js'

type Page = Pick<Report, 'path' | 'file'>
type Match = Page & { line: number }

function attr(el: DOM.Element, key: string) {
  return el.attrs.find(a => a.name === key)?.value.trim() ?? ''
}

function text(el: DOM.Element) {
  return el.childNodes.map(n => 'value' in n ? n.value : '').join('')
}

function line(el?: DOM.Element) {
  return el?.sourceCodeLocation?.startLine ?? 1
}

function warning(page: Page, line: number, code: string, message: string, hint: string): Diagnostic {
  return { severity: 'warning', phase: 'check', origin: 'generated', file: page.file, route: page.path, line, code, message, hint }
}

function absolute(value: string) {
  // URL.parse alone accepts "https:example.com" and repairs missing slashes.
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\\\s]/.test(value)) return
  const url = URL.parse(value)
  if (url && !url.username && !url.password) return url
}

function excluded(content: string) {
  // "none" is also a value in directives such as "max-image-preview: none".
  return content.toLowerCase().replace(/:\s+/g, ':').split(/[,\s]+/).some(t => t === 'noindex' || t === 'none')
}

// The generated sitemap is a list of self-canonical, indexable static URLs.
// A noindex route can still serve HTML and remain a valid link destination.
export function includeInSitemap(doc: DOM.Document, href: string) {
  let indexable = true
  let canonical = false
  function visit(parent: DOM.ParentNode) {
    for (const el of parent.childNodes) {
      if (!('tagName' in el) || el.namespaceURI !== html.NS.HTML) continue
      if (el.tagName === 'meta' && attr(el, 'name').toLowerCase() === 'robots' && excluded(attr(el, 'content')))
        indexable = false
      if ('tagName' in parent && parent.tagName === 'head' && el.tagName === 'link' &&
          attr(el, 'rel').toLowerCase().split(/\s+/).includes('canonical')) {
        if (canonical || absolute(attr(el, 'href'))?.href !== href) indexable = false
        canonical = true
      }
      visit(el)
    }
  }
  visit(doc)
  return indexable
}

function record(index: Map<string, Match[]>, key: string, page: Page, element: DOM.Element) {
  const matches = index.get(key) ?? []
  matches.push({ path: page.path, file: page.file, line: line(element) })
  index.set(key, matches)
}

// Inspect the same parsed HTML as the script budget. Keep only comparisons and
// diagnostic locations across pages. Never send metadata values to the reporter.
export class SeoAudit {
  private pages = new Map<string, Diagnostic[]>()
  private titles = new Map<string, Match[]>()
  private canonicals = new Map<string, Match[]>()

  add(page: Page, doc: DOM.Document) {
    const tags: DOM.Element[] = []
    const invalidJson: number[] = []
    let noindex = false
    let headLine = 1
    function visit(parent: DOM.ParentNode) {
      for (const el of parent.childNodes) {
        if (!('tagName' in el)) continue
        if (el.namespaceURI === html.NS.HTML) {
          if (el.tagName === 'head') headLine = line(el)
          if ('tagName' in parent && parent.tagName === 'head') tags.push(el)
          if (el.tagName === 'meta' && attr(el, 'name').toLowerCase() === 'robots' &&
              excluded(attr(el, 'content'))) noindex = true
          if (el.tagName === 'script' && /^application\/ld\+json\s*(?:;|$)/i.test(attr(el, 'type'))) {
            try { JSON.parse(text(el)) } catch { invalidJson.push(line(el)) }
          }
        }
        visit(el)
      }
    }
    visit(doc)
    if (noindex) return
    const findings: Diagnostic[] = []
    this.pages.set(page.path, findings)
    const warn = (code: string, message: string, hint: string, el?: DOM.Element) =>
      findings.push(warning(page, el ? line(el) : headLine, code, message, hint))

    const titles = tags.filter(t => t.tagName === 'title')
    const title = titles[0] && text(titles[0]).trim().replace(/\s+/g, ' ')
    if (titles.length > 1)
      warn('SEO_MULTIPLE_TITLES', 'More than one <title> in the head.',
        'Let the page supply one title to the layout.', titles[1])
    else if (!title)
      warn('SEO_MISSING_TITLE', 'Missing or empty page title.',
        'Add a <title> that describes this page in the browser tab.', titles[0])
    else record(this.titles, title.normalize().toLowerCase(), page, titles[0])

    const meta = tags.filter(t => t.tagName === 'meta')
    const descriptions = meta.filter(t => attr(t, 'name').toLowerCase() === 'description')
    if (!descriptions.some(t => attr(t, 'content')))
      warn('SEO_MISSING_DESCRIPTION', 'Missing or empty meta description.',
        'Summarize what visitors can do here in <meta name="description" content="…">.', descriptions[0])

    const links = tags.filter(t => t.tagName === 'link' && attr(t, 'rel').toLowerCase().split(/\s+/).includes('canonical'))
    let canonical: URL | undefined
    if (links.length > 1)
      warn('SEO_MULTIPLE_CANONICAL', 'More than one canonical link in the head.',
        'Choose one preferred URL and check whether both the page and layout set it.', links[1])
    else if (!links.length || !attr(links[0], 'href'))
      warn('SEO_MISSING_CANONICAL', 'Missing or empty canonical link.',
        'Set <link rel="canonical" href="…"> to the preferred public URL unless you provide it in HTTP headers.', links[0])
    else {
      const href = attr(links[0], 'href')
      const url = absolute(href)
      if (!url || href.includes('#'))
        warn('SEO_INVALID_CANONICAL', 'Expected an absolute HTTP(S) canonical without credentials or a fragment.',
          'Use the full public URL to make the destination unambiguous across hosts.', links[0])
      else {
        canonical = url
        record(this.canonicals, url.href, page, links[0])
      }
    }

    const og = new Map<string, DOM.Element>()
    const images: DOM.Element[] = []
    for (const tag of meta) {
      const property = attr(tag, 'property').toLowerCase()
      const key = property === 'og:image:url' ? 'og:image' : property
      if (key === 'og:image' && attr(tag, 'content')) images.push(tag)
      if (key.startsWith('og:') && attr(tag, 'content') && !og.has(key)) og.set(key, tag)
    }
    const missing = ['og:title', 'og:type', 'og:url', 'og:image'].filter(key => !og.has(key))
    if (missing.length)
      warn('SEO_MISSING_OG', 'Missing Open Graph properties: ' + missing.join(', ') + '.',
        'Add the missing <meta property="og:…" content="…"> tags in the head for shared previews.')
    const link = og.get('og:url')
    if (link) {
      const url = absolute(attr(link, 'content'))
      if (!url)
        warn('SEO_INVALID_OG_URL', 'Invalid og:url.', 'Use an absolute HTTP(S) URL for the shared page.', link)
      else if (canonical && canonical.href !== url.href)
        warn('SEO_OG_URL_MISMATCH', 'og:url and the canonical link point to different URLs.',
          'Use the same preferred URL for search and sharing.', link)
    }
    for (const image of images) {
      if (!absolute(attr(image, 'content')))
        warn('SEO_INVALID_OG_IMAGE', 'Invalid og:image URL.', 'Use an absolute HTTP(S) image URL for the preview.', image)
    }
    for (const position of invalidJson)
      findings.push(warning(page, position, 'SEO_INVALID_JSON_LD', 'A JSON-LD script contains invalid JSON.',
        'Check the rendered script with JSON.parse. Bind a loader object with data-json or use literal JSON.'))
  }

  // Group collisions once, even for thousands of pages from a single layout.
  // Route selection limits the findings, never the comparison set.
  report(routes: Report[]) {
    const selected = new Set(routes.map(r => r.path).filter(path => this.pages.has(path)))
    const warnings = Array.from(selected).flatMap(path => this.pages.get(path)!)
    function duplicates(index: Map<string, Match[]>, code: string, label: string, hint: string) {
      for (const matches of index.values()) {
        if (matches.length < 2) continue
        const current = matches.find(m => selected.has(m.path))
        if (!current) continue
        const diagnostic = warning(current, current.line, code, matches.length + ' pages share the same ' + label + '.', hint)
        diagnostic.related = matches.filter(m => m !== current).slice(0, 3).map(m => ({
          file: m.file, line: m.line, message: 'Same ' + label + ' on ' + m.path + ' in generated HTML',
        }))
        warnings.push(diagnostic)
      }
    }
    duplicates(this.titles, 'SEO_DUPLICATE_TITLE', 'title', 'Give each page a distinct title so readers can tell the results apart.')
    duplicates(this.canonicals, 'SEO_DUPLICATE_CANONICAL', 'canonical URL',
      'Keep this if the pages are intentional copies. Otherwise give each page its own preferred URL.')
    return { checked: selected.size, skipped: routes.length - selected.size, warnings }
  }
}
