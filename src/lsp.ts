import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { analyzeDocument, componentFiles, templateBindings } from './editor.js'
import { bindingReference, completions, definition, hover, stateReference } from './editor-features.js'
import { bindingType, rootFields } from './content-bindings.js'
import { loaderDefinition } from './loader-navigation.js'
import { formatDocument } from './format.js'
import { readConfig } from './scaffold.js'
import { receive, send } from './rpc.js'
import { DiagnosticError, type Diagnostic } from './diagnostic.js'

interface Position { line: number; character: number }
interface Range { start: Position; end: Position }
interface Document { root: string; uri: string; file: string; text: string; version: number }

// Read the nearest project's saved JSON on demand so config edits take effect
// without restarting the server. An unfinished config keeps normal HTML help.
function motionEnabled(root: string) {
  try { return readConfig(root, { inspectOnly: true }).experimental?.motion === true }
  catch { return false }
}

function pathFor(uri?: string): string | undefined {
  if (!uri?.startsWith('file:')) return
  try { return fileURLToPath(uri) } catch { return }
}

function inside(root: string, file: string) {
  const name = relative(root, file)
  return name !== '..' && !name.startsWith('..' + sep) && !isAbsolute(name)
}

// A monorepo may contain multiple independent Kiem projects. Restrict
// discovery to the workspace containing the document and its nearest src/.
function project(roots: string[], uri: string) {
  const path = pathFor(uri)
  if (!path || !path.endsWith('.kiem')) return
  const base = roots.find(root => inside(root, path))
  if (!base) return
  const parts = relative(base, path).split(sep)
  const src = parts.lastIndexOf('src')
  const root = src > 0 ? join(base, ...parts.slice(0, src)) : base
  return { root, file: relative(root, path).split(sep).join('/') }
}

function offset(text: string, pos: Position) {
  if (!Number.isSafeInteger(pos.line) || pos.line < 0 || !Number.isSafeInteger(pos.character) || pos.character < 0)
    throw new Error('Expected a non-negative line and character')
  const newline = /\r\n?|\n/g
  let start = 0
  for (let line = 0; line < pos.line; line++) {
    if (!newline.exec(text)) return text.length
    start = newline.lastIndex
  }
  return Math.min(start + pos.character, newline.exec(text)?.index ?? text.length)
}

function documentRange(text: string): Range {
  let line = 0
  let start = 0
  for (const match of text.matchAll(/\r\n?|\n/g)) {
    line++
    start = match.index + match[0].length
  }
  return { start: { line: 0, character: 0 }, end: { line, character: text.length - start } }
}

function range(d: Partial<Diagnostic>): Range {
  const line = (d.line ?? 1) - 1
  const character = (d.column ?? 1) - 1
  return {
    start: { line, character },
    end: { line: d.endLine ? d.endLine - 1 : line, character: d.endColumn ? d.endColumn - 1 : character + 1 },
  }
}

export function editorDiagnostic(root: string, d: Diagnostic) {
  return {
    code: d.code, severity: d.severity === 'error' ? 1 : 2, source: 'kiem', range: range(d),
    message: [d.message, d.hint].filter(Boolean).join('\n'),
    relatedInformation: d.related?.map(note => ({
      location: { uri: pathToFileURL(join(root, note.file)).href, range: range(note) },
      message: note.message,
    })),
    data: { ...d, origin: d.origin ?? 'source' },
  }
}

function span(text: string, start: number, end: number): Range {
  const pos = (at: number) => documentRange(text.slice(0, at)).end
  return { start: pos(start), end: pos(end) }
}

