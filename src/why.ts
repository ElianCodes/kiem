import { describeMotion } from './motion.js'
import { quote, serverOutput } from './server-requirements.js'
import { describeClient } from './describe-client.js'
import { describeGenerator } from './generator.js'
import type { Report } from './build.js'
import { describeLink, type LocalLink } from './links.js'
import { isTailwindPath } from './tailwind.js'

type Options = { motion?: boolean; js?: boolean; css?: boolean; server?: boolean; links?: boolean; root?: string }
type Resource = Report['scripts'][number]
const number = new Intl.NumberFormat('en-US')
const size = (n: number | null) => n === null ? 'unknown' : number.format(n) + ' B'
const total = (n: number, unknown: boolean) => unknown ? (n ? size(n) + ' + unknown' : 'unknown') : size(n)
const runtime = ({ source, bytes }: Resource) => source.startsWith('/_kiem/client-') && bytes !== null
const endpoint = (r: Report) => !!r.methods && r.loader === r.file
const action = (r: Report) => !endpoint(r) && r.methods?.includes('POST')
const broken = (r: Report) => r.links?.filter(link => link.problem) ?? []

function mode(r: Report) {
  if (endpoint(r)) return 'API · ' + r.methods!.join(', ')
  return r.mode + (action(r) ? ' + POST' : '')
}

function cssSize(r: Report) {
  const bytes = r.stylesheets.reduce((sum, item) => sum + (item.bytes ?? 0), 0)
  if (r.mode === 'request') return bytes ? size(bytes) + ' + unknown' : 'unknown'
  return total(bytes, r.stylesheets.some(item => item.bytes === null))
}

function source(item: Resource) {
  if (runtime(item)) return 'Kiem runtime · ' + item.source
  if (item.bytes === null || !item.source.startsWith('/')) return item.source
  if (isTailwindPath(item.source)) return 'Tailwind · ' + item.source
  if (item.source.startsWith('/_kiem/motion-')) return 'Kiem Motion · ' + item.source
  return 'public' + item.source
}

function jsSources(r: Report) {
  const bindings = r.clientSources.map(file => file.split('/').at(-1))
  const scripts = r.scripts.filter(item => !runtime(item)).map(item => item.source)
  return [...new Set([...bindings, ...scripts])].join(', ')
}

function linkCount(r: Report) {
  if (r.mode === 'request') return '—'
  const problems = broken(r).length
  return problems ? problems + ' broken' : String(r.links?.length ?? 0)
}

function traceCommand(routes: Report[], { js, css, server, links, root }: Options) {
  const problem = routes.find(r => (links && broken(r).length) || (js && r.unmeasuredScripts)
    || (css && r.stylesheets.some(item => item.bytes === null)))
  const example = routes.find(r => (js && r.scripts.length) || (css && r.stylesheets.length)
    || (server && (r.mode === 'request' || action(r))))
  const target = problem ?? example ?? routes.find(r => r.path === '/') ?? routes[0]
  const flags = [js && '--js', css && '--css', server && '--server', links && '--links'].filter(Boolean)
  if (root) flags.push('--root', quote(root))
  return ['kiem why', quote(target.path), ...flags].join(' ')
}

// Keep embedded control characters out of the terminal, including in file names.
const clean = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, '�')

function wrap(text: string, width: number, indent = 0) {
  const lines = []
  while (text.length > width) {
    const space = text.lastIndexOf(' ', width)
    const slash = text.lastIndexOf('/', width - 1)
    const end = space > 0 ? space : slash > 0 ? slash + 1 : width
    lines.push(text.slice(0, end))
    text = text.slice(end + (space > 0 ? 1 : 0))
  }
  return [...lines, text].join('\n' + ' '.repeat(indent))
}

