// Installed separately from Kiem. Extension development and test modes can
// change workspace trust, so use a normal extension host and the public API.
const assert = require('node:assert/strict')
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join, dirname } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const vscode = require('vscode')

async function until(label, ready) {
  const end = Date.now() + 20000
  while (!(await ready())) {
    if (Date.now() > end) throw new Error('Timed out waiting for ' + label)
    await delay(100)
  }
}

async function exercise(root, log) {
  const { workspace, commands, window, languages, Uri, Range, Selection } = vscode
  const restricted = () => {
    assert.equal(workspace.isTrusted, false, 'The fixture gained workspace trust')
    for (const sentinel of ['loader-ran', 'cli-ran']) assert.ok(!existsSync(join(root, sentinel)), sentinel)
  }
  await until('declining the real trust prompt', () => existsSync(join(root, 'declined')))
  restricted()
  const file = path => Uri.joinPath(workspace.workspaceFolders[0].uri, 'src', path)
  const extension = vscode.extensions.getExtension('kiem-build.kiem')
  assert.ok(extension, 'Installed VSIX not found')
  assert.equal(dirname(extension.extensionPath), join(root, 'extensions'))
  const uri = file('pages/review.kiem')
  const doc = await workspace.openTextDocument(uri)
  let editor = await window.showTextDocument(doc, { preview: false })
  assert.equal(doc.languageId, 'kiem')
  await until('automatic Kiem activation', () => extension.isActive)
  log('Activated ' + extension.id + '@' + extension.packageJSON.version + ' in Restricted Mode')

  function position(token) {
    const index = doc.getText().indexOf(token)
    assert.ok(index >= 0, 'Missing ' + token)
    return doc.positionAt(index)
  }
  async function replace(token, replacement) {
    const start = position(token)
    assert.ok(await editor.edit(edit => edit.replace(new Range(start, start.translate(0, token.length)), replacement)))
  }
  async function navigate(token, offset, target, field) {
    const at = position(token).translate(0, offset)
    const definitions = await commands.executeCommand('vscode.executeDefinitionProvider', uri, at)
    assert.equal(definitions.length, 1)
    const [item] = definitions
    const location = item.targetUri ?? item.uri
    assert.equal(location.fsPath, file(target).fsPath)
    if (field) {
      const declaration = await workspace.openTextDocument(location)
      assert.equal(declaration.getText(item.targetSelectionRange ?? item.range), field)
    }
    editor.selection = new Selection(at, at)
    await commands.executeCommand('editor.action.revealDefinition')
    await until('Go to Definition on ' + token, () => window.activeTextEditor?.document.fileName === location.fsPath)
    editor = await window.showTextDocument(doc, { preview: false })
    restricted()
    log('Navigated from ' + token + ' to ' + target)
  }
  await navigate('note.title', 6, 'pages/review.page.ts', 'title')
  await navigate('NoteCard', 2, 'components/NoteCard.kiem')

  const expected = readFileSync(join(root, 'formatted.kiem'), 'utf8')
  assert.notEqual(doc.getText(), expected, 'Fixture must need formatting')
  for (let pass = 0; pass < 2; pass++) {
    await replace(pass ? '{{ note.title }}' : '{{note.title}}', '{{   note.title   }}')
    assert.ok(doc.isDirty)
    assert.ok(await doc.save())
    assert.equal(doc.isDirty, false)
    assert.equal(doc.getText(), expected)
    assert.equal(readFileSync(uri.fsPath, 'utf8'), expected)
  }
  log('Two format-on-save passes agree with the shared formatter')

  const diagnostics = () => languages.getDiagnostics(uri).filter(d => d.source === 'kiem')
  await replace('</main>', '</aside>')
  await until('MISMATCHED_TAG', () => diagnostics().some(d => d.code === 'MISMATCHED_TAG'))
  assert.equal(doc.getText(diagnostics().find(d => d.code === 'MISMATCHED_TAG').range), '</aside>')
  const edits = await commands.executeCommand('vscode.executeFormatDocumentProvider', uri, { tabSize: 2, insertSpaces: true })
  assert.equal(edits?.length ?? 0, 0)
  assert.equal(readFileSync(uri.fsPath, 'utf8'), expected, 'An invalid draft reached disk')
  await commands.executeCommand('undo')
  await until('undo and diagnostic recovery', () => doc.getText() === expected && !diagnostics().length)
  log('Rejected malformed markup and cleared the diagnostic after undo')

  for (const id of ['kiem.check', 'kiem.why']) {
    restricted()
    const command = extension.packageJSON.contributes.commands.find(entry => entry.command === id)
    assert.match(command.enablement, /\bisWorkspaceTrusted\b/)
    // Calling through the API also exercises the guard behind the menu.
    writeFileSync(join(root, 'command'), id)
    const result = commands.executeCommand(id)
    await until(id + ' trust warning', () => existsSync(join(root, id)))
    await commands.executeCommand('notifications.clearAll')
    await result
    restricted()
    log('Blocked ' + id)
  }
  restricted()
}

exports.activate = function () {
  const root = dirname(vscode.workspace.workspaceFolders[0].uri.fsPath)
  const log = line => appendFileSync(join(root, 'probe.log'), line + '\n')
  log('Desktop probe started')
  exercise(root, log).then(
    () => writeFileSync(join(root, 'passed'), 'ok'),
    error => writeFileSync(join(root, 'failed'), String(error.stack ?? error)),
  )
}