function navigation(doc: Document, at: number, components: Map<string, string>) {
  const { text, root } = doc
  const uri = (file: string) => pathToFileURL(join(root, file)).href
  const component = definition(text, at, components)
  if (component) {
    const start = at - text.slice(0, at).match(/[\w$]*$/)![0].length
    const end = at + text.slice(at).match(/^[\w$]*/)![0].length
    const link = { uri: uri(component), range: range({}), label: component }
    return { origin: span(text, start, end), links: [link], title: '**Kiem ' +
      (component.startsWith('src/layouts/') ? 'layout' : 'component') + ' `<' + text.slice(start, end) + '>`**' }
  }
  const state = stateReference(text, at)
  if (state?.declaration) {
    const { declaration, key, title } = state
    const target = span(text, declaration.start, declaration.end)
    return { origin: span(text, state.start, state.end), title,
      links: [{ uri: doc.uri, range: target, label: 'data-state · ' + key }] }
  }
  const ref = bindingReference(text, at)
  if (!ref) return
  const { declaration: loop } = ref
  const links: { uri: string; range: Range; label: string }[] = []
  const local = loop && loop.start !== ref.start ? {
    uri: doc.uri, range: span(text, loop.start, loop.end), label: 'data-each · ' + loop.name + ' of ' + loop.collection,
  } : undefined
  const item = ref.path.at(-1) === '[]'
  if (local && item) links.push(local)
  const model = templateBindings(root, doc.file)
  const type = model && bindingType(rootFields(model), ref.path)
  if (model && type) {
    if (local && !item) links.push(local)
    links.push({ uri: uri('kiem.config.json'), range: range({}), label: model.owner + ' · ' + model.source })
    return { origin: span(text, ref.start, ref.end), links,
      title: '`' + ref.label + '` · `' + type + '` · ' + model.owner + ' · static' }
  }
  const source = loaderDefinition(root, doc.file, ref.path)
  if (source) links.push({
    uri: uri(source.file), range: span(source.text, source.start, source.end), label: source.file,
  })
  if (local && !item) links.push(local)
  if (!links.length) return
  const title = '`' + ref.label + '`' + (loop ? '\n\n' + (item ? 'Current data-each item from ' : 'Field on an item from ') + '`' + loop.collection + '`' : '\n\nPage data')
  return { origin: span(text, ref.start, ref.end), links, title }
}

