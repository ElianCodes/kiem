import { Buffer } from 'node:buffer'
import { DiagnosticError, issue } from './diagnostic.js'

const maxFile = 2 * 1024 * 1024
const maxTotal = 10 * 1024 * 1024
const maxFiles = 200
const parallel = 6

export function parseGithubTemplate(spec: string): { repository: string; ref?: string } {
  const match = /^([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})(?:#([\w.+/-]{1,255}))?$/i.exec(spec)
  const [, owner, repo, ref] = match ?? []
  if (!match || owner.endsWith('-') || owner.includes('--') || /^\.{1,2}$|\.git$/i.test(repo) ||
      (ref && (ref.includes('..') || ref.startsWith('-') ||
        ref.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock')))))
    throw issue('UNKNOWN_TEMPLATE', 'scaffold', 'Use a public GitHub template like owner/repo or owner/repo#ref.')
  const repository = owner + '/' + repo
  return ref ? { repository, ref } : { repository }
}

function unsafe(message: string): never {
  throw issue('UNSAFE_TEMPLATE', 'scaffold', message)
}

function tooLarge(): never {
  throw issue('TEMPLATE_TOO_LARGE', 'scaffold', 'Choose a smaller GitHub template (200 files, 2 MiB each, 10 MiB total).')
}

function failed(message: string): never {
  throw issue('TEMPLATE_FETCH_FAILED', 'scaffold', message)
}

const excluded = new Set([
  'node_modules', 'dist', 'build', 'coverage', 'vendor', 'bower_components',
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'pnpmfile.cjs', 'bun.lock', 'bun.lockb', 'bunfig.toml', 'deno.lock', 'deno.json', 'deno.jsonc',
  'lefthook.yml', 'lefthook.yaml', 'binding.gyp', 'id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa',
  'credentials.json', 'secrets.json',
])
const generated = new Set(['package.json', 'kiem.config.json', '.gitignore'])

// Check each parent as well as each file. Git can store names that collide
// when written to a case-insensitive or Unicode-normalizing filesystem.
function include(path: string, directory: boolean, paths: Map<string, string>) {
  if (path.length > 512) unsafe('A GitHub template path is too long.')
  const parts = path.split('/')
  if (parts.length > 32) unsafe('A GitHub template path is too deep.')
  let prefix = ''
  let skip = false
  for (const [index, part] of parts.entries()) {
    const key = part.normalize('NFKC').toUpperCase().toLowerCase()
    const folder = directory || index !== parts.length - 1
    if (!key || key.trim() !== key || key.endsWith('.') || Buffer.byteLength(part) > 255 ||
        /[<>:"/\\|?*\p{Cc}\p{Cf}\p{Cs}]/u.test(key) || /%(?:00|25|2e|2f|5c)|~\d/.test(key) ||
        /^(?:con|prn|aux|nul|conin\$|conout\$|com\d|lpt\d) *(?:\.|$)/.test(key))
      unsafe('The GitHub template contains an unsafe or non-portable path.')
    if (!index && generated.has(key) && (folder || part !== key))
      unsafe('A GitHub template path conflicts with a project file.')
    if ((key.startsWith('.') && key !== '.well-known' && path !== '.gitignore') ||
        excluded.has(key) || (index && key === 'package.json') || /\.(?:pem|key|p8|p12|pfx|keystore)$/.test(key))
      skip = true
    prefix += '/' + key
    const spelling = part + (folder ? '/' : '')
    const prior = paths.get(prefix)
    if (prior !== undefined && (!folder || prior !== spelling))
      unsafe('The GitHub template contains conflicting file or directory names.')
    paths.set(prefix, spelling)
  }
  return !skip
}

type File = { path: string; size: number }
function planFiles(tree: unknown): File[] {
  if (!Array.isArray(tree)) failed('GitHub returned an invalid template tree.')
  const files: File[] = []
  const paths = new Map<string, string>()
  let total = 0
  for (const entry of tree) {
    if (typeof entry?.path !== 'string') failed('GitHub returned an invalid template path.')
    const directory = entry.type === 'tree' && entry.mode === '040000'
    if (!directory && !(entry.type === 'blob' && ['100644', '100755'].includes(entry.mode)))
      unsafe('GitHub templates cannot contain symbolic links, submodules or special files.')
    if (!include(entry.path, directory, paths) || directory) continue
    const { path, size } = entry
    if (!Number.isSafeInteger(size) || size < 0) failed('GitHub returned an invalid template file size.')
    total += size
    if (files.length >= maxFiles || size > maxFile || total > maxTotal) tooLarge()
    files.push({ path, size })
  }
  return files
}

// Bound the decoded body even if the server omits Content-Length or compresses it.
async function read(response: Response, limit: number) {
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > limit) {
      void reader.cancel().catch(() => {})
      tooLarge()
    }
    chunks.push(value)
  }
  return new Uint8Array(Buffer.concat(chunks, length))
}

export async function fetchGithubTemplate(spec: string, request = fetch): Promise<{
  repository: string; revision: string; files: Map<string, Uint8Array>
}> {
  const { repository, ref } = parseGithubTemplate(spec)
  const api = 'https://api.github.com/repos/' + repository
  const stop = new AbortController()
  const timeout = AbortSignal.timeout(30_000)
  const signal = AbortSignal.any([stop.signal, timeout])
  async function get(url: string, limit: number) {
    const response = await request(url, {
      signal, redirect: 'error', credentials: 'omit', headers: { 'User-Agent': 'kiem-create' },
    })
    if (response.status === 404) failed('GitHub template not found. Check the public repository and ref.')
    if (response.status === 403 || response.status === 429)
      failed('GitHub denied access or reached its anonymous request limit. Try again later.')
    if (response.status !== 200 || response.redirected) failed('GitHub could not serve the template.')
    return read(response, limit)
  }
  async function metadata(path: string) {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await get(api + path, maxFile)))
  }
  try {
    // Resolve the ref exactly once. Never follow URLs supplied by a repository.
    const commit = await metadata('/commits/' + encodeURIComponent(ref ?? 'HEAD'))
    const revision = commit?.sha
    const tree = commit?.commit?.tree?.sha
    const sha = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
    if (!sha(revision) || !sha(tree) || (ref && sha(ref.toLowerCase()) && revision !== ref.toLowerCase()))
      failed('GitHub returned an invalid template revision.')
    const listing = await metadata('/git/trees/' + tree + '?recursive=1')
    if (listing?.truncated === true) tooLarge()
    if (listing?.truncated !== false || (listing.sha !== undefined && listing.sha !== tree))
      failed('GitHub returned an incomplete template tree.')
    const plan = planFiles(listing.tree)
    const files = new Map<string, Uint8Array>()
    for (let i = 0; i < plan.length; i += parallel) {
      const batch = plan.slice(i, i + parallel)
      const bodies = await Promise.all(batch.map(async ({ path, size }) => {
        const name = path.split('/').map(encodeURIComponent).join('/')
        const bytes = await get('https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + name, size)
        if (bytes.length !== size) failed('GitHub returned an incomplete template file.')
        return bytes
      }))
      batch.forEach(({ path }, index) => files.set(path, bodies[index]))
    }
    return { repository, revision, files }
  } catch (error) {
    if (error instanceof DiagnosticError) throw error
    if (timeout.aborted) failed('The GitHub template download timed out. Try again later.')
    failed('Could not download the GitHub template. Check your connection and repository access.')
  } finally {
    stop.abort()
  }
}
