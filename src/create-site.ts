import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DiagnosticError, issue } from './diagnostic.js'
import { create, featuresList, templateOptions, templatesList, validateProjectName } from './scaffold.js'

export const createHelp = `kiem create [name] [options]

Choose a template, integrations, Git and dependency installation in the terminal.
With npm create, put generator options after --.

  --template minimal|demo   Start with one static page or a working counter
  --add <features>          Enable tailwind, markdown, node or cloudflare
                            Separate with commas, repeat --add, or use --add none
  --git, --no-git           Initialize a local Git repository or skip it
  --install, --no-install   Install dependencies now or skip installation
  -y, --yes                 Skip questions and use defaults for unspecified options
  --dry-run                 Show the plan without writing files or running commands
  --json                    Print a single machine-readable report
  --root <dir>              Create the project in this parent directory

In CI, without a terminal, or with --yes, --json or --dry-run, the defaults
are minimal, no integrations, no Git and no installation.

  kiem create my-site --template demo --add tailwind,markdown --git --install
  kiem create my-site --yes --no-install
  kiem create my-site --template demo --dry-run --json`

type Options = {
  root?: string
  template?: string
  add?: string[]
  git?: boolean
  'no-git'?: boolean
  install?: boolean
  'no-install'?: boolean
  yes?: boolean
  json?: boolean
  'dry-run'?: boolean
}

function packageManager() {
  if (process.versions.deno) return 'deno'
  if (process.versions.bun) return 'bun'
  const agent = process.env.npm_config_user_agent?.split('/')[0]
  return agent === 'pnpm' || agent === 'yarn' || agent === 'bun' ? agent : 'npm'
}

function inCI() {
  // A basic Deno scaffold does not require environment access.
  if (process.versions.deno) {
    type Permissions = { querySync(opts: { name: 'env'; variable: string }): { state: string } }
    const { Deno } = globalThis as typeof globalThis & { Deno: { permissions: Permissions } }
    if (Deno.permissions.querySync({ name: 'env', variable: 'CI' }).state !== 'granted') return false
  }
  const ci = process.env.CI
  return !!ci && !/^(false|0)$/i.test(ci)
}

function selected(value: string, choices: string[]) {
  return choices[Number(value) - 1] ?? value.toLowerCase()
}

function menu(choices: string[], labels: Record<string, string>) {
  return choices.map((name, i) => '\n  ' + (i + 1) + '  ' + (labels[name] ?? name)).join('') + '\n'
}

function confirm(answer: string) {
  if (/^(y|yes)$/i.test(answer)) return true
  if (/^(n|no)$/i.test(answer)) return false
  throw issue('USAGE', 'cli', 'Enter yes or no.')
}

type Ask = (prompt: string) => Promise<string>

// Keep the questions separate from terminal I/O so cancellation and retries can
// be tested without requiring a pseudo-terminal on every runtime.
export async function chooseProject(root: string, name: string | undefined, flags: Options, ask?: Ask) {
  for (const key of ['git', 'install'] as const) {
    if (flags[key] && flags[`no-${key}`])
      throw issue('USAGE', 'cli', `Choose either --${key} or --no-${key}.`)
  }
  const additions = flags.add?.flatMap(value => value.split(',').map(part => part.trim()))
  const initial = templateOptions({
    template: flags.template,
    features: additions?.length === 1 && additions[0] === 'none' ? [] : additions,
  })
  if (!ask) {
    if (name === undefined && !flags.yes)
      throw issue('USAGE', 'cli', 'Provide a project name, e.g. kiem create my-site.')
    return { name: name ?? 'my-site', ...initial, git: !!flags.git, install: !!flags.install }
  }

  const question = async <T>(prompt: string, fallback: string, parse: (answer: string) => T): Promise<T> => {
    let feedback = ''
    while (true) {
      const answer = (await ask(feedback + prompt + ' ')).trim()
      try {
        return parse(answer || fallback)
      } catch (error) {
        if (!(error instanceof DiagnosticError)) throw error
        feedback = '  ' + error.diagnostic.message + '\n'
      }
    }
  }

  const project = name === undefined
    ? await question('Project name (my-site)', 'my-site', value => validateProjectName(root, value))
    : validateProjectName(root, name)
  const template = flags.template ?? await question(
    menu(templatesList, {
      minimal: 'Minimal   One static page, zero browser JS',
      demo: 'Demo      A working counter and a stylesheet',
    }) + 'Template (1)',
    initial.template, answer => templateOptions({ template: selected(answer, templatesList) }).template)
  const integrations = flags.add ? initial.features : await question(
    menu(featuresList, {
      tailwind: 'Tailwind     Utility CSS',
      markdown: 'Markdown     Pages from .md files',
      node: 'Node         Node.js server',
      cloudflare: 'Cloudflare   Workers adapter',
    }) + 'Integrations (numbers or names, comma-separated, Enter for none)', 'none', answer => {
      if (answer.toLowerCase() === 'none') return []
      const items = answer.split(/[,\s]+/).map(item => selected(item, featuresList))
      return templateOptions({ features: items }).features
    })
  const git = flags.git ?? (!flags['no-git'] && await question('Initialize a Git repository? (Y/n)', 'yes', confirm))
  const install = flags.install ?? (!flags['no-install'] &&
    await question(`Install dependencies with ${packageManager()}? (Y/n)`, 'yes', confirm))
  return { name: project, template, features: integrations, git, install }
}

