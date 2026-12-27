import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { add, create, make, readConfig } from './scaffold.js'
import { match } from './route.js'
import type { Report } from './build.js'

const framework = fileURLToPath(new URL('../', import.meta.url))
const pkg = JSON.parse(readFileSync(join(framework, 'package.json'), 'utf8'))
const help = `Kiem ${pkg.version}   ·   Static HTML with opt-in interactivity

  kiem create <name>                 Scaffold a new site
  kiem add <feature> [...]           Enable node, cloudflare, tailwind or markdown
  kiem make page|component|loader <name>
                                     Create source files without overwriting existing ones

  kiem dev [--port 5173]             Start the development server
  kiem build                         Write dist/client and, if needed, dist/server
  kiem preview [--port 4173]         Serve the last production build

  kiem routes                        List routes and their rendering modes
  kiem inspect [route]               Show source files, components and browser JS
  kiem why [route] [--js|--server]   Explain client code and request rendering
  kiem check [route] [--static] [--max-js bytes]
                                     Validate the site and enforce route budgets
  kiem doctor                        Check the environment without executing loaders

  --root <dir>   Choose a project directory
  --dry-run      Preview create, make or add
  --json         Print structured output for non-server commands
  -h, --help     Show this help
  -v, --version  Print the installed version`

const commands: Record<string, { min?: number; max?: number; options?: string[] }> = {
  create: { min: 1, max: 1, options: ['dry-run'] },
  add: { min: 1, max: Infinity, options: ['dry-run'] },
  make: { min: 2, max: 2, options: ['dry-run'] },
  dev: { options: ['port'] },
  preview: { options: ['port'] },
  build: {},
  routes: {},
  doctor: {},
  inspect: { max: 1, options: ['js', 'server'] },
  why: { max: 1, options: ['js', 'server'] },
  check: { max: 1, options: ['static', 'max-js'] },
}

class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: object = {},
  ) {
    super(message)
  }
}

function parseBytes(input: string): number {
  const match = /^(\d+)(b|kb|kib|mb|mib)?$/i.exec(input)
  const units: Record<string, number> = { b: 1, kb: 1000, kib: 1024, mb: 1000000, mib: 1048576 }
  const bytes = match ? Number(match[1]) * units[match[2]?.toLowerCase() ?? 'b'] : NaN
  if (!Number.isSafeInteger(bytes))
    throw new CliError('USAGE', 'Use a nonnegative byte count for --max-js, e.g. 0 or 10kb')
  return bytes
}

