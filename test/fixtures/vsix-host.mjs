import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { runInNewContext } from 'node:vm'

// Run the packaged command handlers against an untrusted VS Code API stub.
// The separate stdio test launches the real server from the same directory.
export function restrictedCommands(server) {
  const file = name => join(dirname(server), name)
  const manifest = JSON.parse(readFileSync(file('package.json'), 'utf8'))
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported, 'limited')
  const commands = new Map()
  const warnings = []
  const starts = []
  const noop = () => {}
  const vscode = {
    commands: { registerCommand: (key, fn) => commands.set(key, fn) },
    CodeActionKind: { QuickFix: 'quickfix' },
    languages: {
      createDiagnosticCollection: noop, registerDocumentFormattingEditProvider: noop, registerHoverProvider: noop,
      registerDefinitionProvider: noop, registerCompletionItemProvider: noop, registerCodeActionsProvider: noop,
    },
    window: { createOutputChannel: noop, showWarningMessage: message => warnings.push(message) },
    workspace: {
      isTrusted: false, textDocuments: [], onDidChangeWorkspaceFolders: noop, onDidOpenTextDocument: noop,
      onDidChangeTextDocument: noop, onDidCloseTextDocument: noop, onDidSaveTextDocument: noop,
      createFileSystemWatcher: () => ({ onDidCreate: noop, onDidChange: noop, onDidDelete: noop }),
    },
  }
  function spawn(program, args) {
    starts.push([program, ...args])
    return { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), on: noop }
  }
  const require = createRequire(import.meta.url)
  const api = {}
  runInNewContext(readFileSync(file('extension.cjs'), 'utf8'), {
    exports: api, Buffer, process: { env: {}, execPath: process.execPath },
    require: id => id === 'vscode' ? vscode : id === 'node:child_process' ? { spawn } : require(id),
  })
  api.activate({ subscriptions: [], asAbsolutePath: file })
  for (const id of ['kiem.check', 'kiem.why']) {
    const command = manifest.contributes.commands.find(entry => entry.command === id)
    assert.match(command.enablement, /\bisWorkspaceTrusted\b/)
    commands.get(id)()
    assert.match(warnings.pop(), /trusted workspace/)
  }
  assert.deepEqual(starts, [[process.execPath, file('server.mjs')]])
}
