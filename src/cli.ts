import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { add, make, readConfig } from './scaffold.js'
import { issue, suggest, type Diagnostic } from './diagnostic.js'
import { diagnosticsFor, formatDiagnostics, report } from './reporter.js'
import { match } from './route.js'
import type { Report } from './build.js'
import type { CreateWizard } from './create-site.js'

const framework = fileURLToPath(new URL('../', import.meta.url))
const pkg = JSON.parse(readFileSync(join(framework, 'package.json'), 'utf8'))
// Both alternative runtimes expose process.version as a Node compatibility version.
const runtime = process.versions.deno
  ? { name: 'deno', version: process.versions.deno }
  : process.versions.bun
    ? { name: 'bun', version: process.versions.bun }
    : { name: 'node', version: process.versions.node }
const runtimeLabel = { deno: 'Deno', bun: 'Bun', node: 'Node' }[runtime.name]

const help = `Kiem ${pkg.version}   ·   Static HTML with opt-in interactivity

  kiem create [name]                 Start a new site. See kiem create --help for options
  kiem add <feature> [...]           Enable node, cloudflare, tailwind or markdown
  kiem make page|component|layout|loader|api|action <name>
                                     Create source files without overwriting existing ones

  kiem dev [--port 5173]             Start the development server
  kiem build                         Write dist/client and, if needed, dist/server
  kiem preview [--port 4173]         Serve the last production build

  kiem routes                        List routes and their rendering modes
  kiem inspect [route]               Show source files, components and browser JS
  kiem why [route]                   Explain rendering, scripts and stylesheets
                                     Try kiem why --help for filters and examples
  kiem check [route] [--static] [--links] [--max-js bytes]
                                     Validate the site and enforce route budgets
  kiem fmt [paths...] [--check]      Format .kiem files or check without writing
  kiem lint [paths...] [--fix]       Diagnose templates or apply safe fixes
  kiem doctor                        Check the environment without executing loaders
  kiem lsp [--stdio]                 Start the editor language server on standard input/output

  --root <dir>   Choose a project directory
  --dry-run      Preview create, make or add
  --json         Return one JSON document with diagnostics for non-server commands
  -h, --help     Show this help
  -v, --version  Print the installed version`

const whyHelp = `kiem why [route] [--js] [--css] [--server] [--links] [--root <dir>] [--json]

Explain what a route ships and when Kiem renders it. Omit the route to
see every page. Defaults to --js, --css and --server. Add --links for destinations.

  --js       Trace bindings, runtime features and authored scripts
  --css      Trace direct stylesheet links, inline <style> blocks and Tailwind
  --links    Trace local links, anchors and assets in generated HTML
  --server   Identify the page or loader that determines when HTML is generated
  --root     Choose a project directory
  --json     Return route reports and a "reasons" object keyed by route path

  kiem why                     What does each route ship?
  kiem why /                   How does the home page work?
  kiem why / --js --css        Which scripts and styles reach the browser?
  kiem why /guide --server     Does the guide need a server?
  kiem why /guide --links      Where do links and assets resolve?
  kiem why --css --json        Which stylesheets does each page reference?

Sizes are raw bytes before compression. Static loaders run during analysis.
Request pages report possible output without calling load().

Use kiem inspect to list source files and components. Use kiem check to
enforce a rule, e.g. kiem check /guide --static --max-js 0.`

const commands: Record<string, { min?: number; max?: number; options?: string[] }> = {
  create: { max: 1, options: ['dry-run', 'template', 'add', 'git', 'no-git', 'install', 'no-install', 'yes'] },
  add: { min: 1, max: Infinity, options: ['dry-run'] },
  make: { min: 2, max: 2, options: ['dry-run'] },
  fmt: { max: Infinity, options: ['check', 'scripts'] },
  lint: { max: Infinity, options: ['fix', 'scripts', 'deny-warnings'] },
  lsp: { options: ['stdio'] },
  dev: { options: ['port'] },
  preview: { options: ['port'] },
  build: {},
  routes: {},
  doctor: {},
  inspect: { max: 1, options: ['js', 'css', 'server', 'links'] },
  why: { max: 1, options: ['js', 'css', 'server', 'links'] },
  check: { max: 1, options: ['static', 'max-js', 'links'] },
}

