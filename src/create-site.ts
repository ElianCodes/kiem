import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { agentOptions, agentSelection, docsEndpoint } from './create-agents.js'
import { defaultManager } from './feature-packages.js'
import { DiagnosticError, issue } from './diagnostic.js'
import { parseGithubTemplate } from './github-template.js'
import { create, createGithubSite, featuresList, templateOptions, templatesList, validateProjectName } from './scaffold.js'

export const motionIntro = [
  '  experimental.motion · Native CSS, no added browser JavaScript',
  '  Try this on an element below the fold, then scroll down and back up.',
  '  <figure data-scroll="fade-up">…</figure>',
  '  Inspect the generated CSS with kiem why / --motion --source.',
]

export const createHelp = `kiem create [name] [options]

Choose a template, integrations, optional agent files, Git and dependency installation in the terminal.
With npm create, put generator options after --.

  --template minimal|demo   Start with one static page or a working counter
  --template owner/repo     Read a public GitHub starter, optionally pinned with #ref
                            Review the source before installing. This mode skips installation.
  --add <features>          Enable tailwind, markdown, blog, docs, node, cloudflare, netlify, vercel or motion (experimental)
                            Separate with commas, repeat --add, or use --add none
  --agents <choices>        Project files only. Choose instructions (AGENTS.md), cursor,
                            claude, vscode or codex for Kiem Docs MCP. No agent starts.
                            Separate with commas, repeat --agents, or use --agents none
  --git, --no-git           Initialize a local Git repository or skip it
  --install, --no-install   Install dependencies now or skip installation
  -y, --yes                 Skip questions and use defaults for unspecified options
  --dry-run                 Show the plan without writing files or running commands
  --json                    Print a single machine-readable report
  --root <dir>              Create the project in this parent directory

In CI, without a terminal, or with --yes, --json or --dry-run, the defaults
are minimal, no integrations, no agent files, no Git and no installation.

  kiem create my-site --template demo --add tailwind,markdown --git --install
  kiem create my-site --yes --no-install
  kiem create my-site --template demo --agents instructions,cursor --dry-run --json`