async function interactive(root: string, name: string | undefined, flags: Options) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const lines = terminal[Symbol.asyncIterator]()
  terminal.on('SIGINT', () => terminal.close())
  try {
    console.log('\n  Kiem  ·  Create a site')
    if (name === undefined) console.log()
    return await chooseProject(root, name, flags, async prompt => {
      process.stdout.write(prompt)
      const line = await lines.next()
      if (line.done) {
        process.stdout.write('\n')
        throw issue('CANCELLED', 'cli', 'Setup cancelled. No files were written.')
      }
      return line.value
    })
  } finally {
    terminal.close()
  }
}

function run(cwd: string, tool: string, json: boolean, pendingInstall?: string) {
  // Only fixed commands go to cmd.exe for Windows package manager shims.
  // Pass the directory separately, even when it contains spaces.
  const git = tool === 'git'
  const command = git ? 'git init' : tool + ' install'
  const shim = process.platform === 'win32' && ['npm', 'pnpm', 'yarn'].includes(tool)
  // Target this new repository even when the caller has GIT_DIR set.
  const args = git ? ['--git-dir=.git', '--work-tree=.', 'init', '-q'] : ['install']
  if (!json) console.log('\n  Running ' + command + '…')
  let failure
  try {
    const result = spawnSync(shim ? 'cmd.exe' : tool, shim ? ['/d', '/c', command] : args, {
      cwd, stdio: json ? 'pipe' : 'inherit', encoding: 'utf8',
    })
    if (!result.error && result.status === 0) return
    if (json && result.stderr) process.stderr.write(result.stderr)
    failure = result.error
  } catch (error) {
    // Deno can throw before starting a process if --allow-run is missing.
    failure = error
  }
  const missing = (failure as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
  const reason = missing ? `Cannot find ${tool}.` : `Failed to run ${command}.`
  const retry = pendingInstall ? `"${command}" then "${pendingInstall} install"` : `"${command}"`
  throw issue(git ? 'GIT_INIT_FAILED' : 'INSTALL_FAILED', 'scaffold', reason, {
    hint: `Your files are in ${cwd}. Run ${retry} there to finish setup.`,
  })
}

export async function createSite(root: string, name: string | undefined, flags: Options) {
  const dry = !!flags['dry-run']
  const prompt = !dry && !flags.json && !flags.yes && process.stdin.isTTY && process.stdout.isTTY && !inCI()
  const choices = prompt ? await interactive(root, name, flags) : await chooseProject(root, name, flags)
  const { git, install } = choices
  const plan = create(root, choices.name, dry, choices)
  const cwd = join(root, plan.name)
  const manager = packageManager()
  const dev = { npm: 'npm run dev', pnpm: 'pnpm dev', yarn: 'yarn dev', bun: 'bun --bun run dev', deno: 'deno task dev' }[manager]
  if (!dry && git) run(cwd, 'git', !!flags.json, install ? manager : undefined)
  if (!dry && install) run(cwd, manager, !!flags.json)
  const directory = flags.root ? cwd : plan.name
  const cd = 'cd ' + (/^[\w./-]+$/.test(directory) ? directory : "'" + directory.replaceAll("'", "'\\''") + "'")
  const nextSteps = dry ? undefined : [cd, ...(install ? [] : [manager + ' install']), dev]
  const summary = [plan.template, ...plan.features, ...(git ? ['git init'] : []), ...(install ? [manager + ' install'] : [])]
  const lines = [
    `${dry ? 'Planned' : 'Created'} ${plan.name}  ·  ${summary.join(' · ')}`,
    ...plan.files.map(file => '  ' + file),
  ]
  if (nextSteps) lines.push('', ...nextSteps.map(step => '  ' + step), '',
    '  Guide  https://kiem.build/guide/', '  CLI    https://kiem.build/docs/cli/')
  return { fields: { root, ...plan, git, install, nextSteps }, text: lines.join('\n') }
}
