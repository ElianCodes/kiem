import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { agentOptions } from '../lib/create-agents.js'
import { addAgentFiles } from '../lib/scaffold.js'
import { chooseProject } from '../lib/create-site.js'

const bin = fileURLToPath(new URL('../packages/create-kiem/index.mjs', import.meta.url))
function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem wizard-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function invoke(root, args, env = process.env) {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd: root, env, encoding: 'utf8', timeout: 20000 })
  assert.ifError(result.error)
  return result
}

// Feed the real prompt library one answer per rendered question. The suite
// can run without a terminal, and no global stdin listeners or TTY flags change.
async function answerPrompts(preset, script) {
  const { wizard } = await import('../packages/create-kiem/wizard.mjs')
  const input = new PassThrough()
  const output = new PassThrough()
  output.columns = 96
  output.rows = 32
  let transcript = ''
  output.on('data', chunk => {
    transcript += chunk
    if (script.length && chunk.toString().includes(script[0][0])) {
      const [, keys] = script.shift()
      setImmediate(() => input.write(keys))
    }
  })
  const timeout = setTimeout(() => input.end(), 3000)
  try {
    const result = await wizard({
      preset, manager: 'npm', agentOptions,
      templates: [{ value: 'minimal', label: 'Minimal' }, { value: 'demo', label: 'Demo' }],
      integrations: [{ value: 'tailwind', label: 'Tailwind CSS' }, { value: 'markdown', label: 'Markdown' }],
      validateName: value => value === 'taken' ? 'Already exists' : undefined,
    }, { input, output })
    assert.deepEqual(script, [], transcript)
    assert.equal(input.listenerCount('keypress'), 0)
    return { result, transcript }
  } finally {
    clearTimeout(timeout)
    input.end()
  }
}

test('arrow keys select a template, Space toggles integrations and Escape revisits the previous answers', async () => {
  const { result, transcript } = await answerPrompts({ name: 'garden', git: false }, [
    ['Choose a template', '\x1b[B\r'],
    ['Add integrations', ' \x1b[B \r'],
    ['Project instructions and Kiem Docs MCP', '\x1b'],
    ['Add integrations', '\r'],
    ['Project instructions and Kiem Docs MCP', ' \x1b[B \r'],
    ['Install dependencies', 'n'],
    ['Create project with these files?', 'y'],
  ])
  assert.deepEqual(result, { name: 'garden', template: 'demo', features: ['tailwind', 'markdown'], agents: ['instructions', 'cursor'], git: false, install: false })
  assert.doesNotMatch(transcript, /Project name|Initialize a Git repository/)
})

test('the generator validates names, accepts empty integrations and cancels before creating the project', async () => {
  const { result, transcript } = await answerPrompts({}, [
    ['Project name', 'taken\r'],
    ['Already exists', '\x15garden\r'],
    ['Choose a template', '\r'],
    ['Add integrations', '\r'],
    ['Project instructions and Kiem Docs MCP', '\r'],
    ['Initialize a Git repository', '\r'],
    ['Install dependencies', '\x03'],
  ])
  assert.equal(result, undefined)
  assert.match(transcript, /Setup cancelled. No files were written/)
  assert.doesNotMatch(transcript, /Creating garden/)
})

test('the generator accepts all visible defaults with Enter', async () => {
  const { result } = await answerPrompts({}, [
    ['Project name', '\r'], ['Choose a template', '\r'], ['Add integrations', '\r'],
    ['Project instructions and Kiem Docs MCP', '\r'],
    ['Initialize a Git repository', '\r'], ['Install dependencies', '\r'],
  ])
  assert.deepEqual(result, { name: 'my-site', template: 'minimal', features: [], agents: [], git: true, install: true })
})

test('the wizard retries invalid answers and existing names before touching the directory', async t => {
  const root = scratch(t)
  mkdirSync(join(root, 'my-site'))
  const answers = ['', '../site', 'garden', '3', '2', 'unknown', 'yes', 'yes', '', 'n', 'yes', 'maybe', '', '', '', '', 'bad', 'instructions,codex', 'yes', 'n']
  const prompts = []
  const result = await chooseProject(root, undefined, {}, async prompt => {
    prompts.push(prompt)
    assert.ok(answers.length, 'Unexpected question ' + prompt)
    return answers.shift()
  })
  assert.deepEqual(result, { name: 'garden', template: 'demo', features: ['tailwind', 'markdown', 'motion'], agents: ['instructions', 'codex'], git: true, install: false })
  assert.match(prompts[1], /already exists/)
  assert.match(prompts[4], /Unknown template/)
  assert.match(prompts[6], /yes or no.*\nAdd Tailwind CSS/)
  assert.match(prompts[10], /Add Motion \(experimental\).*\(y\/N\)/)
  assert.match(prompts[12], /yes or no/)
  assert.match(prompts.at(-3), /Choose --agents/)
  assert.equal(answers.length, 0)
  assert.deepEqual(readdirSync(root), ['my-site'])
})