class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: object = {},
    readonly diagnostics: Diagnostic[] = [],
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

type Filters = { js?: boolean; css?: boolean; server?: boolean; links?: boolean }

function describeClient(features: NonNullable<Report['clientFeatures']>) {
  const parts: string[] = []
  if (features.includes('value')) parts.push('data-value')
  if (features.includes('show')) parts.push(features.includes('compare') ? 'data-show (comparison)' : 'data-show')
  const actions = []
  if (features.includes('step')) actions.push('++/--')
  if (features.includes('assign')) actions.push('assign')
  if (features.includes('toggle')) actions.push('toggle')
  if (actions.length) parts.push(`data-on-click (${actions.join(', ')})`)
  const models = features.filter(f => f.startsWith('model')).map(f => f.slice(5).toLowerCase())
  if (models.length) parts.push(`data-model (${models.join(', ')})`)
  return parts.join(' · ')
}

function explain(r: Report, { js, css, server, links }: Filters): string[] {
  const lines: string[] = []
  const all = !js && !css && !server && !links
  const request = r.mode === 'request'
  if (server || all) {
    if (r.methods && r.file === r.loader) lines.push(`API endpoint · ${r.loader} handles ${r.methods.join(', ')}.`)
    else if (request) lines.push(`The server renders each request because ${r.loader} exports render = "request".`)
    else if (r.loader) lines.push(`Static HTML generated at build time with ${r.loader}.`)
    else lines.push(`Static HTML generated at build time from ${r.file}. No page loader.`)
    if (r.methods?.includes('POST') && r.file !== r.loader)
      lines.push(`Form action · POST handled on the server by ${r.loader}.`)
  }
  const size = (bytes: number | null) => (bytes === null ? 'unknown size' : `${bytes} B`)
  if (js || all) {
    if (request && r.clientSources.length) lines.push('Possible client bindings in ' + r.clientSources.join(', '))
    for (const path of r.clientPaths ?? []) lines.push('Client bindings · ' + path.join(' → '))
    if (r.clientFeatures) lines.push('Runtime features · ' + describeClient(r.clientFeatures))
    for (const { source, bytes } of r.scripts) {
      const label = source.startsWith('/_kiem/client-') && bytes !== null ? 'Kiem runtime' : 'Script'
      lines.push(`${label} · ${source} (${size(bytes)})`)
    }
    if (!r.scripts.length && !r.unmeasuredScripts) lines.push('No browser JavaScript required.')
    if (request && r.unmeasuredScripts) lines.push('The template may include author-supplied scripts.')
    if (r.unmeasuredScripts) lines.push('Some script sizes are unknown. A JS budget cannot be verified.')
  }
  if (css || all) {
    for (const { source, bytes } of r.stylesheets) {
      let label = source
      if (bytes !== null && source === '/_kiem/tailwind.css') label += ' generated by Tailwind'
      else if (bytes !== null && source.startsWith('/')) label += ' from public' + source
      lines.push(`CSS · ${label} (${size(bytes)})`)
    }
    if (request) lines.push('Authored styles depend on the response. No request was simulated.')
    else if (!r.stylesheets.length) lines.push('No stylesheet links or inline <style> blocks.')
  }
  if (links) {
    if (request) lines.push('Links depend on the response. No request was simulated.')
    else if (!r.links?.length) lines.push('No local links or assets.')
    for (const link of r.links ?? [])
      lines.push(`Link · ${link.target} · ${link.problem ?? link.kind} (HTML line ${link.line})`)
  }
  return lines
}

