import * as vscode from 'vscode'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { receive, send } from '../../lib/rpc.js'

const selector = { language: 'kiem', scheme: 'file' }
const matches = doc => doc.languageId === selector.language && doc.uri.scheme === selector.scheme
const uri = doc => doc.uri.toString()
const reference = doc => ({ uri: uri(doc), version: doc.version })
const position = ({ line, character }) => new vscode.Position(line, character)
const range = ({ start, end }) => new vscode.Range(position(start), position(end))
const location = item => new vscode.Location(vscode.Uri.parse(item.uri), range(item.range))
const runtime = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
const folders = () => (vscode.workspace.workspaceFolders ?? []).map(f => ({ name: f.name, uri: f.uri.toString() }))

// The bundled server knows the compiler and never imports the workspace's loaders.
function start(path, output, problems) {
  const child = spawn(process.execPath, [path], { cwd: dirname(path), env: runtime, stdio: 'pipe' })
  const pending = new Map()
  let sequence = 0
  let stopped = false
  let ready = false
  function notify(method, params) {
    if (!stopped) send(child.stdin, { method, params })
  }
  function request(method, params) {
    if (stopped) return Promise.resolve(null)
    return new Promise(resolve => {
      const id = ++sequence
      pending.set(id, resolve)
      send(child.stdin, { id, method, params })
    })
  }
  function close(reason) {
    if (stopped) return
    stopped = true
    ready = false
    if (reason) output.appendLine(reason + ' Run Kiem: Restart Language Server.')
    for (const resolve of pending.values()) resolve(null)
    pending.clear()
    problems.clear()
    child.kill()
  }
  child.stderr.on('data', data => { if (!stopped) output.append(String(data)) })
  child.stdin.on('error', err => close(err.message))
  child.on('error', err => close(err.message))
  child.on('exit', () => close('Kiem language server exited.'))
  receive(child.stdout, packet => {
    if (stopped) return // Ignore buffered diagnostics from a previous server after restart.
    if (packet.id !== undefined) {
      if (packet.error) output.appendLine(packet.error.message)
      pending.get(packet.id)?.(packet.result)
      pending.delete(packet.id)
    } else if (packet.method === 'window/logMessage') output.appendLine(packet.params.message)
    else if (packet.method === 'textDocument/publishDiagnostics') {
      const { uri: url, version, diagnostics } = packet.params
      const doc = vscode.workspace.textDocuments.find(d => uri(d) === url)
      if (!doc || doc.isClosed || (version !== undefined && doc.version !== version)) return
      problems.set(doc.uri, diagnostics.map(item => {
        const severity = item.severity === 2 ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error
        const d = new vscode.Diagnostic(range(item.range), item.message, severity)
        d.source = item.source
        d.code = item.code
        d.relatedInformation = item.relatedInformation?.map(note =>
          new vscode.DiagnosticRelatedInformation(location(note.location), note.message))
        return d
      }))
    }
  }, () => close('Invalid response from Kiem.'))

  function open(doc) {
    if (ready && matches(doc)) notify('textDocument/didOpen', {
      textDocument: { ...reference(doc), languageId: 'kiem', text: doc.getText() },
    })
  }
  const startup = request('initialize', {
    processId: process.pid, workspaceFolders: folders(), rootUri: folders()[0]?.uri ?? null,
    capabilities: { textDocument: { definition: { linkSupport: true }, publishDiagnostics: { relatedInformation: true } } },
  }).then(result => {
    if (stopped) return
    if (!result) return close('Could not initialize the Kiem language server.')
    ready = true
    notify('initialized', {})
    vscode.workspace.textDocuments.forEach(open)
    output.appendLine('Kiem language server ready.')
  })

  return {
    open, dispose: () => close(),
    notify: (method, params) => { if (ready) notify(method, params) },
    async query(doc, method, params, token) {
      const version = doc.version
      const current = () => ready && !doc.isClosed && version === doc.version && !token?.isCancellationRequested
      await startup
      if (!current()) return
      const result = await request('textDocument/' + method, { textDocument: reference(doc), ...params })
      if (current()) return result
    },
  }
}

