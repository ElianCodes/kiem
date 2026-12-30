import { decodePathname } from './path-segments.js'
import { runCli, type Project } from './mcp-project.js'

const route = { type: 'string', maxLength: 2048, description: 'Site path beginning with /. No query, fragment or file path.' }
const flag = { type: 'boolean' }
const links = { ...flag, description: 'Include local links in generated static HTML. Host actions need a host test.' }
const denyWarnings = { ...flag, description: 'Deny lint warnings, or SEO warnings when checking with seo.' }
const maxJs = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER,
  description: 'Maximum direct uncompressed JavaScript bytes per page. Excludes imports and runtime additions.' }
const locale = { type: 'string', maxLength: 80, description: 'Select a published sibling by exact locale.' }
const docsVersion = { type: 'string', maxLength: 80, description: 'Require this exact documentation version.' }
const inputs: Record<string, typeof flag> = { route, locale, docsVersion, static: flag, links, seo: flag, denyWarnings, maxJs, server: flag }
const runLoaders = 'Requires trust. Runs site-wide static loaders. They can write files or contact services.'
const local = 'Requires trust. Runs the installed CLI without executing page loaders.'

function tool(name: string, description: string, keys: string[] = [], required: string[] = []) {
  return { name, description, inputSchema: { type: 'object', additionalProperties: false, required,
    properties: Object.fromEntries(keys.map(key => [key, inputs[key]])) } }
}

export const tools = [
  tool('project_info', 'Identify the installed package and workspace trust without executing the CLI.'),
  tool('diagnose_project', 'Read environment and configuration diagnostics. ' + local),
  tool('lint_project', 'Lint templates without applying edits. ' + local, ['denyWarnings']),
  tool('check_project', 'Validate rendered pages. An exit-1 report contains findings, not a tool failure. ' + runLoaders,
    ['route', 'static', 'links', 'seo', 'denyWarnings', 'maxJs']),
  tool('list_routes', 'List routes and rendering modes. ' + runLoaders),
  tool('inspect_route', 'Inspect sources, dependencies and optional link or server evidence. ' + runLoaders,
    ['route', 'server', 'links', 'locale', 'docsVersion'], ['route']),
  tool('explain_javascript', 'Explain direct JS. Request routes show possibilities, never a simulated response. ' + runLoaders,
    ['route'], ['route']),
]

type Args = Record<string, unknown>
export const record = (value: unknown): value is Args => !!value && typeof value === 'object' && !Array.isArray(value)

export function command(name: string, args: Args) {
  const schema = tools.find(t => t.name === name)?.inputSchema
  if (!schema || schema.required.some(key => !Object.hasOwn(args, key))) return
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, key)) return
    if (key === 'route') {
      if (typeof value !== 'string' || value.length > route.maxLength || /[?#]/.test(value) || !decodePathname(value)) return
    } else if (key === 'locale' || key === 'docsVersion') {
      if (typeof value !== 'string' || value.length > 80 ||
          !(key === 'locale' ? /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/ : /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/).test(value)) return
    } else if (key === 'maxJs') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return
    } else if (typeof value !== 'boolean') return
  }
  const path = typeof args.route === 'string' ? [args.route] : []
  const warnings = args.denyWarnings ? ['--deny-warnings'] : []
  const linkCheck = args.links ? ['--links'] : []
  switch (name) {
    case 'project_info': return []
    case 'diagnose_project': return ['doctor']
    case 'lint_project': return ['lint', ...warnings]
    case 'check_project':
      if (args.denyWarnings && !args.seo) return
      return ['check', ...path, ...(args.static ? ['--static'] : []), ...linkCheck,
        ...(args.seo ? ['--seo'] : []), ...warnings, ...(args.maxJs === undefined ? [] : ['--max-js', String(args.maxJs)])]
    case 'list_routes': return ['routes']
    case 'inspect_route': return ['inspect', ...path, ...(args.server ? ['--server'] : []), ...linkCheck,
      ...(args.locale ? ['--locale', String(args.locale)] : []),
      ...(args.docsVersion ? ['--docs-version', String(args.docsVersion)] : [])]
    case 'explain_javascript': return ['why', ...path, '--js']
  }
}

export async function execute(context: Project, trusted: boolean, args: string[], signal: AbortSignal) {
  if (!args.length) return { installation: context.identity, trusted }
  if (!trusted) throw Error('Workspace not trusted. Review the project before restarting with --trust-workspace.')
  return runCli(context, args, signal)
}