test('Enter accepts the visible defaults and explicit flags skip their questions', async t => {
  const root = scratch(t)
  const defaults = await chooseProject(root, undefined, {}, async () => '')
  assert.deepEqual(defaults, { name: 'my-site', template: 'minimal', features: [], git: true, install: true })
  const flags = { template: 'demo', add: ['none'], agents: ['none'], 'no-git': true, 'no-install': true }
  const picked = await chooseProject(root, 'garden', flags, () => assert.fail('Unexpected question'))
  assert.deepEqual(picked, { name: 'garden', template: 'demo', features: [], git: false, install: false })
  await assert.rejects(chooseProject(root, 'garden', { template: 'demo', add: ['tailwind'], agents: ['none'], git: true }, async prompt => {
    assert.match(prompt, /Install dependencies/)
    throw new Error('cancel')
  }), /cancel/)
  assert.deepEqual(readdirSync(root), [])
})

test('create-kiem handles flags, help and unattended creation through the real entry point', t => {
  const root = scratch(t)
  const help = invoke(root, ['--help']).stdout
  assert.match(help, /--template minimal\|demo/)
  assert.match(help, /--agents <choices>/)
  const preview = invoke(root, ['demo-site', '--template', 'demo', '--add', 'tailwind,markdown', '--add', 'node',
    '--git', '--install', '--dry-run', '--json'])
  assert.equal(preview.status, 0, preview.stderr + preview.stdout)
  const plan = JSON.parse(preview.stdout)
  assert.deepEqual(plan.features, ['tailwind', 'markdown', 'node'])
  assert.equal(plan.git && plan.install && plan.dryRun, true)
  assert.equal(plan.nextSteps, undefined)
  assert.deepEqual(readdirSync(root), [])

  const result = invoke(root, ['--yes', '--json'])
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const project = JSON.parse(result.stdout)
  assert.equal(project.template, 'minimal')
  assert.equal(project.name, 'my-site')
  assert.equal(project.agents, undefined)
  assert.equal(project.git, false)
  assert.equal(project.install, false)
  assert.match(project.nextSteps[1], / install$/)
  const minimal = join(root, project.name)
  for (const path of ['.git', 'node_modules', 'kiem.config.json', 'src/components', 'src/pages/guide.kiem'])
    assert.equal(existsSync(join(minimal, path)), false)
  const demo = invoke(root, ['example', '--template', 'demo', '--add', 'tailwind,motion', '--no-install', '--no-git'])
  assert.equal(demo.status, 0, demo.stderr + demo.stdout)
  assert.match(demo.stdout, /https:\/\/kiem\.build\/guide\//)
  assert.match(demo.stdout, /https:\/\/kiem\.build\/docs\/cli\//)
  assert.match(demo.stdout, /experimental\.motion/)
  assert.match(demo.stdout, /<figure data-scroll="fade-up">/)
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'example', 'kiem.config.json'), 'utf8')), {
    tailwind: true, experimental: { motion: true },
  })
})

test('conflicting setup options and invalid integrations fail without scaffolding', t => {
  const root = scratch(t)
  for (const args of [['--git', '--no-git'], ['--no-install', '--install'], ['--add', 'none,tailwind']]) {
    const result = invoke(root, ['example', '--json', ...args])
    assert.equal(result.status, 1)
    assert.equal(JSON.parse(result.stdout).ok, false)
  }
  assert.deepEqual(readdirSync(root), [])
})

test('a missing Git executable leaves usable files and one JSON diagnostic with recovery steps',
  { skip: !!globalThis.Deno || !!globalThis.Bun || process.platform === 'win32' }, t => {
    const root = scratch(t)
    const result = invoke(root, ['garden', '--git', '--install', '--json'], { ...process.env, PATH: root })
    assert.equal(result.status, 1)
    const report = JSON.parse(result.stdout)
    assert.equal(report.error.code, 'GIT_INIT_FAILED')
    assert.match(report.diagnostics[0].hint, /garden.*git init.*install/)
    assert.ok(existsSync(join(root, 'garden/src/pages/index.kiem')))
    assert.equal(existsSync(join(root, 'garden/node_modules')), false)
  })

