// Run on a disposable Linux display with a stock VS Code distribution.
// Neither extension is loaded through --extensionDevelopmentPath.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { formatDocument } from '../lib/format.js'

const repo = fileURLToPath(new URL('../', import.meta.url))
const pkg = JSON.parse(readFileSync(join(repo, 'packages/vscode/package.json')))
const vsix = join(repo, 'packages/vscode/dist/kiem-' + pkg.version + '.vsix')
const root = mkdtempSync(join(tmpdir(), 'kiem-desktop-'))
const site = join(root, 'site')
const extensions = join(root, 'extensions')
const data = join(root, 'data')
const probe = join(root, 'probe.vsix')
const read = file => readFileSync(join(root, file), 'utf8')
const has = file => existsSync(join(root, file))

function prepare() {
  for (const file of ['src', 'kiem.config.json'])
    cpSync(join(repo, 'examples/blog', file), join(site, file), { recursive: true })
  cpSync(join(repo, 'test/fixtures/editor/src'), join(site, 'src'), { recursive: true })
  const file = 'src/pages/review.kiem'
  const original = read('site/' + file)
  const expected = formatDocument(original, { tabSize: 2, insertSpaces: true }, file)
  assert.notEqual(expected, original)
  assert.equal(formatDocument(expected, {}, file), expected)
  writeFileSync(join(root, 'formatted.kiem'), expected)
  const sentinel = name => '\nimport { writeFileSync as markRun } from "node:fs"\nmarkRun(' + JSON.stringify(join(root, name)) + ', "ran")\n'
  for (const file of readdirSync(join(site, 'src'), { recursive: true }))
    if (/\.[cm]?[jt]s$/.test(file)) appendFileSync(join(site, 'src', file), sentinel('loader-ran'))
  mkdirSync(join(site, 'node_modules/kiem/bin'), { recursive: true })
  writeFileSync(join(site, 'node_modules/kiem/bin/kiem.mjs'), sentinel('cli-ran'))
  mkdirSync(join(data, 'User'), { recursive: true })
  writeFileSync(join(data, 'User/settings.json'), JSON.stringify({
    'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'always',
    'workbench.startupEditor': 'none', 'window.dialogStyle': 'custom', 'update.mode': 'none',
    'telemetry.telemetryLevel': 'off', 'extensions.autoCheckUpdates': false, 'extensions.autoUpdate': false,
    '[kiem]': { 'editor.defaultFormatter': 'kiem-build.kiem', 'editor.formatOnSave': true,
      'editor.detectIndentation': false, 'editor.tabSize': 2, 'editor.insertSpaces': true },
  }))

  // The probe is a second, local-only VSIX. The Kiem archive stays intact.
  mkdirSync(join(root, 'extension'))
  copyFileSync(join(repo, 'test/fixtures/editor-probe.cjs'), join(root, 'extension/probe.cjs'))
  writeFileSync(join(root, 'extension/package.json'), JSON.stringify({
    publisher: 'kiem-tests', name: 'desktop-probe', version: '1.0.0', engines: { vscode: '^1.94.0' },
    main: './probe.cjs', activationEvents: ['onStartupFinished'],
    capabilities: { untrustedWorkspaces: { supported: true } },
  }))
  writeFileSync(join(root, '[Content_Types].xml'), execFileSync('unzip', ['-p', vsix, '[[]Content_Types].xml']))
  writeFileSync(join(root, 'extension.vsixmanifest'), `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="desktop-probe" Version="1.0.0" Publisher="kiem-tests"/>
    <DisplayName>Desktop checks</DisplayName>
    <Description>Local integration test</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.94.0"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>`)
  execFileSync('zip', ['-Xqr', probe, 'extension.vsixmanifest', '[Content_Types].xml', 'extension'], { cwd: root })
  execFileSync('unzip', ['-tq', probe])
}

// Only the freshly launched workbench is inspected. Decline the actual dialog
// and observe the rendered trust indicator and command warnings. The probe
// independently checks workspace.isTrusted before touching any document.
function inspectWorkbench(decline) {
  const dialog = document.querySelector('.monaco-dialog-box')
  const buttons = [...dialog?.querySelectorAll('.monaco-button') ?? []]
  const no = buttons.find(button => /No, I don.t trust the authors/i.test(button.textContent))
  if (decline && no) no.click()
  return {
    clicked: !!(decline && no),
    dialog: dialog?.innerText.slice(0, 400),
    restricted: document.querySelector('.part.statusbar')?.innerText.includes('Restricted Mode'),
    warning: [...document.querySelectorAll('.notification-list-item-message')].some(item =>
      item.innerText.includes('Kiem project commands require a trusted workspace.')),
  }
}