function selectRoutes(routes: Report[], target?: string): Report[] {
  if (target === undefined) return routes
  const path = ('/' + target.replace(/^\//, '')).replace(/\/$/, '') || '/'
  const route =
    routes.find((r) => r.path === path) ?? routes.find((r) => r.mode === 'request' && match(r.path, path))
  if (!route) throw new CliError('ROUTE_NOT_FOUND', `No route matches ${path}. Try "kiem routes".`)
  return [route]
}

function explain(r: Report, js: boolean, server: boolean): string[] {
  const lines: string[] = []
  if (server)
    lines.push(
      r.mode === 'request'
        ? `The server renders each request because ${r.loader ?? r.file} exports render = "request".`
        : 'Static HTML generated at build time.',
    )
  if (js) {
    if (r.clientSources.length) lines.push('Client bindings in ' + r.clientSources.join(', '))
    else if (!r.jsBytes && !r.unmeasuredScripts) lines.push('No browser JavaScript required.')
    else lines.push('Check the page and its components for author-supplied scripts.')
    if (r.unmeasuredScripts) lines.push('Some script sizes are unknown. A JS budget cannot be verified.')
  }
  return lines
}

export async function main(args: string[]): Promise<void> {
  let command = ''
  let json = args.includes('--json')
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        root: { type: 'string' },
        port: { type: 'string', short: 'p' },
        json: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        static: { type: 'boolean' },
        'max-js': { type: 'string' },
        js: { type: 'boolean' },
        server: { type: 'boolean' },
      },
    })
    json = !!values.json
    command = positionals.shift() ?? 'help'
    function output(fields: object, text: string) {
      console.log(json ? JSON.stringify({ ok: true, command, ...fields }) : text)
    }
    if (values.version || command === 'version') return output({ version: pkg.version }, pkg.version)
    if (values.help || command === 'help') return output({ help, commands: Object.keys(commands) }, help)
    if (!Object.hasOwn(commands, command))
      throw new CliError('USAGE', `Unknown command "${command}". Try "kiem --help".`)
    const spec = commands[command]
    const serving = command === 'dev' || command === 'preview'
    for (const flag of Object.keys(values)) {
      if (flag === 'root' || (flag === 'json' && !serving) || spec.options?.includes(flag)) continue
      throw new CliError('USAGE', `--${flag} is not valid for kiem ${command}`)
    }
    if (positionals.length < (spec.min ?? 0) || positionals.length > (spec.max ?? 0)) {
      throw new CliError(
        'USAGE',
        'Usage: ' +
          help
            .split('\n')
            .find((line) => line.startsWith('  kiem ' + command))!
            .trim(),
      )
    }

    let root = resolve(values.root ?? '.')
    if (values.root === '' || !statSync(root, { throwIfNoEntry: false })?.isDirectory())
      throw new CliError('ROOT', `Expected a directory for --root: ${root}`)
    // Commands run from the framework checkout share a single demo project.
    // Explicit project directories and the parent of a new site stay untouched.
    if (
      command !== 'create' &&
      realpathSync(root) === realpathSync(framework) &&
      existsSync(join(root, 'src/cli.ts')) &&
      !existsSync(join(root, 'src/pages'))
    ) {
      root = join(root, 'starter')
    }
    const [first, second] = positionals
    if (command === 'create' || command === 'add' || command === 'make') {
      const dry = !!values['dry-run']
      const plan =
        command === 'create'
          ? create(root, first, dry)
          : command === 'add'
            ? add(root, positionals, dry)
            : make(root, first, second, dry)
      const lines = plan.files.map((file) => '  ' + file)
      const heading = !lines.length ? 'Already enabled.' : dry ? 'Planned changes' : 'Updated files'
      if (command === 'create' && !dry) lines.push('', `  cd ${first}`, '  npm install', '  npm run dev')
      return output({ root, ...plan }, [heading, ...lines].join('\n'))
    }

    if (command === 'doctor') {
      const config = readConfig(root)
      const { files } = await import('./project.js')
      const pages = Array.from(files(join(root, 'src/pages'))).filter((file) =>
        /\.(kiem|md|html)$/.test(file),
      )
      const { version: vite, rolldownVersion: rolldown } = await import('vite')
      const pipeline = {
        template: 'Kiem + parse5',
        typescript: 'Oxc via Vite',
        bundler: 'Rolldown',
        clientMinifier: 'Oxc',
        css: config.tailwind ? 'Tailwind CSS + Oxide' : 'public/ assets',
      }
      const info = {
        root,
        version: pkg.version,
        node: process.version,
        vite,
        rolldown,
        pipeline,
        pages,
        config,
      }
      const [major, minor] = process.versions.node.split('.').map(Number)
      if (major < 22 || (major === 22 && minor < 18))
        throw new CliError('NODE_VERSION', `Node ${pkg.engines.node} required`, info)
      if (!pages.length)
        throw new CliError('NO_PAGES', 'No pages in src/pages. Run "kiem make page index".', info)
      return output(
        info,
        [
          `Kiem ${pkg.version}  ·  Node ${process.version}  ·  Vite ${vite}  ·  Rolldown ${rolldown}`,
          root,
          `HTML  ${pipeline.template}  ·  TypeScript  ${pipeline.typescript}  ·  Client minifier  ${pipeline.clientMinifier}`,
          `${pages.length} page files  ·  Node adapter ${config.node ? 'on' : 'off'}  ·  Cloudflare ${config.cloudflare ? 'on' : 'off'}  ·  Tailwind ${config.tailwind ? 'on' : 'off'}  ·  Markdown ${config.markdown ? 'on' : 'off'}`,
        ].join('\n'),
      )
    }
    if (serving) {
      const input = values.port ?? (command === 'dev' ? '5173' : '4173')
      if (!/^\d+$/.test(input) || Number(input) > 65535)
        throw new CliError('USAGE', '--port must be an integer from 0 to 65535')
      const start = command === 'dev' ? (await import('./dev.js')).dev : (await import('./build.js')).preview
      await start(root, Number(input))
      return
    }

    const limit = values['max-js'] === undefined ? undefined : parseBytes(values['max-js'])
    const { analyze, buildSite } = await import('./build.js')
    const routes = selectRoutes(await (command === 'build' ? buildSite : analyze)(root), first)
    const violations: string[] = []
    const lines: string[] = []
    const reasons: Record<string, string[]> = {}
    for (const r of routes) {
      if (values.static && r.mode !== 'static') violations.push(`${r.path} requires request rendering`)
      if (limit !== undefined && (r.unmeasuredScripts || r.jsBytes > limit)) {
        const reason = r.unmeasuredScripts ? 'contains unmeasured scripts' : `ships ${r.jsBytes} B`
        violations.push(`${r.path} ${reason} (budget ${limit} B)`)
      }
      lines.push(`${r.path}  ·  ${r.mode}  ·  ${r.jsBytes} B${r.unmeasuredScripts ? ' + unknown' : ''} JS`)
      if (command === 'inspect') {
        lines.push('  Page: ' + r.file)
        if (r.loader) lines.push('  Loader: ' + r.loader)
        if (r.components.length) lines.push('  Components: ' + r.components.join(', '))
      }
      if (command === 'why' || values.js || values.server) {
        reasons[r.path] = explain(r, !!values.js || !values.server, !!values.server || !values.js)
        lines.push(...reasons[r.path].map((reason) => '  ' + reason))
      }
    }
    if (violations.length)
      throw new CliError('CONSTRAINT', violations.join('\n'), { root, routes, violations })
    const summary = routes.length === 1 ? '1 route' : `${routes.length} routes`
    if (command === 'check') lines.push(`Checked ${summary}.`)
    if (command === 'build') lines.push(`Built ${summary} in ${join(root, 'dist')}.`)
    output({ root, routes, ...(Object.keys(reasons).length ? { reasons } : {}) }, lines.join('\n'))
  } catch (error) {
    process.exitCode = 1
    const code =
      error instanceof CliError ? error.code : error instanceof TypeError && !command ? 'USAGE' : 'KIEM_ERROR'
    const message = error instanceof Error ? error.message : String(error)
    if (json)
      console.log(
        JSON.stringify({
          ok: false,
          command,
          error: { code, message },
          ...(error instanceof CliError ? error.details : {}),
        }),
      )
    else console.error(`Kiem · ${message}`)
  }
}
