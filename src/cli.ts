import { contentBindings } from './content-bindings.js'
import { affectedOutputs, describeBindings, describePublication, translatedRoute } from './content-inspection.js'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { resolveFeature, inspectFeatures } from './feature-packages.js'
import { add, manageFeatures, make, readCloudflareBindings, readCloudflareDomain, readConfig, readSite } from './scaffold.js'
import { requireMarkdown } from './route-files.js'
import { issue, suggest, type Diagnostic } from './diagnostic.js'
import { diagnosticsFor, formatDiagnostics, report } from './reporter.js'
import { quote, rootFlag, serverOutput, traceServer } from './server-requirements.js'
import { match } from './route.js'
import { listenHost } from './local-host.js'
import { decodePathname } from './path-segments.js'
import { describeMotion, motionCSS } from './motion.js'
import { describeClient } from './describe-client.js'
import { describeGenerator } from './generator.js'
import { describeLink } from './links.js'
import type { Report } from './build.js'
import type { CreateWizard } from './create-site.js'
import { isTailwindPath } from './tailwind.js'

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
  kiem add <feature> [...]           Enable node, cloudflare, netlify, vercel, tailwind, markdown, blog, docs or experimental motion
  kiem list                          Show package versions, enabled features and adapters
  kiem update <feature> [...]        Align packages with this version of Kiem
  kiem remove <feature> [...]        Disable unused features and remove their pins
  kiem make page|component|layout|loader|api|action <name>
                                     Create source files without overwriting existing ones

  kiem dev [--port 5173] [--host]    Start the development server
  kiem build                         Write dist/client and, if needed, dist/server
  kiem preview [--port 4173] [--host]  Serve the last production build

  kiem routes                        List routes and their rendering modes
  kiem inspect [route]               Show sources, generator metadata and browser JS
  kiem why [route]                   Explain rendering, scripts and stylesheets
                                     Try kiem why --help for filters and examples
  kiem i18n <command>                Preview locale assignments and manage translation catalogs
  kiem check [route] [--i18n] [--static] [--links] [--seo] [--deny-warnings] [--max-js bytes]
                                     Validate the site and enforce route budgets
  kiem fmt [paths...] [--check]      Format .kiem files or check without writing
  kiem lint [paths...] [--fix]       Diagnose templates or apply safe fixes
  kiem doctor                        Check the environment without executing loaders
  kiem mcp [--trust-workspace]       Serve local project tools over stdio. Discovery only until trusted
  kiem lsp [--stdio]                 Start the editor language server on standard input/output

  --root <dir>   Choose a project directory
  --dry-run      Preview create, make, add, update or remove
  --json         Return one JSON document with diagnostics for non-server commands
  -h, --help     Show help. Try kiem help make or kiem check --help
  -v, --version  Print the installed version`

const commands: Record<string, { min?: number; max?: number; options?: string[] }> = {
  create: { max: 1, options: ['dry-run', 'template', 'add', 'agents', 'git', 'no-git', 'install', 'no-install', 'yes'] },
  add: { min: 1, max: Infinity, options: ['dry-run'] },
  list: {},
  update: { min: 1, max: Infinity, options: ['dry-run'] },
  remove: { min: 1, max: Infinity, options: ['dry-run'] },
  make: { min: 2, max: 2, options: ['dry-run'] },
  fmt: { max: Infinity, options: ['check', 'scripts'] },
  lint: { max: Infinity, options: ['fix', 'scripts', 'deny-warnings'] },
  mcp: { options: ['trust-workspace'] },
  lsp: { options: ['stdio'] },
  dev: { options: ['port', 'host'] },
  preview: { options: ['port', 'host'] },
  build: {},
  routes: {},
  doctor: {},
  inspect: { max: 1, options: ['bindings', 'locale', 'docs-version', 'js', 'css', 'server', 'links'] },
  why: { max: 1, options: ['js', 'css', 'server', 'links', 'motion', 'source'] },
  i18n: { min: 1, max: 1, options: ['locale', 'locales', 'key', 'write'] },
  check: { max: 1, options: ['i18n', 'static', 'max-js', 'links', 'seo', 'deny-warnings'] },
}

const options = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  root: { type: 'string' },
  port: { type: 'string', short: 'p' },
  host: { type: 'string', multiple: true },
  json: { type: 'boolean' },
  'trust-workspace': { type: 'boolean' },
  stdio: { type: 'boolean' },
  check: { type: 'boolean' },
  fix: { type: 'boolean' },
  scripts: { type: 'boolean' },
  'deny-warnings': { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  template: { type: 'string' },
  add: { type: 'string', multiple: true },
  agents: { type: 'string', multiple: true },
  git: { type: 'boolean' },
  'no-git': { type: 'boolean' },
  install: { type: 'boolean' },
  'no-install': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  static: { type: 'boolean' },
  'max-js': { type: 'string' },
  js: { type: 'boolean' },
  css: { type: 'boolean' },
  motion: { type: 'boolean' },
  source: { type: 'boolean' },
  bindings: { type: 'boolean' },
  locale: { type: 'string' },
  'docs-version': { type: 'string' },
  locales: { type: 'string' },
  key: { type: 'string' },
  write: { type: 'boolean' },
  i18n: { type: 'boolean' },
  server: { type: 'boolean' },
  links: { type: 'boolean' },
  seo: { type: 'boolean' },
} as const

function isServer(command: string) {
  return command === 'dev' || command === 'preview' || command === 'lsp' || command === 'mcp'
}

function commandFlags(command: string) {
  const flags = [...(commands[command].options ?? []), 'help', 'root', 'version']
  if (!isServer(command)) flags.push('json')
  return flags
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

function routePath(target: string) {
  const path = target.split(/[?#]/, 1)[0]
  return ('/' + path.replace(/^\//, '')).replace(/\/$/, '') || '/'
}

function selectRoutes(routes: Report[], path?: string): Report[] {
  if (path === undefined) return routes
  // Match copied URLs as the server does. Keep the original escaped path
  // for diagnostics and let malformed escapes fall through to ROUTE_NOT_FOUND.
  const name = decodePathname(path) ?? path
  const route =
    routes.find((r) => r.path === name) ?? routes.find((r) => r.mode === 'request' && match(r.path, name))
  if (!route) {
    const suggestion = suggest(path, routes.map(r => r.path))
    throw issue('ROUTE_NOT_FOUND', 'cli', `No route matches ${path}.`, {
      suggestion, hint: suggestion ? `Did you mean "${suggestion}"?` : 'Run "kiem routes" to list available paths.',
    })
  }
  return [route]
}

type Filters = { root?: string; motion?: boolean; js?: boolean; css?: boolean; server?: boolean; links?: boolean }

function explain(r: Report, { js, css, server, links, motion, root }: Filters): string[] {
  const lines: string[] = []
  const all = !js && !css && !server && !links && !motion
  const request = r.mode === 'request'
  if (server || all) {
    if (r.methods && r.file === r.loader) lines.push(`API endpoint · ${r.loader} handles ${r.methods.join(', ')}.`)
    else if (request) lines.push(`The server renders each request because ${r.loader} exports render = "request".`)
    else if (r.loader) lines.push(`Static HTML generated at build time with ${r.loader}.`)
    else lines.push(`Static HTML generated at build time from ${r.file}. No page loader.`)
    if (r.errorStatus) lines.push('HTTP ' + r.errorStatus + ' error document · ' + r.errorStatus + '.html')
    if (r.methods?.includes('POST') && r.file !== r.loader)
      lines.push(`Form action · POST handled on the server by ${r.loader}.`)
    if (request || r.methods?.includes('POST')) lines.push(serverOutput(root))
    if (r.generator) lines.push(...describeGenerator(r.generator))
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
    for (const { type, bytes } of r.dataBlocks ?? [])
      lines.push(`Data · ${type} (${size(bytes)} excluded from JS)`)
    if (!r.scripts.length && !r.unmeasuredScripts) lines.push('No browser JavaScript directly referenced.')
    if (request && r.unmeasuredScripts) lines.push('The template may include author-supplied scripts.')
    if (r.unmeasuredScripts) lines.push('Some script sizes are unknown. A JS budget cannot be verified.')
  }
  if (css || all) {
    for (const { source, bytes } of r.stylesheets) {
      let label = source
      if (bytes !== null && isTailwindPath(source)) label += ' generated by Tailwind'
      else if (source === r.motion?.source) label += ' generated by Kiem Motion'
      else if (bytes !== null && source.startsWith('/')) label += ' from public' + source
      lines.push(`CSS · ${label} (${size(bytes)})`)
    }
    if (request) lines.push('Authored styles depend on the response. No request was simulated.')
    else if (!r.stylesheets.length) lines.push('No stylesheet links or inline <style> blocks.')
  }
  if (motion) lines.push(...describeMotion(r))
  if (links) {
    if (request) lines.push('Links depend on the response. No request was simulated.')
    else if (!r.links?.length) lines.push('No local links or assets.')
    for (const link of r.links ?? [])
      lines.push(`Link · ${describeLink(link)} (HTML line ${link.line})`)
  }
  return lines
}

export async function main(args: string[], wizard?: CreateWizard): Promise<void> {
  let inventory: ReturnType<typeof inspectFeatures> | undefined
  let command = ''
  let root = process.cwd()
  let json = args.includes('--json')
  // Loader logging must not corrupt the machine-readable envelope.
  const { log, info, debug } = console
  const print = log.bind(console)
  try {
    if (json) console.log = console.info = console.debug = console.error.bind(console)
    // parseArgs has no optional string values. A bare --host opens all IPv4 interfaces.
    const { values, positionals } = parseArgs({
      args: args.map((arg, i) => arg === '--host' && (args[i + 1] === undefined || args[i + 1].startsWith('-'))
        ? '--host=0.0.0.0' : arg),
      allowPositionals: true,
      options,
    })
    json = !!values.json
    command = values.version ? 'version' : positionals.shift() ?? 'help'
    function output(fields: object, text: string, diagnostics: Diagnostic[] = []) {
      print(json ? JSON.stringify({ ...report(command, diagnostics), ...fields }) : text)
    }
    if (values.version || (command === 'version' && !values.help)) return output({ version: pkg.version }, pkg.version)
    const topic = command === 'help' ? positionals[0] : values.help ? command : undefined
    if (topic !== undefined) {
      const { commandHelp } = await import('./cli-help.js')
      const text = await commandHelp(topic)
      if (!text) {
        const suggestion = suggest(topic, Object.keys(commands))
        throw issue('USAGE', 'cli', `Unknown help topic "${topic}".`, {
          suggestion, hint: suggestion ? `Did you mean "kiem help ${suggestion}"?` : 'Run kiem --help to see commands.',
        })
      }
      return output({ help: text }, text)
    }
    if (values.help || command === 'help') return output({ help, commands: Object.keys(commands) }, help)
    if (!Object.hasOwn(commands, command))
      throw new CliError('USAGE', `Unknown command "${command}". Try "kiem --help".`)
    const spec = commands[command]
    const flags = commandFlags(command)
    for (const flag of Object.keys(values)) {
      if (flags.includes(flag)) continue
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
    if (command === 'mcp') {
      const { serveProject } = await import('./mcp-stdio.js')
      await serveProject(root, pkg.version, !!values['trust-workspace'])
      return
    }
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
    if (command === 'i18n') {
      const { i18nCommand } = await import('./i18n-cli.js')
      const result = await i18nCommand(root, first, values)
      return output(result.fields, result.text)
    }
    if (command === 'create') {
      const { createSite } = await import('./create-site.js')
      const result = await createSite(root, first, values, wizard)
      if (!result) return
      return output(result.fields, result.text)
    }
    if (command === 'add' || command === 'make') {
      const dry = !!values['dry-run']
      const addition = command === 'add' ? add(root, positionals, dry) : undefined
      const plan = addition ?? make(root, first, second, dry)
      const lines = plan.files.map((file) => '  ' + file)
      const heading = !lines.length ? 'Already enabled.' : dry ? 'Planned changes' : 'Updated files'
      if (addition?.installPackages) {
        lines.push(`  ${dry ? 'Would install' : 'Installed'} with ${addition.packageManager}: ${addition.installPackages.join(', ')}`)
      }
      if (dry && addition) {
        for (const provider of addition.providers) {
          const source = provider.source === 'package' ? provider.name + '@' + provider.version
            : provider.source === 'workspace' ? provider.name + ' (workspace)' : 'bundled with Kiem'
          lines.push(`  ${provider.feature} · ${provider.kind} · ${source}`)
        }
        if (addition.packageManager && !addition.installPackages) lines.push('  Package manager: ' + addition.packageManager)
      }
      if (command === 'add' && positionals.includes('motion')) {
        const { motionIntro } = await import('./create-site.js')
        lines.push('', ...(dry ? motionIntro.slice(0, 1) : motionIntro))
      }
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

    if (command === 'update' || command === 'remove') {
      const { describePlan } = await import('./package-preview.js')
      const plan = await manageFeatures(root, command, positionals, !!values['dry-run'])
      return output(plan, describePlan(plan))
    }
    if (command === 'list' || command === 'doctor') {
      const config = readConfig(root, { inspectOnly: true })
      const { inspectUses } = await import('./feature-use.js')
      const usage = await inspectUses(root, values.root)
      const { pages, endpoints, serverRequirements } = usage
      inventory = inspectFeatures(root, config, undefined, usage)
      if (command === 'list') {
        const { describePackages } = await import('./package-preview.js')
        return output(inventory, describePackages(inventory))
      }
      for (const name of inventory.activeAdapters) resolveFeature(root, name)
      readSite(root)
      if (config.cloudflare) readCloudflareDomain(root)
      if (config.markdown) resolveFeature(root, 'markdown')
      if (config.tailwind) resolveFeature(root, 'tailwind')
      const markdown = pages.find(file => file.endsWith('.md'))
      if (markdown) requireMarkdown(config, 'src/pages/' + markdown)
      // An unknown export might provide a Worker. Leave that decision to check.
      if (config.cloudflare && pages.length && !serverRequirements.length) readCloudflareBindings(root, false)
      const required = serverRequirements.find(item => item.reason !== 'unknown')
      if (required && !config.node && !config.cloudflare) {
        const { route, file, reason } = required
        const flag = rootFlag(values.root)
        throw issue('MISSING_ADAPTER', 'config', `${route} requires a server (${reason}).`, {
          route, file, hint: `Run "kiem add node${flag}" or "kiem add cloudflare${flag}", then ${required.command}.`,
        })
      }
      const { version: vite, rolldownVersion: rolldown } = await import('./vite.js')
      const pipeline = {
        template: 'Kiem + parse5',
        typescript: 'Oxc via Vite',
        bundler: 'Rolldown',
        clientMinifier: 'Oxc',
        css: (config.tailwind ? 'Tailwind CSS + Oxide' : 'public/ assets') + (config.experimental?.motion ? ' + Kiem Motion (experimental)' : ''),
      }
      const info = {
        root,
        version: pkg.version,
        runtime,
        node: process.version,
        vite,
        rolldown,
        pipeline,
        ...inventory,
        pages,
        endpoints,
        serverRequirements,
        config,
      }
      const [major, minor] = process.versions.node.split('.').map(Number)
      if (runtime.name === 'node' && (major < 22 || (major === 22 && minor < 18)))
        throw new CliError('NODE_VERSION', `Node ${pkg.engines.node} required`, info)
      if (!pages.length && !endpoints.length)
        throw new CliError('NO_PAGES', 'No pages in src/pages. Run "kiem make page index".', info)
      return output(
        info,
        [
          `Kiem ${pkg.version}  ·  ${runtimeLabel} v${runtime.version}  ·  Vite ${vite}  ·  Rolldown ${rolldown}`,
          root,
          `HTML  ${pipeline.template}  ·  TypeScript  ${pipeline.typescript}  ·  Client minifier  ${pipeline.clientMinifier}`,
          `${pages.length} page file${pages.length === 1 ? '' : 's'}  ·  ${endpoints.length} API endpoint${endpoints.length === 1 ? '' : 's'}`,
          `Node adapter ${config.node ? 'on' : 'off'}  ·  Cloudflare ${config.cloudflare ? 'on' : 'off'}  ·  Netlify ${config.netlify ? 'on' : 'off'}  ·  Vercel ${config.vercel ? 'on' : 'off'}  ·  Tailwind ${config.tailwind ? 'on' : 'off'}  ·  Markdown ${config.markdown ? 'on' : 'off'}${config.experimental?.motion ? '  ·  experimental.motion on' : ''}`,
          ...serverRequirements.map(({ route, file, reason, command }) =>
            `${route}  ·  ${reason === 'unknown' ? 'Check exports' : 'Server for ' + reason}  ·  ${file}  ·  ${command}`),
        ].join('\n'),
      )
    }
    if (isServer(command)) {
      const input = values.port ?? (command === 'dev' ? '5173' : '4173')
      if (!/^\d+$/.test(input) || Number(input) > 65535)
        throw new CliError('USAGE', '--port must be an integer from 0 to 65535')
      const host = values.host && listenHost(values.host[0])
      if (values.host && (values.host.length !== 1 || !host))
        throw new CliError('USAGE', 'Use --host once, alone or with a local IP address such as 192.168.1.20.')
      const start = command === 'dev' ? (await import('./dev.js')).dev : (await import('./build.js')).preview
      await start(root, Number(input), host)
      return
    }

    const docsVersion = values['docs-version']
    if (docsVersion !== undefined && (values.bindings || !first?.startsWith('/') || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(docsVersion)))
      throw new CliError('USAGE', 'Choose a published route and an exact documentation version.')
    if (values.locale !== undefined && (values.bindings || !first?.startsWith('/') || !/^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(values.locale)))
      throw new CliError('USAGE', 'Choose an exact locale and a published route, for example kiem inspect /blog/first --locale nl.')
    if (command === 'inspect' && values.bindings) {
      if (values.js || values.css || values.server || values.links)
        throw new CliError('USAGE', 'Use --bindings alone to inspect declarations without executing project code.')
      const inspection = contentBindings(readConfig(root, { inspectOnly: true }))
      if (first) {
        inspection.templates = inspection.templates.filter(t => t.template === first || t.route === routePath(first))
        if (!inspection.templates.length) throw new CliError('USAGE', 'Choose a declared template or omit the path to list all bindings.')
      }
      const lines = inspection.templates.flatMap(model => describeBindings(model))
      for (const d of inspection.data) lines.push(d.name + ' · ' + d.type + ' · static · ' + d.source)
      return output({ root, inspection: { ...inspection, execution: 'structural' } },
        ['Declared bindings · no project code executed.', ...lines].join('\n'))
    }
    if (values.source && !values.motion) throw new CliError('USAGE', 'Use kiem why --motion --source to print generated CSS.')
    if (command === 'check' && values['deny-warnings'] && !values.seo)
      throw new CliError('USAGE', 'Use kiem check --seo --deny-warnings to fail on SEO warnings.')
    const limit = values['max-js'] === undefined ? undefined : parseBytes(values['max-js'])
    const { analyzeProject, buildSite, jsMeasurement } = await import('./build.js')
    const audit = values.seo ? new (await import('./seo.js')).SeoAudit() : undefined
    const checks = command === 'check' ? new Map<string, Diagnostic[]>() : undefined
    const { reports, redirectExecutor, inspection } = command === 'build'
      ? { reports: await buildSite(root), redirectExecutor: undefined, inspection: undefined }
      : await analyzeProject(root, { links: values.links, seo: audit, warnings: checks,
        // The route overview must match the public build manifest. Add dependency details only for a targeted query.
        inspect: !!first && (command === 'inspect' || command === 'why') })
    const routing = redirectExecutor === 'node'
      ? 'Node serves the redirect policy. Run kiem build' + rootFlag(values.root) + ' and deploy dist/ with its server.'
      : 'Redirect policy handled by ' + redirectExecutor + '.'
    const path = first === undefined ? undefined : routePath(first)
    const affected = inspection && first && !first.startsWith('/')
      ? affectedOutputs(first.replace(/^\.\//, ''), inspection, reports) : undefined
    const selected = affected?.pages ?? selectRoutes(reports, path)
    const routes = values.locale ? [translatedRoute(selected[0], reports, values.locale)] : selected
    if (docsVersion !== undefined) {
      const edition = routes[0].publication?.edition
      if (!edition || !['docs', 'docs-index'].includes(edition.sourceSet) || edition.version !== docsVersion)
        throw issue('CONTENT_VERSION_UNAVAILABLE', 'project', 'No published documentation edition for version ' + docsVersion + '.', {
          file: routes[0].file, route: routes[0].path,
          hint: edition?.version ? 'This route provides ' + edition.version + '.' : 'Use a route from a versioned docs project.',
        })
    }
    if (inspection && first) {
      const templates = new Set(routes.map(r => r.file))
      inspection.templates = inspection.templates.filter(t => templates.has(t.template))
      inspection.artifacts = affected?.artifacts ?? []
    }
    const impacts = affected?.outputs.map(o => '  ' + o.output + (o.conservative ? ' · conservative rebuild' : '')) ?? []
    if (values.source) {
      for (const route of routes) if (route.motion) route.motion.css = motionCSS(route.motion.uses)
    }
    if (command === 'why' && !json) {
      const { formatWhy } = await import('./why.js')
      const note = redirectExecutor && values.server ? '\n' + routing : ''
      const details = inspection && first && !affected && !values.js && !values.css && !values.server && !values.motion && !values.links
        ? routes.flatMap(r => describePublication(r, inspection)) : []
      return print([formatWhy(routes, values) + note, ...details, ...impacts].join('\n'))
    }
    const failures: Diagnostic[] = []
    // A site-wide check must account for redirects with no request page.
    if (!path && values.static && redirectExecutor === 'node')
      failures.push(issue('REDIRECT_SERVER', 'check', 'The Node redirect policy needs dist/server.mjs.', {
        file: 'kiem.config.json', hint: routing,
      }).diagnostic)
    let delegated = 0
    const lines: string[] = [...impacts]
    const reasons: Record<string, string[]> = {}
    for (const r of routes) {
      const location = { route: r.path, file: r.file }
      if (values.static && (r.mode !== 'static' || r.methods?.includes('POST')))
        failures.push(issue('REQUEST_ROUTE', 'check', r.methods ? `${r.path} requires a server for ${r.methods.includes('POST') ? 'POST' : 'its API'}` : `${r.path} requires request rendering`, {
          ...location, file: r.loader ?? r.file,
          hint: 'Run ' + traceServer(r.path, values.root) + ' to identify the server requirement.',
        }).diagnostic)
      if (limit !== undefined && (r.unmeasuredScripts || r.jsBytes > limit)) {
        const reason = r.unmeasuredScripts ? 'contains unmeasured scripts' : `ships ${r.jsBytes} B`
        failures.push(issue(r.unmeasuredScripts ? 'UNMEASURED_JS' : 'JS_BUDGET', 'check',
          `${r.path} ${reason} (direct, uncompressed JS budget ${limit} B)`, {
            ...location,
            related: r.clientSources.filter(file => file !== r.file).map(file => ({ file, message: 'Client bindings' })),
            hint: r.unmeasuredScripts ? 'Check for external scripts or dynamically generated script URLs.'
              : 'Remove unnecessary scripts or move interactive components off this route.',
          }).diagnostic)
      }
      const jsSize = r.unmeasuredScripts && !r.jsBytes ? 'unknown direct JS' :
        `${r.jsBytes} B${r.unmeasuredScripts ? ' + unknown' : ''} direct JS`
      lines.push(`${r.path}  ·  ${r.mode}` + (r.methods ? '  ·  ' + r.methods.join(', ') : '') + '  ·  ' + jsSize)
      if (command === 'check' && values.links) {
        for (const link of r.links ?? []) {
          if (link.kind === 'host') {
            delegated++
            lines.push(`  ${describeLink(link)} (${r.file}, HTML line ${link.line})`)
          }
          if (!link.problem) continue
          failures.push(issue('BROKEN_LINK', 'check', `${link.problem}: ${link.target}`, {
            ...location, line: link.line, origin: 'generated',
            ...(link.source && { related: [{ ...link.source, message: 'Markdown source.' }] }),
            hint: link.problem === 'missing POST handler'
              ? 'Check the action URL and its POST export. If the host handles it, list the exact path in hostActions and test the rewrite separately.'
              : link.problem === 'missing GET handler'
                ? 'Link to a readable page or add a GET export. To submit to a POST endpoint, use a form with method="post".'
                : link.problem === 'missing anchor'
                  ? 'Check the fragment against the id in the destination page.'
                  : 'Check the URL, the route name and the files in public/.',
          }).diagnostic)
        }
        if (path && r.mode === 'request')
          failures.push(issue('NO_STATIC_HTML', 'check', `${r.path} has no static HTML to check for links`, {
            ...location, hint: 'Test this response at request time, or check a static route.',
          }).diagnostic)
      }
      if (command === 'inspect') {
        lines.push((r.file === r.loader ? '  Endpoint: ' : '  Page: ') + r.file)
        if (r.loader && r.loader !== r.file) lines.push('  Loader: ' + r.loader)
        if (r.components.length) lines.push('  Components: ' + r.components.join(', '))
        if (inspection && !affected && (r.publication?.edition || first))
          lines.push(...describePublication(r, inspection).map(line => '  ' + line))
        if (r.generator && !values.js && !values.css && !values.server && !values.links) {
          reasons[r.path] = describeGenerator(r.generator)
          lines.push(...reasons[r.path].map(reason => '  ' + reason))
        }
      }
      if (command === 'why' || values.js || values.css || values.server || (command === 'inspect' && values.links)) {
        reasons[r.path] = explain(r, values)
        if (redirectExecutor && values.server) reasons[r.path].push(routing)
        lines.push(...reasons[r.path].map((reason) => '  ' + reason))
      }
    }
    const seo = audit?.report(routes)
    const warnings = checks ? routes.flatMap(r => checks.get(r.path) ?? []) : []
    if (command === 'check' || command === 'build') {
      const { translationDiagnostics } = await import('./i18n-cli.js')
      const messages = translationDiagnostics(root, !!values.i18n)
      if (values.i18n) failures.push(...messages)
      else warnings.push(...messages)
    }
    if (seo) warnings.push(...seo.warnings)
    // A route review is an explicit request to inspect publication. Keep the
    // normal build quiet and report a generated family once per source file.
    if (command === 'routes') {
      const seen = new Set<string>()
      for (const route of routes) {
        if (seen.has(route.file) || !route.path.includes('/_')) continue
        seen.add(route.file)
        warnings.push({
          phase: 'project', severity: 'warning', code: 'UNDERSCORE_ROUTE',
          file: route.file, route: route.path,
          message: `${route.path} is routable. An underscore does not hide a page or API.`,
          hint: 'If this is a draft, move its source and loader outside src/pages and public, then rebuild. Keep intentional URLs as they are.',
        })
      }
    }
    const details = { root, routes, jsMeasurement,
      ...(inspection && { inspection }), ...(affected && { source: affected.source, outputs: affected.outputs }),
      ...(redirectExecutor && { redirectExecutor }), ...(seo && { seo: { checked: seo.checked, skipped: seo.skipped } }) }
    if (failures.length) {
      const violations = failures.map(d => d.origin === 'generated'
        ? `${d.route} · HTML line ${d.line} · ${d.message}`
        : d.message)
      const filters = [values.static && '--server', limit !== undefined && '--js', values.links && '--links'].filter(Boolean).join(' ')
      const target = path ? ' ' + quote(path) : ''
      const project = rootFlag(values.root)
      const hint = `kiem why${target} ${filters}${project}`
      throw new CliError('CONSTRAINT', [...violations, 'Trace with ' + hint].join('\n'), {
        ...details, violations, hint,
      }, [...failures, ...warnings])
    }
    if (seo?.warnings.length && values['deny-warnings'])
      throw new CliError('SEO_WARNINGS', 'SEO warnings are disallowed by --deny-warnings.', details, warnings)
    if (!json && warnings.length) console.error(formatDiagnostics(warnings, root))
    const summary = routes.length === 1 ? '1 route' : `${routes.length} routes`
    if (routes.length) lines.push('Direct JS uses uncompressed bytes. Kiem skips imports and scripts added at runtime.')
    if (command === 'check' && values.links) {
      const total = routes.reduce((n, r) => n + (r.links?.length ?? 0), 0)
      const checked = total - delegated
      lines.push(`Checked ${checked} local reference${checked === 1 ? '' : 's'} in static HTML. Request bodies skipped.`)
      if (delegated) lines.push(`Verify ${delegated} host-managed POST reference${delegated === 1 ? '' : 's'} on your host.`)
    }
    if (seo) lines.push(`SEO: ${seo.checked} checked, ${seo.skipped} skipped (request, error or noindex), ${seo.warnings.length} warning${seo.warnings.length === 1 ? '' : 's'}.`)
    if (command === 'check') lines.push(`Checked ${summary}.`)
    if (command === 'build') lines.push(`Built ${summary} in ${join(root, 'dist')}.`)
    output({ ...details, ...(Object.keys(reasons).length ? { reasons } : {}) }, lines.join('\n'), warnings)
  } catch (error) {
    process.exitCode = 1
    // On a parse failure, recover the command and option names only. Never
    // dispatch from this permissive parse or include an option's value in a hint.
    let unknownFlag: string | undefined
    const parseFailure = error instanceof TypeError && (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
    if (!command && parseFailure) {
      const { positionals, values } = parseArgs({ args, options, strict: false, allowPositionals: true })
      if (Object.hasOwn(commands, positionals[0])) command = positionals[0]
      if ((error as NodeJS.ErrnoException).code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION')
        unknownFlag = Object.keys(values).find(flag => !Object.hasOwn(options, flag))
    }
    const cli = error instanceof CliError ? error : parseFailure ? new CliError('USAGE', error.message) : undefined
    let diagnostics: Diagnostic[]
    if (cli) {
      const { code } = cli
      let message = cli.message
      let choice = code === 'USAGE' && command && !Object.hasOwn(commands, command)
        ? suggest(command, Object.keys(commands)) : undefined
      let hint = choice ? `Did you mean "kiem ${choice}"?` : undefined
      if (code === 'USAGE') {
        message = message.split('. To specify a positional argument')[0]
        if (unknownFlag && Object.hasOwn(commands, command)) {
          const match = suggest(unknownFlag, commandFlags(command))
          if (match) choice = '--' + match
        }
        if (command === 'create') {
          hint = 'Try "kiem create --help" for templates, integrations and installation options.'
        } else if (command === 'why') {
          hint = 'Try "kiem why --help" for examples with --js, --css and --server.'
        } else if (Object.hasOwn(commands, command)) hint = `Run "kiem ${command} --help" for options and examples.`
        else if (!hint && !message.includes('--help')) hint = 'Run kiem --help to see commands and flags.'
        if (choice && unknownFlag) hint = `Did you mean "${choice}"? ${hint}`
      }
      diagnostics = cli.diagnostics.length ? cli.diagnostics :
        [issue(code, 'cli', message, { suggestion: choice, hint }).diagnostic]
    } else diagnostics = diagnosticsFor(error, root)
    const first = diagnostics[0]!
    if (json) {
      const code = cli?.code ?? first.code
      const message = cli?.diagnostics.length ? cli.message :
        command === 'why' && code === 'USAGE' ? first.message + '\n' + first.hint : first.message
      print(JSON.stringify({ ...report(command, diagnostics, { code, message }), root, ...inventory, ...cli?.details }))
    } else {
      console.error(formatDiagnostics(diagnostics, root))
      if (cli?.code === 'CONSTRAINT') console.error('  Trace with ' + (cli.details as { hint: string }).hint)
    }
  } finally {
    if (args.includes('--json')) Object.assign(console, { log, info, debug })
  }
}