async function observe(socket, decline) {
  const expression = '(' + inspectWorkbench.toString() + ')(' + decline + ')'
  const response = once(socket, 'message', { signal: AbortSignal.timeout(5000) })
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
  const [event] = await response
  const { result, error } = JSON.parse(event.data)
  assert.ok(result?.result?.value, JSON.stringify(error ?? result?.exceptionDetails))
  return result.result.value
}

async function run(directory) {
  const args = ['--user-data-dir', data, '--extensions-dir', extensions, '--locale=en']
  const env = { ...process.env }
  delete env.VSCODE_IPC_HOOK_CLI
  delete env.ELECTRON_RUN_AS_NODE
  execFileSync(join(directory, 'bin/code'), [...args, '--install-extension', vsix, '--install-extension', probe, '--force'],
    { env, stdio: 'inherit', timeout: 90000 })
  const installed = join(extensions, pkg.publisher + '.' + pkg.name + '-' + pkg.version)
  for (const file of ['extension.cjs', 'server.mjs'])
    assert.deepEqual(readFileSync(join(installed, file)), execFileSync('unzip', ['-p', vsix, 'extension/' + file], { maxBuffer: 8 << 20 }))

  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const port = listener.address().port
  await new Promise(resolve => listener.close(resolve))
  const child = spawn(join(directory, 'code'), [...args, '--new-window', '--disable-gpu', '--skip-welcome',
    '--skip-release-notes', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port, site],
    { env, stdio: 'inherit' })
  const exit = once(child, 'exit')
  let socket, ui, targets, declined = false
  try {
    const end = Date.now() + 120000
    while (!has('passed')) {
      if (has('failed')) throw new Error(read('failed'))
      if (child.exitCode !== null || child.signalCode) throw new Error('VS Code exited before the desktop checks')
      if (Date.now() > end) throw new Error('Desktop checks timed out')
      if (!socket) {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => undefined)
        const pages = response?.ok ? await response.json() : []
        targets = pages.map(p => [p.type, p.url.split('?')[0]])
        const target = pages.find(p => p.type === 'page' && /\/workbench\.html(?:[?#]|$)/.test(p.url))
        if (target) {
          socket = new WebSocket(target.webSocketDebuggerUrl)
          await once(socket, 'open', { signal: AbortSignal.timeout(10000) })
        }
      }
      if (socket) {
        ui = await observe(socket, !declined)
        if (ui.clicked) declined = true
        if (declined && ui.restricted && !ui.dialog && !has('declined')) {
          console.log('Declined workspace trust · Restricted Mode visible')
          writeFileSync(join(root, 'declined'), 'ok')
        }
        if (ui.warning && has('command')) {
          const id = read('command')
          if (['kiem.check', 'kiem.why'].includes(id)) writeFileSync(join(root, id), 'warning visible')
        }
      }
      await delay(100)
    }
    assert.ok(declined && ui.restricted)
    assert.ok(!has('loader-ran') && !has('cli-ran'))
    console.log('PASS packaged VSIX · neither the loader nor the local CLI ran')
  } catch (error) {
    console.error('Workbench state', ui ?? 'not connected', targets)
    const logs = join(data, 'logs')
    if (existsSync(logs)) {
      for (const file of readdirSync(logs, { recursive: true })) {
        if (!/\.log$/.test(file)) continue
        const lines = readFileSync(join(logs, file), 'utf8').split('\n')
        const relevant = lines.filter(line => /kiem|desktop-probe|\[error\]/i.test(line))
        for (const line of relevant.slice(-6)) console.error(file, line.slice(0, 500))
      }
    }
    throw error
  } finally {
    if (has('probe.log')) console.log(read('probe.log'))
    socket?.close()
    child.kill()
    await Promise.race([exit, delay(5000, undefined, { ref: false })])
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
  }
}

try {
  assert.ok(process.argv[2], 'Pass the extracted VS Code directory or --prepare-only')
  prepare()
  if (process.argv[2] === '--prepare-only') console.log('Prepared the corpus and probe VSIX. Desktop not launched.')
  else await run(resolve(process.argv[2]))
} finally {
  rmSync(root, { force: true, recursive: true, maxRetries: 3 })
}