test('agent files are opt-in and the final wizard confirmation can cancel the entire project', async () => {
  const { result, transcript } = await answerPrompts({ name: 'site', template: 'minimal', features: [], git: false, install: false }, [
    ['Project instructions and Kiem Docs MCP', ' \x1b[B \r'],
    ['Create project with these files?', 'n'],
  ])
  assert.equal(result, undefined)
  assert.match(transcript, /AGENTS\.md/)
  assert.match(transcript, /\.cursor\/mcp\.json/)
  assert.match(transcript, /Setup cancelled/)
  assert.doesNotMatch(transcript, /Creating site/)
})

test('an unattended agent plan matches the exact project files and does not change dependencies or user settings', t => {
  const root = scratch(t)
  const args = ['site', '--agents', 'instructions,cursor,claude', '--agents', 'vscode,codex', '--yes', '--json']
  const preview = invoke(root, [...args, '--dry-run'])
  assert.equal(preview.status, 0, preview.stderr + preview.stdout)
  const plan = JSON.parse(preview.stdout)
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(plan.agents.map(item => item.client), ['instructions', 'cursor', 'claude', 'vscode', 'codex'])
  const result = invoke(root, args, { ...process.env, CI: 'true', HOME: root, USERPROFILE: root })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const actual = JSON.parse(result.stdout)
  assert.deepEqual(actual.agents, plan.agents)
  assert.deepEqual(actual.files, plan.files)
  assert.equal(actual.install, false)
  for (const file of ['AGENTS.md', '.cursor', '.mcp.json', '.vscode', '.codex'])
    assert.ok(!existsSync(join(root, file)), file + ' escaped the project')
  const read = path => readFileSync(join(root, 'site', path), 'utf8')
  for (const { file, content } of plan.agents) {
    assert.ok(plan.files.includes(file))
    assert.equal(readFileSync(join(root, file), 'utf8'), content)
  }
  assert.equal(read('AGENTS.md'), readFileSync(new URL('../templates/agents/AGENTS.md', import.meta.url), 'utf8'))
  const url = 'https://mcp.kiem.build/mcp'
  assert.deepEqual(JSON.parse(read('.cursor/mcp.json')), { mcpServers: { 'kiem-docs': { url } } })
  assert.deepEqual(JSON.parse(read('.mcp.json')), { mcpServers: { 'kiem-docs': { type: 'http', url } } })
  assert.deepEqual(JSON.parse(read('.vscode/mcp.json')), { servers: { 'kiem-docs': { type: 'http', url } } })
  assert.equal(read('.codex/config.toml'), '[mcp_servers.kiem-docs]\nurl = "' + url + '"\n')
  assert.deepEqual(Object.keys(JSON.parse(read('package.json')).devDependencies), ['kiem'])
  assert.ok(!existsSync(join(root, 'site/node_modules')))
  assert.equal(JSON.parse(invoke(root, args).stdout).error.code, 'ALREADY_EXISTS')
  for (const { file, content } of plan.agents) assert.equal(readFileSync(join(root, file), 'utf8'), content)
})

test('agent choices fail before creation on duplicates, unknown clients and mixed none', async t => {
  const root = scratch(t)
  for (const agents of [['cursor', 'cursor'], ['cursor,claude,'], ['unknown'], ['none,codex'], ['../x']]) {
    await assert.rejects(chooseProject(root, 'site', { agents }), error => error.diagnostic.code === 'USAGE')
  }
  assert.deepEqual(readdirSync(root), [])
})

test('repeating an agent plan is idempotent and a conflict stops all changes', () => {
  const files = { 'site/custom': 'keep' }
  const choices = ['instructions', 'codex', 'vscode']
  const first = addAgentFiles(files, 'site', choices)
  const after = { ...files }
  assert.deepEqual(addAgentFiles(files, 'site', choices), first)
  assert.deepEqual(files, after)
  for (const [file, text, code = 'ALREADY_EXISTS'] of [
    ['AGENTS.md', 'Hand-written instructions'], ['agents.md', 'On a case-insensitive filesystem'],
    ['.vscode/mcp.json', '{"servers":{"other":{"url":"https://example.org"}}}'],
    ['.vscode/mcp.json', '{malformed', 'INVALID_CONFIG_JSON'], ['.codex/config.toml', '[invalid'], ['.codex', 'file'],
  ]) {
    const existing = { ['site/' + file]: text }
    const before = { ...existing }
    assert.throws(() => addAgentFiles(existing, 'site', choices), error => error.diagnostic.code === code)
    assert.deepEqual(existing, before)
  }
})