type Options = {
  root?: string
  template?: string
  add?: string[]
  agents?: string[]
  git?: boolean
  'no-git'?: boolean
  install?: boolean
  'no-install'?: boolean
  yes?: boolean
  json?: boolean
  'dry-run'?: boolean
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

function confirm(answer: string) {
  if (/^(y|yes)$/i.test(answer)) return true
  if (/^(n|no)$/i.test(answer)) return false
  throw issue('USAGE', 'cli', 'Enter yes or no.')
}

type Ask = (prompt: string) => Promise<string>

type Project = { name: string; template: string; features: string[]; agents?: string[]; git: boolean; install: boolean }
type Option = { value: string; label: string; hint: string }

export type CreateWizard = (input: {
  preset: Partial<Project>
  manager: string
  templates: Option[]
  integrations: Option[]
  agentOptions: Option[]
  validateName: (name: string) => string | undefined
}) => Promise<Project | undefined>

function options(choices: string[], labels: Record<string, [string, string]>): Option[] {
  return choices.map(value => {
    const [label, hint] = labels[value] ?? [value, '']
    return { value, label, hint }
  })
}

const templates = options(templatesList, {
  minimal: ['Minimal', 'One static page, zero browser JS'],
  demo: ['Demo', 'A working counter and a stylesheet'],
})
const integrations = options(featuresList, {
  tailwind: ['Tailwind CSS', 'Utility classes'],
  markdown: ['Markdown', 'Pages from .md files'],
  blog: ['Blog', 'Articles and an index, includes Markdown'],
  docs: ['Documentation', 'Ordered topics, includes Markdown'],
  node: ['Node.js', 'Node server'],
  cloudflare: ['Cloudflare', 'Workers adapter'],
  motion: ['Motion (experimental)', 'Native CSS for motion and placement'],
  netlify: ['Netlify', 'Static publish directory'],
  vercel: ['Vercel', 'Static Build Output API'],
})

function presets(root: string, name: string | undefined, flags: Options): Partial<Project> {
  for (const key of ['git', 'install'] as const) {
    if (flags[key] && flags[`no-${key}`])
      throw issue('USAGE', 'cli', `Choose either --${key} or --no-${key}.`)
  }
  const additions = flags.add?.flatMap(value => value.split(',').map(part => part.trim()))
  const remote = flags.template?.includes('/') ? flags.template : undefined
  if (remote) {
    parseGithubTemplate(remote)
    if (flags.install) throw issue('USAGE', 'cli', 'Review the GitHub starter before installing dependencies.', {
      hint: 'Omit --install. Inspect the new project before running the package manager.',
    })
  }
  const initial = templateOptions({
    template: remote ? undefined : flags.template,
    features: additions?.length === 1 && additions[0] === 'none' ? [] : additions,
  })
  return {
    name: name === undefined ? undefined : validateProjectName(root, name),
    template: flags.template,
    features: flags.add || remote ? initial.features : undefined,
    agents: flags.agents ? agentSelection(flags.agents) : remote ? [] : undefined,
    git: flags.git ?? (remote || flags['no-git'] ? false : undefined),
    install: flags.install ?? (remote || flags['no-install'] ? false : undefined),
  }
}

// The standalone CLI and permission-limited runtimes don't depend on a prompt library.
export async function chooseProject(root: string, name: string | undefined, flags: Options, ask?: Ask) {
  const preset = presets(root, name, flags)
  if (!ask) {
    if (name === undefined && !flags.yes)
      throw issue('USAGE', 'cli', 'Provide a project name, e.g. kiem create my-site.')
    return {
      name: name ?? 'my-site', template: preset.template ?? 'minimal', features: preset.features ?? [],
      ...(preset.agents?.length && { agents: preset.agents }),
      git: !!preset.git, install: !!preset.install,
    }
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

  const project = preset.name ?? await question('Project name (my-site)', 'my-site', value => validateProjectName(root, value))
  const template = preset.template ?? await question(
    templates.map(({ label, hint }, index) => '\n  ' + (index + 1) + '  ' + label + '  ' + hint).join('') + '\nTemplate (1)',
    'minimal', answer => templateOptions({ template: selected(answer, templatesList) }).template)
  const features = preset.features ?? []
  if (!preset.features) {
    for (const { value, label, hint } of integrations) {
      if (await question(`Add ${label} (${hint})? (y/N)`, 'no', confirm)) features.push(value)
    }
  }
  const agents = preset.agents ?? await question(
    'Agent setup (instructions,cursor,claude,vscode,codex for Kiem Docs MCP, or none)', 'none',
    answer => agentSelection([answer]))
  const git = preset.git ?? await question('Initialize a Git repository? (Y/n)', 'yes', confirm)
  const install = preset.install ?? await question(`Install dependencies with ${defaultManager()}? (Y/n)`, 'yes', confirm)
  return { name: project, template, features, ...(agents.length && { agents }), git, install }
}

async function interactive(root: string, name: string | undefined, flags: Options, wizard?: CreateWizard) {
  // Deno can scaffold with only read/write permissions. Prompt libraries also read the environment.
  if (wizard && !process.versions.deno) {
    const preset = presets(root, name, flags)
    if (Object.values(preset).every(value => value !== undefined)) return preset as Project
    return wizard({
      preset, manager: defaultManager(), templates, integrations, agentOptions,
      validateName(name) {
        try {
          validateProjectName(root, name)
        } catch (error) {
          if (!(error instanceof DiagnosticError)) throw error
          return error.diagnostic.message
        }
      },
    })
  }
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

export async function createSite(root: string, name: string | undefined, flags: Options, wizard?: CreateWizard) {
  const dry = !!flags['dry-run']
  const prompt = !dry && !flags.json && !flags.yes && process.stdin.isTTY && process.stdout.isTTY && !inCI()
  const choices = prompt ? await interactive(root, name, flags, wizard) : await chooseProject(root, name, flags)
  if (!choices) return
  const { git, install } = choices
  const remote = choices.template.includes('/')
    ? await createGithubSite(root, choices.name, choices.template, choices.features, dry, fetch, choices.agents)
    : undefined
  const plan = remote ?? create(root, choices.name, dry, choices)
  const cwd = join(root, plan.name)
  const manager = defaultManager()
  const dev = { npm: 'npm run dev', pnpm: 'pnpm dev', yarn: 'yarn dev', bun: 'bun --bun run dev', deno: 'deno task dev' }[manager]
  if (!dry && git) run(cwd, 'git', !!flags.json, install ? manager : undefined)
  if (!dry && install) run(cwd, manager, !!flags.json)
  const directory = flags.root ? cwd : plan.name
  const cd = 'cd ' + (/^[\w./-]+$/.test(directory) ? directory : "'" + directory.replaceAll("'", "'\\''") + "'")
  const nextSteps = dry ? undefined : [cd, ...(install ? [] : [manager + ' install']), dev]
  const summary = [plan.template, ...plan.features, ...(git ? ['git init'] : []), ...(install ? [manager + ' install'] : [])]
  const lines = [
    `${dry ? 'Planned' : 'Created'} ${plan.name}  ·  ${summary.join(' · ')}`,
    ...(remote ? [
      '  GitHub  ' + remote.source.repository + '#' + remote.source.revision,
      '  Review this starter before installing or running it. Kiem generates fresh scripts and dependencies.',
    ] : []),
    ...plan.files.map(file => '  ' + file),
    ...(plan.agents?.some(a => a.client !== 'instructions')
      ? ['  Kiem Docs MCP  ' + docsEndpoint, '  Review project settings in your client before connecting.'] : []),
  ]
  if (nextSteps) lines.push('', ...nextSteps.map(step => '  ' + step), '',
    '  Guide  https://kiem.build/guide/', '  CLI    https://kiem.build/docs/cli/')
  if (nextSteps && plan.features.includes('motion')) lines.push('', ...motionIntro)
  return { fields: { root, ...plan, git, install, nextSteps }, text: lines.join('\n') }
}