export async function main(args: string[], wizard?: CreateWizard): Promise<void> {
  let command = ''
  let root = process.cwd()
  let json = args.includes('--json')
  // Loader logging must not corrupt the machine-readable envelope.
  const { log, info, debug } = console
  const print = log.bind(console)
  try {
    if (json) console.log = console.info = console.debug = console.error.bind(console)
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        root: { type: 'string' },
        port: { type: 'string', short: 'p' },
        json: { type: 'boolean' },
        stdio: { type: 'boolean' },
        check: { type: 'boolean' },
        fix: { type: 'boolean' },
        scripts: { type: 'boolean' },
        'deny-warnings': { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        template: { type: 'string' },
        add: { type: 'string', multiple: true },
        git: { type: 'boolean' },
        'no-git': { type: 'boolean' },
        install: { type: 'boolean' },
        'no-install': { type: 'boolean' },
        yes: { type: 'boolean', short: 'y' },
        static: { type: 'boolean' },
        'max-js': { type: 'string' },
        js: { type: 'boolean' },
        css: { type: 'boolean' },
        server: { type: 'boolean' },
        links: { type: 'boolean' },
      },
    })
    json = !!values.json
    command = positionals.shift() ?? 'help'
    function output(fields: object, text: string) {
      print(json ? JSON.stringify({ ...report(command), ...fields }) : text)
    }
    if (values.version || command === 'version') return output({ version: pkg.version }, pkg.version)
    const topic = command === 'help' ? positionals[0] : values.help ? command : undefined
    if (topic === 'create') {
      const { createHelp } = await import('./create-site.js')
      return output({ help: createHelp }, createHelp)
    }
    if (topic === 'fmt' || topic === 'lint') {
      const flags = topic === 'fmt' ? '[--check]' : '[--fix] [--deny-warnings]'
      const text = [
        `kiem ${topic} [src/path ...] ${flags} [--scripts] [--root <dir>] [--json]`,
        'Defaults to all .kiem files in src/. No page loaders are executed.',
        topic === 'fmt' ? 'Writes formatted templates. --check reports differences without writing.' :
          'Use --fix for safe edits. --deny-warnings fails CI on warnings as well as errors.',
        'Include --scripts to run the project’s local ' + (topic === 'fmt' ? 'oxfmt' : 'oxlint') + ' on .ts, .js and .mjs files.',
      ].join('\n')
      return output({ help: text }, text)
    }
    if ((values.help && command === 'lsp') || (command === 'help' && positionals[0] === 'lsp')) {
      const text = 'kiem lsp [--stdio] [--root <dir>]\nStart the Kiem language server over stdio. Configure your editor to launch this command.\nUse kiem check --json for a single report.'
      return output({ help: text }, text)
    }
    if ((values.help && command === 'why') || (command === 'help' && positionals[0] === 'why'))
      return output({ help: whyHelp }, whyHelp)
    if (values.help || command === 'help') return output({ help, commands: Object.keys(commands) }, help)
    if (!Object.hasOwn(commands, command))
      throw new CliError('USAGE', `Unknown command "${command}". Try "kiem --help".`)
    const spec = commands[command]
    const serving = command === 'dev' || command === 'preview' || command === 'lsp'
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

    root = resolve(values.root ?? '.')
    if (values.root === '' || !statSync(root, { throwIfNoEntry: false })?.isDirectory())
      throw new CliError('ROOT', `Expected a directory for --root: ${root}`)
    if (command === 'lsp') {
      const { runLanguageServer } = await import('./lsp.js')
      runLanguageServer(root)
      return
    }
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
    if (command === 'create') {
      const { createSite } = await import('./create-site.js')
      const result = await createSite(root, first, values, wizard)
      if (!result) return
      return output(result.fields, result.text)
    }
    if (command === 'add' || command === 'make') {
      const dry = !!values['dry-run']
      const plan = command === 'add' ? add(root, positionals, dry) : make(root, first, second, dry)
      const lines = plan.files.map((file) => '  ' + file)
      const heading = !lines.length ? 'Already enabled.' : dry ? 'Planned changes' : 'Updated files'
      return output({ root, ...plan }, [heading, ...lines].join('\n'))
    }

    if (command === 'fmt' || command === 'lint') {
      const { runSourceTools } = await import('./source-tools.js')
      const { files, changed, diagnostics } = await runSourceTools(root, command, positionals, values)
      const error = diagnostics.find(d => d.severity === 'error')
      const summary = error ?? (values['deny-warnings'] && diagnostics.length
        ? { code: 'LINT_WARNINGS', message: 'Warnings are disallowed by --deny-warnings.' } : undefined)
      if (summary) process.exitCode = 1
      if (json) print(JSON.stringify({ ...report(command, diagnostics, summary), root, files, changed }))
      else {
        if (diagnostics.length) console.error(formatDiagnostics(diagnostics, root))
        if (summary && !error) console.error(summary.message)
        for (const file of changed) print('Updated ' + file)
        print(`Checked ${files.length} file${files.length === 1 ? '' : 's'}. Changed ${changed.length}.`)
      }
      return
    }

    if (command === 'doctor') {
      const config = readConfig(root)
      const { files } = await import('./project.js')
      const pages = Array.from(files(join(root, 'src/pages'))).filter((file) =>
        /\.(kiem|md|html)$/.test(file),
      )
      const { version: vite, rolldownVersion: rolldown } = await import('./vite.js')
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
        runtime,
        node: process.version,
        vite,
        rolldown,
        pipeline,
        pages,
        config,
      }
      const [major, minor] = process.versions.node.split('.').map(Number)
      if (runtime.name === 'node' && (major < 22 || (major === 22 && minor < 18)))
        throw new CliError('NODE_VERSION', `Node ${pkg.engines.node} required`, info)
      if (!pages.length)
        throw new CliError('NO_PAGES', 'No pages in src/pages. Run "kiem make page index".', info)
      return output(
        info,
        [
          `Kiem ${pkg.version}  ·  ${runtimeLabel} v${runtime.version}  ·  Vite ${vite}  ·  Rolldown ${rolldown}`,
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
    const reports = command === 'build' ? await buildSite(root) : await analyze(root, { links: values.links })
    const routes = selectRoutes(reports, first)
    const failures: Diagnostic[] = []
    const lines: string[] = []
    const reasons: Record<string, string[]> = {}
    for (const r of routes) {
      const location = { route: r.path, file: r.file }
      if (values.static && (r.mode !== 'static' || r.methods?.includes('POST')))
        failures.push(issue('REQUEST_ROUTE', 'check', r.methods ? `${r.path} requires a server for ${r.methods.includes('POST') ? 'POST' : 'its API'}` : `${r.path} requires request rendering`, {
          ...location, file: r.loader ?? r.file,
          hint: r.methods ? 'Move the handler to a server deployment or narrow the static check to another route.' : 'Remove the request render setting for static data, or narrow the static check to another route.',
        }).diagnostic)
      if (limit !== undefined && (r.unmeasuredScripts || r.jsBytes > limit)) {
        const reason = r.unmeasuredScripts ? 'contains unmeasured scripts' : `ships ${r.jsBytes} B`
        failures.push(issue(r.unmeasuredScripts ? 'UNMEASURED_JS' : 'JS_BUDGET', 'check',
          `${r.path} ${reason} (budget ${limit} B)`, {
            ...location,
            related: r.clientSources.filter(file => file !== r.file).map(file => ({ file, message: 'Client bindings' })),
            hint: r.unmeasuredScripts ? 'Check for external scripts or dynamically generated script URLs.'
              : 'Remove unnecessary scripts or move interactive components off this route.',
          }).diagnostic)
      }
      if (command === 'check' && values.links) {
        for (const link of r.links ?? []) {
          if (!link.problem) continue
          failures.push(issue('BROKEN_LINK', 'check', `${link.problem}: ${link.target}`, {
            ...location, line: link.line, origin: 'generated',
            hint: link.problem === 'missing anchor'
              ? 'Check the fragment against the id in the destination page.'
              : 'Check the URL, the route name and the files in public/.',
          }).diagnostic)
        }
        if (first && r.mode === 'request')
          failures.push(issue('NO_STATIC_HTML', 'check', `${r.path} has no static HTML to check for links`, {
            ...location, hint: 'Test this response at request time, or check a static route.',
          }).diagnostic)
      }
      const showJS = command !== 'why' || values.js || (!values.css && !values.server && !values.links)
      const jsSize = `${r.jsBytes} B${r.unmeasuredScripts ? ' + unknown' : ''} JS`
      lines.push(`${r.path}  ·  ${r.mode}` + (r.methods ? '  ·  ' + r.methods.join(', ') : '') + (showJS ? '  ·  ' + jsSize : ''))
      if (command === 'inspect') {
        lines.push((r.file === r.loader ? '  Endpoint: ' : '  Page: ') + r.file)
        if (r.loader && r.loader !== r.file) lines.push('  Loader: ' + r.loader)
        if (r.components.length) lines.push('  Components: ' + r.components.join(', '))
      }
      if (command === 'why' || values.js || values.css || values.server || (command === 'inspect' && values.links)) {
        reasons[r.path] = explain(r, values)
        lines.push(...reasons[r.path].map((reason) => '  ' + reason))
      }
    }
    if (failures.length) {
      const violations = failures.map(d => d.origin === 'generated'
        ? `${d.route} · HTML line ${d.line} · ${d.message}`
        : d.message)
      const filters = [values.static && '--server', limit !== undefined && '--js', values.links && '--links'].filter(Boolean).join(' ')
      const target = first ? ' ' + first : ''
      const project = values.root ? ' --root ' + JSON.stringify(values.root) : ''
      const hint = `kiem why${target} ${filters}${project}`
      throw new CliError('CONSTRAINT', [...violations, 'Trace with ' + hint].join('\n'), {
        root, routes, violations, hint,
      }, failures)
    }
    const summary = routes.length === 1 ? '1 route' : `${routes.length} routes`
    if (command === 'check' && values.links) {
      const total = routes.reduce((n, r) => n + (r.links?.length ?? 0), 0)
      lines.push(`Checked ${total} local references in static HTML. Request bodies skipped.`)
    }
    if (command === 'check') lines.push(`Checked ${summary}.`)
    if (command === 'build') lines.push(`Built ${summary} in ${join(root, 'dist')}.`)
    output({ root, routes, ...(Object.keys(reasons).length ? { reasons } : {}) }, lines.join('\n'))
  } catch (error) {
    process.exitCode = 1
    if (!command && args[0] && Object.hasOwn(commands, args[0])) command = args[0]
    const cli = error instanceof CliError ? error :
      error instanceof TypeError && (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
        ? new CliError('USAGE', error.message) : undefined
    let diagnostics: Diagnostic[]
    if (cli) {
      const { code } = cli
      let message = cli.message
      const choice = code === 'USAGE' && command && !Object.hasOwn(commands, command)
        ? suggest(command, Object.keys(commands)) : undefined
      let hint = choice ? `Did you mean "kiem ${choice}"?` : undefined
      if (code === 'USAGE') {
        message = message.split('. To specify a positional argument')[0]
        if (command === 'create') {
          hint = 'Try "kiem create --help" for templates, integrations and installation options.'
        } else if (command === 'why') {
          hint = 'Try "kiem why --help" for examples with --js, --css and --server.'
        } else if (!hint && !message.includes('--help')) hint = 'Run kiem --help to see commands and flags.'
      }
      diagnostics = cli.diagnostics.length ? cli.diagnostics :
        [issue(code, 'cli', message, { suggestion: choice, hint }).diagnostic]
    } else diagnostics = diagnosticsFor(error, root)
    const first = diagnostics[0]!
    if (json) {
      const code = cli?.code ?? first.code
      const message = cli?.diagnostics.length ? cli.message :
        command === 'why' && code === 'USAGE' ? first.message + '\n' + first.hint : first.message
      print(JSON.stringify({ ...report(command, diagnostics, { code, message }), root, ...cli?.details }))
    } else {
      console.error(formatDiagnostics(diagnostics, root))
      if (cli?.code === 'CONSTRAINT') console.error('  Trace with ' + (cli.details as { hint: string }).hint)
    }
  } finally {
    if (args.includes('--json')) Object.assign(console, { log, info, debug })
  }
}
