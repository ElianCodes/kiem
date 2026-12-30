// Fixed, trusted test fixture only. No project discovery, plugin or loader execution.
import ts from 'typescript'
import { compile } from '../../lib/template.js'

export function declarations(file) {
  const program = ts.createProgram([file], {
    strict: true, noEmit: true, noResolve: true, types: [], lib: ['lib.es5.d.ts'], skipLibCheck: true,
  })
  const checker = program.getTypeChecker()
  const types = new Map()
  for (const node of program.getSourceFile(file).statements) {
    if (ts.isTypeAliasDeclaration(node)) types.set(node.name.text, checker.getTypeAtLocation(node))
    if (ts.isFunctionDeclaration(node) && node.name.text === 'load')
      types.set('page', checker.getReturnTypeOfSignature(checker.getSignatureFromDeclaration(node)))
  }
  return { checker, types, errors: ts.getPreEmitDiagnostics(program) }
}

// Compare a read inventory with a declaration for the same template. The
// small type vocabulary is deliberate: flat records, arrays and primitives.
export function study(file, source, model) {
  const kind = file.startsWith('src/pages/') ? 'page' : file.startsWith('src/layouts/') ? 'layout' : 'component'
  const name = file.split('/').at(-1).slice(0, -5)
  const template = compile(source, file, { kind, layouts: new Set(['Metadata']), preserve: () => true })
  const { checker, types } = model ?? {}
  const findings = []
  const reads = new Set()
  const candidates = new Map()
  const known = type => type && !(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never))
  const fields = type => type.getProperties().map(p => p.name)
  function report({ line, column }, text, message) {
    findings.push({ file, line, column, endColumn: column + text.length, message })
  }

  function read(expr, aliases, probe = false) {
    const keys = expr.path.split('.')
    if (keys[0] === 'props' && keys[1] && !aliases.has('props')) reads.add(keys[1])
    let type = kind === 'page' ? types?.get('page') : undefined
    let index = 0
    if (aliases.has(keys[0])) {
      type = aliases.get(keys[0])
      index++
    } else if (keys[0] === 'props' && kind !== 'page') {
      type = types?.get(name)
      index++
    }
    for (; index < keys.length; index++) {
      if (!known(type) || type.isUnion() || type.getStringIndexType()) return
      candidates.set(keys.slice(0, index).join('.'), fields(type))
      const property = type.getProperty(keys[index])
      if (!property) {
        // data-if deliberately tolerates an absent last key.
        if (!expr.decoded && !(probe && index === keys.length - 1))
          report(expr, expr.path, 'Unknown field ' + keys[index])
        return
      }
      type = checker.getTypeOfSymbol(property)
    }
    return known(type) ? type : undefined
  }

  function walk(parts, scope) {
    for (const node of parts) {
      if (typeof node === 'string') continue
      if ('path' in node) { read(node, scope); continue }
      const locals = new Map(scope)
      if (node.each) {
        const collection = read(node.each, scope)
        const array = collection && checker.isArrayType(collection)
        if (collection && !array && !node.each.decoded) report(node.each, node.each.path, 'Expected array')
        locals.set(node.each.alias, array ? collection.getNumberIndexType() : undefined)
      }
      if (node.when) read(node.when, locals, true)
      if (node.text) read(node.text, locals)
      const target = node.component && types?.get(node.tag)
      if (target) candidates.set('<' + node.tag, fields(target))
      for (const attr of node.attrs) {
        // A bound value wins over a literal preview value, as in render().
        if (!attr.bind && node.attrs.some(a => a.bind && a.name.toLowerCase() === attr.name.toLowerCase())) continue
        const values = attr.value.map(p => typeof p === 'string' ? checker?.getStringType() : read(p, locals))
        if (!target) continue
        const actual = values.length === 1 ? values[0] : checker.getStringType()
        const prop = target.getProperty(attr.name)
        const key = (attr.bind ? 'data-bind-' : '') + attr.name
        if (!prop) report(attr.location, key, 'Unknown prop ' + attr.name)
        else if (actual && !checker.isTypeAssignableTo(actual, checker.getTypeOfSymbol(prop)))
          report(attr.location, key, 'Expected ' + checker.typeToString(checker.getTypeOfSymbol(prop)))
      }
      if (target) for (const prop of target.getProperties()) {
        if (!(prop.flags & ts.SymbolFlags.Optional) && !node.attrs.some(a => a.name === prop.name))
          report(node, node.tag, 'Missing prop ' + prop.name)
      }
      // Projected content keeps the caller's aliases, including named fills.
      walk(node.children, locals)
      for (const fill of node.fills ?? []) walk(fill.children, locals)
    }
  }
  walk(template.body, new Map())
  return { findings, reads: [...reads], candidates }
}
