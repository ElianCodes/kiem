import { bindingDiagnostics, contentBindings } from './content-bindings.js'
import { readConfig } from './scaffold.js'
import { compileDocument } from './compiler.js'
import { motionAttributes, planMotion } from './motion.js'
import { lintTemplate } from './lint.js'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DiagnosticError, type Diagnostic, type Location } from './diagnostic.js'
import { unknownComponent, validate, type Template } from './template.js'

const directories = ['src/components', 'src/layouts']
const component = /^([A-Z]\w*)\.kiem$/

// A missing directory can contain a new, unsaved editor buffer. A symlink
// cannot be trusted as an index, even when the editor has a buffer under it.
function directory(path: string) {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    return !stat || stat.isDirectory()
  } catch {
    return false
  }
}

/** Scan just the two flat namespaces. No templates, loaders or configuration are read. */
export function componentFiles(root: string, openFiles: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const result = new Map<string, string>()
  if (!directory(root) || !directory(join(root, 'src'))) return result
  for (const dir of directories) {
    const path = join(root, dir)
    if (!directory(path)) continue
    const blocked = new Set<string>()
    const add = (name: string) => {
      const match = component.exec(name)
      if (match && !result.has(match[1])) result.set(match[1], dir + '/' + name)
    }
    try {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (entry.isFile()) add(entry.name)
        else blocked.add(entry.name)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') continue
    }
    for (const file of openFiles.keys()) {
      if (!file.startsWith(dir + '/')) continue
      const name = file.slice(dir.length + 1)
      if (!blocked.has(name)) add(name)
    }
  }
  return result
}

// During editing there is no loader data or enclosing slot scope. Restrict
// validation to literal bindings whose exact source the compiler can identify.
function stateError(text: string, template: Template, page: boolean) {
  if (!template.interactive || template.components.length || /<slot\b|\bdata-bind-data-state\b/i.test(text)) return
  // Other bindings can depend on a loader. A literal data-show still has a
  // known scope when, for example, the paragraph also shows {{ item.title }}.
  const mixed = /\{\{|\bdata-(?:bind-|each\b|if\b|text\b)/i.test(text)
  if (mixed && (!/\bdata-show\s*=/i.test(text) || /\bdata-state\s*=\s*(?:"[^"]*|'[^']*|[^\s"'>]*)\{\{/i.test(text))) return
  try {
    validate(text, template.file, { template, components: {} })
  } catch (error) {
    if (!(error instanceof DiagnosticError)) throw error
    const d = error.diagnostic
    if (mixed && d.code !== 'INVALID_SHOW' && d.code !== 'UNKNOWN_STATE_KEY') return
    if (d.origin !== 'generated' && (page || d.code !== 'MISSING_STATE')) return d
  }
}

// Inspect only directly referenced templates, lazily and once per caller.
// A loop alias named props hides the component scope for the entire element.
function conditions(template: Template) {
  const found = new Map<string, Location>()
  function visit(parts: Template['body']) {
    for (const node of parts) {
      if (typeof node === 'string' || !('tag' in node) || node.each?.alias === 'props') continue
      const expr = node.when
      const key = expr?.path.match(/^props\.([\w$]+)$/)?.[1]
      if (expr && key && !found.has(key))
        found.set(key, { file: template.file, line: expr.line, column: expr.column })
      visit(node.children)
      for (const fill of node.fills ?? []) visit(fill.children)
    }
  }
  visit(template.body)
  return found
}

export function templateBindings(root: string, file: string) {
  if (!file.startsWith('src/pages/')) return
  try {
    const config = readConfig(root, { inspectOnly: true })
    return contentBindings(config).templates.find(model => model.template === file)
  } catch {
    // Keep HTML editing available while the config is unfinished.
  }
}

/** Read template source and saved JSON only. Never execute a workspace module or call a page loader. */
export function analyzeDocument(
  root: string, file: string, text: string, openFiles: ReadonlyMap<string, string> = new Map(), motion = false,
): Diagnostic[] {
  const known = componentFiles(root, openFiles)
  const kind = file.startsWith('src/layouts/') ? 'layout'
    : file.startsWith('src/components/') ? 'component' : 'page'
  const layouts = new Set<string>()
  for (const [name, path] of known) if (path.startsWith('src/layouts/')) layouts.add(name)
  const names = [...layouts]
  let template: Template
  try {
    template = compileDocument({
      version: 1, source: text, file, kind, layouts: names, preserve: motion ? motionAttributes : undefined,
    })
    if (motion) planMotion([template])
  } catch (error) {
    if (error instanceof DiagnosticError) return [error.diagnostic]
    throw error
  }
  const diagnostics: Diagnostic[] = []
  for (const name of template.components) {
    if (known.has(name)) continue
    const candidates = new Map([...known].filter(([, path]) => path !== file))
    diagnostics.push(unknownComponent(template, name, candidates).diagnostic)
  }
  const model = templateBindings(root, file)
  if (model) diagnostics.push(...bindingDiagnostics(template, model))
  const state = stateError(text, template, kind === 'page')
  if (state) diagnostics.push(state)
  const cache = new Map<string, Map<string, Location>>()
  function condition(tag: string, prop: string) {
    const path = known.get(tag)
    if (!path) return
    if (!cache.has(path)) {
      cache.set(path, new Map())
      try {
        const source = openFiles.get(path) ?? readFileSync(join(root, path), 'utf8')
        const kind = layouts.has(tag) ? 'layout' : 'component'
        cache.set(path, conditions(compileDocument({ version: 1, source, file: path, kind, layouts: names })))
      } catch {
        // Missing or incomplete receiver. Its own diagnostics belong there.
      }
    }
    return cache.get(path)?.get(prop)
  }
  if (!diagnostics.length) diagnostics.push(...lintTemplate(text, file, condition))
  return diagnostics
}