function linkMarkdown({ uri, range, label }: { uri: string; range: Range; label: string }) {
  // Plain file links also work in untrusted workspaces. Never trust a command URI.
  const path = uri.replaceAll('(', '%28').replaceAll(')', '%29')
  const line = range.start.line + 1
  const safe = label.replace(/([\\\[\]`*_<>])/g, '\\$1')
  return '[' + safe + ':' + line + '](' + path + '#L' + line + ',' + (range.start.character + 1) + ')'
}

export function runLanguageServer(fallback = process.cwd()) {
  let roots = [resolve(fallback)]
  let definitionLinks = false
  let initialized = false
  let shutdown = false
  const documents = new Map<string, Document>()
  const write = (packet: object) => send(process.stdout, packet)
  const error = (id: unknown, code: number, message: string) => write({ id, error: { code, message } })

  function sources(root: string) {
    const files = new Map<string, string>()
    for (const doc of documents.values()) if (doc.root === root) files.set(doc.file, doc.text)
    return files
  }

  function analyze(doc: Document) {
    return analyzeDocument(doc.root, doc.file, doc.text, sources(doc.root), motionEnabled(doc.root))
  }

  function publish(doc: Document) {
    write({ method: 'textDocument/publishDiagnostics', params: {
      uri: doc.uri, version: doc.version, diagnostics: analyze(doc).map(d => editorDiagnostic(doc.root, d)),
    } })
  }

  function refresh(only?: string) {
    for (const doc of documents.values()) if (!only || doc.root === only) publish(doc)
  }

  function dispatch(method: string, params: any) {
    if (method === 'initialize') {
      const folders: string[] = (params.workspaceFolders ?? []).map((folder: { uri: string }) => pathFor(folder.uri)).filter(Boolean)
      const root = pathFor(params.rootUri) ?? params.rootPath
      if (folders.length) roots = folders.sort((a, b) => b.length - a.length)
      else if (root) roots = [resolve(root)]
      definitionLinks = !!params.capabilities?.textDocument?.definition?.linkSupport
      initialized = true
      return {
        serverInfo: { name: 'Kiem' },
        capabilities: {
          positionEncoding: 'utf-16',
          textDocumentSync: { openClose: true, change: 1, save: { includeText: false } },
          completionProvider: { triggerCharacters: ['<', '/', '-', '{', '.', '"', "'", '!', '>', '=', ' '] },
          definitionProvider: true, hoverProvider: true, documentFormattingProvider: true,
          codeActionProvider: { codeActionKinds: ['quickfix'] },
        },
      }
    }
    if (method === 'shutdown') { shutdown = true; return null }
    if (method === 'workspace/didChangeWatchedFiles') return refresh()
    const file = params.textDocument
    if (!file) return
    const uri = file.uri
    if (method === 'textDocument/didOpen') {
      const context = project(roots, uri)
      if (!context || typeof file.text !== 'string' || !Number.isSafeInteger(file.version)) return
      const doc = { ...context, uri, text: file.text, version: file.version }
      documents.set(uri, doc)
      return refresh(doc.root)
    }
    const doc = documents.get(uri)
    if (!doc) return null
    if (method === 'textDocument/didClose') {
      documents.delete(uri)
      write({ method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [] } })
      return refresh(doc.root)
    }
    if (method === 'textDocument/didChange') {
      if (!Number.isSafeInteger(file.version) || file.version <= doc.version) return
      const change = params.contentChanges?.at(-1)
      if (typeof change?.text !== 'string' || change.range) return // full sync negotiated at initialize
      doc.text = change.text
      doc.version = file.version
      if (/^src\/(components|layouts)\//.test(doc.file)) return refresh(doc.root)
      return publish(doc)
    }
    if (method === 'textDocument/didSave') return refresh(doc.root)
    // The extension includes the buffer version with requests. Never return
    // edits for an older snapshot, even after a rapid close and reopen.
    if (file.version !== undefined && file.version !== doc.version) return null
    if (method === 'textDocument/formatting') {
      try {
        const newText = formatDocument(doc.text, params.options, doc.file)
        return newText === doc.text ? [] : [{ range: documentRange(doc.text), newText }]
      } catch (reason) {
        // A save can happen mid-edit. Leave the buffer intact and let the
        // published diagnostic point at the syntax error.
        if (reason instanceof DiagnosticError) return []
        throw reason
      }
    }
    if (method === 'textDocument/codeAction') {
      if (params.context?.only && !params.context.only.includes('quickfix')) return []
      const from = offset(doc.text, params.range.start)
      const to = offset(doc.text, params.range.end)
      return analyze(doc).flatMap(d => {
        if (!d.edit || d.origin === 'generated' || d.file !== doc.file) return []
        const target = range(d)
        const start = offset(doc.text, target.start)
        const end = offset(doc.text, target.end)
        if (start > to || end < from || doc.text.slice(start, end) !== d.edit.before) return []
        return [{
          title: `Replace ${d.edit.before} with ${d.edit.after}`, kind: 'quickfix', isPreferred: true,
          diagnostics: [editorDiagnostic(doc.root, d)],
          edit: { changes: { [uri]: [{ range: target, newText: d.edit.after }] } },
        }]
      })
    }
    if (!params.position) return
    const at = offset(doc.text, params.position)
    const components = componentFiles(doc.root, sources(doc.root))
    if (method === 'textDocument/hover' || method === 'textDocument/definition') {
      const nav = navigation(doc, at, components)
      if (method === 'textDocument/definition') {
        if (!nav) return null
        const { uri, range } = nav.links[0]
        if (definitionLinks) return [{ originSelectionRange: nav.origin, targetUri: uri, targetRange: range, targetSelectionRange: range }]
        return { uri, range }
      }
      const value = nav ? nav.title + '\n\n' + nav.links.map(linkMarkdown).join('  \n')
        : hover(doc.text, at, components, motionEnabled(doc.root))
      return value ? { contents: { kind: 'markdown', value }, range: nav?.origin } : null
    }
    if (method === 'textDocument/completion') {
      const items = completions(doc.text, at, components, motionEnabled(doc.root), templateBindings(doc.root, doc.file))
      if (!items.length) return []
      const pos: Position = params.position
      // All items in an operator list replace only the operator, including
      // when the caret is in the middle of a compact expression like count>=2.
      const token = items[0].kind === 24 ? /[<>=!]/ : /[\w$-]/
      let first = at, last = at
      while (first > 0 && token.test(doc.text[first - 1])) first--
      while (last < doc.text.length && token.test(doc.text[last])) last++
      const start = { ...pos, character: pos.character - (at - first) }
      const end = { ...pos, character: pos.character + (last - at) }
      return items.map(item => ({
        ...item, textEdit: { range: { start, end }, newText: item.insertText ?? item.label },
      }))
    }
  }

  receive(process.stdin, packet => {
    const { id, method, params = {} } = packet ?? {}
    if (typeof method !== 'string' || packet.jsonrpc !== '2.0') return error(id ?? null, -32600, 'Invalid request')
    if (method === 'exit' && id === undefined) process.exit(shutdown ? 0 : 1)
    if (!initialized && method !== 'initialize') {
      if (id !== undefined) error(id, -32002, 'Initialize Kiem first')
      return
    }
    if (id === undefined && (method === 'initialize' || method === 'shutdown')) return
    if (shutdown || (initialized && method === 'initialize')) {
      if (id !== undefined) error(id, -32600, 'Invalid server lifecycle')
      return
    }
    try {
      const result = dispatch(method, params)
      if (id !== undefined) {
        if (result === undefined) error(id, -32601, 'Unsupported method ' + method)
        else write({ id, result })
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Invalid parameters'
      if (id !== undefined) error(id, -32602, message)
      else write({ method: 'window/logMessage', params: { type: 1, message } })
    }
  }, fatal => {
    if (fatal) process.exit(1)
    error(null, -32700, 'Invalid JSON')
  })
}