// Only explicit user commands can run the local CLI and its project code.
function command(name, output) {
  if (!vscode.workspace.isTrusted) return vscode.window.showWarningMessage('Kiem project commands require a trusted workspace.')
  const active = vscode.window.activeTextEditor?.document
  const folder = active ? vscode.workspace.getWorkspaceFolder(active.uri) : vscode.workspace.workspaceFolders?.[0]
  if (!folder) return vscode.window.showInformationMessage('Open the folder containing your Kiem project.')
  const base = folder.uri.fsPath
  const parts = active ? relative(base, active.uri.fsPath).split(sep) : []
  const src = parts.lastIndexOf('src')
  const root = src > 0 ? join(base, ...parts.slice(0, src)) : base
  const candidates = [join(root, 'node_modules/kiem/bin/kiem.mjs'), join(base, 'node_modules/kiem/bin/kiem.mjs'), join(base, 'bin/kiem.mjs')]
  const bin = candidates.find(existsSync)
  if (!bin) return vscode.window.showErrorMessage('Install Kiem in this project, then retry the command.')
  const args = [name]
  if (name === 'why') {
    if (src < 0 || parts[src + 1] !== 'pages' || !active.fileName.endsWith('.kiem'))
      return vscode.window.showInformationMessage('Open a .kiem page in src/pages to explain its route.')
    const path = parts.slice(src + 2).join('/').replace(/\.kiem$/, '').replace(/(^|\/)index$/, '')
    if (!path.includes('[')) args.push('/' + path)
  }
  output.show(true)
  output.appendLine('\n$ kiem ' + args.join(' ') + '  (saved files)')
  const child = spawn(process.execPath, [bin, ...args, '--root', root], { cwd: root, env: runtime, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', chunk => output.append(chunk))
  }
  child.on('error', err => output.appendLine(err.message))
  child.on('close', code => output.appendLine('Kiem exited with status ' + code))
}

export function activate(context) {
  const output = vscode.window.createOutputChannel('Kiem')
  const problems = vscode.languages.createDiagnosticCollection('kiem')
  const launch = () => start(context.asAbsolutePath('server.mjs'), output, problems)
  let server = launch()
  const restart = () => { server.dispose(); server = launch() }
  const { workspace, languages, commands } = vscode
  const refresh = () => server.notify('workspace/didChangeWatchedFiles', { changes: [] })
  // The CLI can enable Motion while a template is already open.
  for (const pattern of ['**/src/{components,layouts}/*.kiem', '**/kiem.config.json']) {
    const watcher = workspace.createFileSystemWatcher(pattern)
    context.subscriptions.push(watcher, watcher.onDidCreate(refresh), watcher.onDidChange(refresh), watcher.onDidDelete(refresh))
  }
  context.subscriptions.push({ dispose: () => server.dispose() }, output, problems,
    commands.registerCommand('kiem.check', () => command('check', output)),
    commands.registerCommand('kiem.why', () => command('why', output)),
    commands.registerCommand('kiem.restart', restart),
    commands.registerCommand('kiem.output', () => output.show(true)),
    workspace.onDidChangeWorkspaceFolders(restart),
    workspace.onDidOpenTextDocument(doc => server.open(doc)),
    workspace.onDidChangeTextDocument(({ document: doc, contentChanges }) => {
      if (matches(doc) && contentChanges.length)
        server.notify('textDocument/didChange', { textDocument: reference(doc), contentChanges: [{ text: doc.getText() }] })
    }),
    workspace.onDidCloseTextDocument(doc => {
      if (!matches(doc)) return
      problems.delete(doc.uri)
      server.notify('textDocument/didClose', { textDocument: reference(doc) })
    }),
    workspace.onDidSaveTextDocument(doc => {
      if (matches(doc)) server.notify('textDocument/didSave', { textDocument: reference(doc) })
    }),
    languages.registerDocumentFormattingEditProvider(selector, {
      async provideDocumentFormattingEdits(doc, { tabSize, insertSpaces }, token) {
        const edits = await server.query(doc, 'formatting', { options: { tabSize, insertSpaces } }, token)
        return edits?.map(edit => vscode.TextEdit.replace(range(edit.range), edit.newText))
      },
    }),
    languages.registerHoverProvider(selector, {
      async provideHover(doc, position, token) {
        const item = await server.query(doc, 'hover', { position }, token)
        if (item) return new vscode.Hover(new vscode.MarkdownString(item.contents.value), item.range && range(item.range))
      },
    }),
    languages.registerDefinitionProvider(selector, {
      async provideDefinition(doc, position, token) {
        const item = await server.query(doc, 'definition', { position }, token)
        if (Array.isArray(item)) return item.map(link => ({
          originSelectionRange: range(link.originSelectionRange),
          targetUri: vscode.Uri.parse(link.targetUri),
          targetRange: range(link.targetRange),
          targetSelectionRange: range(link.targetSelectionRange),
        }))
        if (item) return location(item)
      },
    }),
    languages.registerCompletionItemProvider(selector, {
      async provideCompletionItems(doc, position, token) {
        const items = await server.query(doc, 'completion', { position }, token)
        return items?.map(item => {
          const result = new vscode.CompletionItem(item.label, item.kind - 1)
          result.detail = item.detail
          result.range = range(item.textEdit.range)
          result.insertText = item.textEdit.newText
          return result
        })
      },
    }, '<', '/', '-', '{', '.', '"', "'", '!', '>', '=', ' '),
    languages.registerCodeActionsProvider(selector, {
      async provideCodeActions(doc, selection, context, token) {
        const actions = await server.query(doc, 'codeAction', {
          range: { start: selection.start, end: selection.end },
          context: { only: context?.only ? [context.only.value] : undefined },
        }, token)
        return actions?.map(item => {
          const fix = new vscode.CodeAction(item.title, vscode.CodeActionKind.QuickFix)
          fix.isPreferred = item.isPreferred
          fix.edit = new vscode.WorkspaceEdit()
          for (const edit of item.edit.changes[uri(doc)]) fix.edit.replace(doc.uri, range(edit.range), edit.newText)
          return fix
        })
      },
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  )
}
