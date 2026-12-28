import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { issue } from './diagnostic.js'

// Discovery and the CLI must agree on which paths claim a URL, even before
// a project can be compiled or any user modules can be loaded.
export function* files(dir: string, prefix = '', publicRoot = false): Generator<string> {
  if (!existsSync(dir)) return
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const discovery = publicRoot && !prefix && entry.name === '.well-known' && entry.isDirectory()
    if (entry.name.startsWith('.') && !discovery) continue
    const name = prefix + entry.name
    if (entry.isDirectory()) yield* files(join(dir, entry.name), name + '/')
    else if (entry.isFile()) yield name
    else throw issue('UNSUPPORTED_FILE', 'project', `${name}: expected a regular file or directory`, {
      hint: 'Use a regular file inside the project. Kiem skips hidden entries and rejects symlinks.',
    })
  }
}

export function isEndpointFile(file: string) {
  return file.startsWith('api/') && /\.(ts|js|mjs)$/.test(file) && !/\.(page|d)\.[^.]+$/.test(file)
}

export function isPageFile(file: string) {
  return /\.(kiem|html|md)$/.test(file)
}

export function requireMarkdown(config: { markdown: boolean }, file: string) {
  if (!config.markdown) throw issue('MARKDOWN_DISABLED', 'config', 'Markdown is disabled. Run "kiem add markdown" first.', {
    file, hint: 'Enable Markdown for this project or convert the page to .kiem.',
  })
}

export function requireEndpointAdapter(config: { node: boolean; cloudflare: boolean }, file: string, route?: string) {
  if (!config.node && !config.cloudflare)
    throw issue('MISSING_ADAPTER', 'config', 'API endpoints require "kiem add node" or "kiem add cloudflare".', {
      file, route, hint: 'Enable a server adapter to handle incoming requests.',
    })
}

export function routePattern(stem: string) {
  return '/' + stem.replace(/(?:^|\/)index$/, '')
}

export function routeIdentity(pattern: string) {
  return pattern.replace(/\[\w+\]/g, '[]').toLowerCase()
}