// Keep the terminal layout separate from the stable JSON reasons and inspect output.
export function formatWhy(routes: Report[], options: Options, width = process.stdout.columns || 100): string {
  if (!routes.length) return 'No routes to explain. Check the entries returned by paths().'
  const { env, stdout } = process
  const color = !env.NO_COLOR && !env.NODE_DISABLE_COLORS && env.FORCE_COLOR !== '0' && env.TERM !== 'dumb'
    && (stdout.isTTY || !!env.FORCE_COLOR)
  const paint = (code: number, text: string) => color ? `\x1b[${code}m${text}\x1b[0m` : text
  const title = (text: string) => paint(1, text)
  const path = (text: string) => paint(36, text)
  const warn = (text: string) => paint(33, text)
  const lines: string[] = []
  const { js, css, server, links, motion } = options
  if (motion) {
    const base = js || css || links || server ? formatWhy(routes, { ...options, motion: false }, width) + '\n\n' : ''
    return base + routes.map(route => {
      const text = [path(clean(route.path)), ...describeMotion(route).map(line => '  ' + clean(line))]
      if (route.motion?.css) text.push('', route.motion.css.trimEnd())
      return text.join('\n')
    }).join('\n\n')
  }
  const all = !js && !css && !server && !links
  width = Math.max(width, 24)

  function row(label: string, value: string, heading = false, warning = false) {
    const left = (heading ? '' : '  ') + label
    const indent = Math.max(12, left.length + 2)
    const prefix = heading ? title(left) : warning ? warn(left) : left
    if (indent > width / 2 || (width < 46 && value.length > width - indent))
      lines.push(prefix, '    ' + wrap(clean(value), width - 4, 4))
    else lines.push(prefix + ' '.repeat(indent - left.length) + wrap(clean(value), width - indent, indent))
  }

  function linkRow(link: LocalLink) {
    row('Line ' + link.line, describeLink(link), false, !!link.problem)
  }

  if (routes.length > 1) {
    const columns: Record<string, (r: Report) => string> = { Route: r => r.path, Render: mode }
    if (js || all) columns.JS = r => endpoint(r) ? '—' : total(r.jsBytes, r.unmeasuredScripts)
    if (css || all) columns.CSS = r => endpoint(r) ? '—' : cssSize(r)
    if (links) columns.Links = linkCount
    if (server) columns.Source = r => r.loader ?? r.file
    if ((js || all) && routes.some(r => r.scripts.length)) columns['JS source'] = jsSources
    if (css && routes.some(r => r.stylesheets.length))
      columns['CSS source'] = r => r.stylesheets.map(item => item.source).join(', ')
    const headers = Object.keys(columns)
    const rows = routes.map(r => headers.map(key => clean(columns[key](r))))
    const widths = headers.map((header, i) => rows.reduce((max, row) => Math.max(max, row[i].length), header.length))
    const fits = widths.reduce((sum, width) => sum + width + 2, -2) <= width
    const tableRow = (cells: string[], head = false) => cells.map((cell, i) => {
      const aligned = ['JS', 'CSS', 'Links'].includes(headers[i]) ? cell.padStart(widths[i]) : cell.padEnd(widths[i])
      const text = i === cells.length - 1 ? aligned.trimEnd() : aligned
      return head ? title(text) : i === 0 ? path(text) : /unknown|broken/.test(cell) ? warn(text) : text
    }).join('  ').trimEnd()
    if (fits) lines.push(tableRow(headers, true))
    rows.forEach((cells, i) => {
      if (fits) lines.push(tableRow(cells))
      else {
        lines.push(path(wrap(cells[0], width)))
        const parts = cells.slice(1).map((cell, j) => !j || !cell ? cell : headers[j + 1] + ' ' + cell).filter(Boolean)
        lines.push('  ' + wrap(parts.join(' · '), width - 2, 2))
      }
      if (links) routes[i].links?.filter(link => link.problem || link.kind === 'host').forEach(linkRow)
    })
    if (routes.some(r => r.mode === 'request' && !endpoint(r)) && (js || css || links || all))
      lines.push('', wrap('No request was made. Request pages show possible output only.', width))
    if (links && routes.some(r => r.links?.some(link => link.problem || link.kind === 'host')))
      lines.push('', wrap('Line numbers refer to generated HTML.', width))
    if (js || all)
      lines.push('', wrap('JS counts direct, uncompressed bytes. Imports and scripts added at runtime are excluded.', width))
    lines.push('')
    row('Trace', traceCommand(routes, options), true)
    return lines.join('\n')
  }

  const [r] = routes
  lines.push(path(wrap(clean(r.path) + '  ·  ' + mode(r), width)))
  if (endpoint(r)) {
    if (server || all) {
      row('Handler', r.file)
      row('Deploy', serverOutput(options.root))
    }
    if (js || css || links || all) lines.push(wrap('The endpoint controls the response. No page was rendered.', width))
    return lines.join('\n')
  }
  const request = r.mode === 'request'
  if (server || all) {
    row('Page', r.file)
    if (r.loader) row('Loader', r.loader)
    row('Render', request ? 'On each request · render = "request"' : r.loader ? 'At build time' : 'At build time without a loader')
    if (r.errorStatus) row('Fallback', 'HTTP ' + r.errorStatus + ' · ' + r.errorStatus + '.html')
    if (action(r)) row('Action', 'The loader handles POST on the server')
    if (request || action(r)) row('Deploy', serverOutput(options.root))
    if (r.generator) {
      const [source, purpose, settings] = describeGenerator(r.generator, '')
      row('Generator', source)
      row('Purpose', purpose)
      row('Config', settings)
    }
  }
  if (request && (js || css || links || all))
    lines.push('', wrap('Possible output only. No request was made.', width))

  function assets(label: string, amount: string, items: Resource[]) {
    row(label, amount, true)
    for (const item of items) {
      const single = items.length === 1 && amount === size(item.bytes)
      row(single ? 'Source' : size(item.bytes), source(item), false, item.bytes === null)
    }
  }
  if (js || css || links || all) lines.push('')
  if (js || all) {
    assets('Direct JavaScript', total(r.jsBytes, r.unmeasuredScripts), r.scripts)
    for (const data of r.dataBlocks ?? []) row('Data', data.type + ' · ' + size(data.bytes) + ' excluded from JS')
    row('Scope', 'Uncompressed bytes. Imports and scripts added at runtime are excluded.')
    if (r.clientFeatures?.length) row('Features', describeClient(r.clientFeatures))
    for (const files of r.clientPaths ?? []) {
      const chain = (server || all) && files.length > 1 && files[0] === r.file ? files.slice(1) : files
      row('Bindings', chain.join(' → '))
    }
    if (request) for (const file of r.clientSources) row('Bindings', file)
    if (r.unmeasuredScripts) row('Budget', 'Cannot verify JS size. Check external or dynamic scripts.', false, true)
  }
  if (css || all) {
    if ((js || all) && (r.stylesheets.length || r.scripts.length || r.unmeasuredScripts)) lines.push('')
    assets('CSS', cssSize(r), r.stylesheets)
    if (request) row('Styles', 'Authored styles depend on the response')
  }
  if (links) {
    if (js || css) lines.push('')
    const refs = r.links ?? []
    const problems = broken(r)
    const count = `${refs.length} local reference${refs.length === 1 ? '' : 's'} in generated HTML`
    row('Links', request ? 'Only available at request time' : count + (problems.length ? ' · ' + problems.length + ' broken' : ''), true)
    problems.forEach(linkRow)
    refs.filter(link => !link.problem).forEach(linkRow)
  }
  return lines.join('\n')
}
