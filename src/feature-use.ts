import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { contentTemplates } from './content-templates.js'
import { featuresList } from './feature-packages.js'
import { isMotionAttribute } from './motion.js'
import { files, isEndpointFile, isPageFile, routePattern } from './route-files.js'
import { inspectServer } from './server-requirements.js'
import { isTailwindPath } from './tailwind.js'

export type Use = { file: string; reason: string; route?: string; line?: number }

// Read the source, never a build manifest that may be stale. Use the same
// server declaration analysis as doctor, including indeterminate exports.
export async function inspectUses(root: string, project?: string) {
  const sources = [...files(join(root, 'src/pages'))]
  const pages = sources.filter(isPageFile)
  const endpoints = sources.filter(isEndpointFile)
  const serverRequirements = await inspectServer(root, pages, endpoints, new Set(sources), project)
  const uses: Record<string, Use[]> = { markdown: [], motion: [], tailwind: [], blog: [], docs: [] }
  // Existing custom loaders continue to own their views after disabling a
  // preset. Leave both authored pages and generated templates on disk.
  for (const page of pages) {
    if (!Object.hasOwn(contentTemplates, page)) continue
    const stem = page.slice(0, -5)
    if (['ts', 'js', 'mjs'].some(ext => sources.includes(stem + '.page.' + ext))) continue
    const feature = page.split('/')[0]
    uses[feature].push({ file: 'src/pages/' + page, reason: 'move this ' + feature + ' template or give it its own loader' })
  }
  const shared = new Set<string>()
  const theme = 'src/styles/tailwind.css'
  if (existsSync(join(root, theme))) uses.tailwind.push({ file: theme, reason: 'custom theme' })
  for (const path of files(join(root, 'src'))) {
    const file = 'src/' + path
    if (path.startsWith('pages/') && path.endsWith('.md')) {
      uses.markdown.push({ file, route: routePattern(path.slice(6, -3)), reason: 'Markdown page' })
    }
    if (!/\.(?:[cm]?[jt]sx?|kiem|html|md|css)$/.test(path)) continue
    const text = readFileSync(join(root, file), 'utf8')
    if (/\.[cm]?[jt]sx?$/.test(path) && text.includes('.md')) {
      const { default: ts } = await import('typescript')
      if (ts.preProcessFile(text).importedFiles.some(ref => ref.fileName.endsWith('.md')))
        uses.markdown.push({ file, reason: 'Markdown document import' })
    }
    if (text.includes('@kiemlabs/')) {
      for (const name of featuresList) {
        const pkg = '@kiemlabs/' + name
        if (text.includes(pkg)) shared.add(pkg)
      }
    }
    if (!/^(?:pages|components|layouts)\/.*\.(?:kiem|html)$/.test(path)) continue
    function visit(node: DOM.Node) {
      if ('attrs' in node) {
        for (const { name, value } of node.attrs) {
          const key = name === 'data-markdown' ? 'markdown' : isMotionAttribute(name) ? 'motion'
            : name === 'href' && isTailwindPath(value) ? 'tailwind' : undefined
          if (key) uses[key].push({ file, reason: name, line: node.sourceCodeLocation?.attrs?.[name]?.startLine })
        }
        if ('content' in node) visit(node.content)
      }
      if ('childNodes' in node) for (const item of node.childNodes) visit(item)
    }
    visit(parse(text, { sourceCodeLocationInfo: true }))
  }
  return { pages, endpoints, serverRequirements, shared, uses }
}

export type Usage = Awaited<ReturnType<typeof inspectUses>>

export function removalBlockers(usage: Usage, removed: string[], after: Record<string, unknown>) {
  const blockers: Use[] = []
  const setting = (reason: string) => blockers.push({ file: 'kiem.config.json', reason })
  for (const name of removed) blockers.push(...(usage.uses[name] ?? []))
  if (removed.includes('markdown')) {
    if (after.blog) setting('blog requires Markdown')
    if (after.docs) setting('docs requires Markdown')
  }
  if (removed.includes('cloudflare')) {
    for (const key of ['cloudflareBindings', 'cloudflareDomain', 'redirectsInWorker'])
      if (after[key] !== undefined && after[key] !== false) setting(key)
  }
  const removingServer = removed.some(name => name === 'cloudflare' || name === 'node')
  if (removingServer && !after.node && !after.cloudflare) blockers.push(...usage.serverRequirements)
  if ((removingServer || removed.includes('netlify') || removed.includes('vercel')) &&
      !after.node && !after.cloudflare && !after.netlify && !after.vercel) {
    if (Array.isArray(after.redirects) && after.redirects.length) setting('redirects')
    if (after.trailingSlash) setting('trailingSlash')
  }
  return blockers
}
