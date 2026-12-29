import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type ts from 'typescript'
import { routePattern } from './route-files.js'

export const quote = (arg: string) => /^[\w./-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", "'\\''") + "'"
export const rootFlag = (root?: string) => root ? ' --root ' + quote(root) : ''
export const traceServer = (route: string, root?: string) => 'kiem why ' + quote(route) + ' --server' + rootFlag(root)
export const serverOutput = (root?: string) => 'Build the server bundle with kiem build' + rootFlag(root) + '. Publishing dist/client alone omits the handler.'

// Doctor can inspect declarations but must never resolve imports or run a loader.
// Keep indeterminate exports visible without requiring an adapter on speculation.
function pageExports(tsc: typeof ts, file: string, text: string) {
  const parse = (input: string) => tsc.createSourceFile(file, input, tsc.ScriptTarget.Latest)
  let source = parse(text)
  // A local export list can name a type, a value, or both. TypeScript's
  // single-file emit drops type-only names without following imports.
  if (file.endsWith('.ts') && source.statements.some(stmt =>
    tsc.isExportDeclaration(stmt) && !stmt.moduleSpecifier && !stmt.isTypeOnly)) {
    source = parse(tsc.transpileModule(text, {
      compilerOptions: { target: tsc.ScriptTarget.Latest, module: tsc.ModuleKind.ESNext },
    }).outputText)
  }
  const reasons = new Set<'POST' | 'request' | 'unknown'>()
  function check(name: string, value?: ts.Expression) {
    if (name === 'POST') reasons.add('POST')
    if (name !== 'render') return
    while (value && (tsc.isParenthesizedExpression(value) || tsc.isAsExpression(value) || tsc.isSatisfiesExpression(value)))
      value = value.expression
    if (!value || !tsc.isStringLiteralLike(value)) reasons.add('unknown')
    else if (value.text === 'request') reasons.add('request')
  }
  for (const stmt of source.statements) {
    if (tsc.isExportDeclaration(stmt) && !stmt.isTypeOnly) {
      if (!stmt.exportClause) reasons.add('unknown')
      else if (tsc.isNamedExports(stmt.exportClause))
        for (const item of stmt.exportClause.elements) if (!item.isTypeOnly) check(item.name.text)
    }
    if (!tsc.isFunctionDeclaration(stmt) && !tsc.isVariableStatement(stmt)) continue
    const modifiers = tsc.getModifiers(stmt)?.map(token => token.kind) ?? []
    if (!modifiers.includes(tsc.SyntaxKind.ExportKeyword) ||
        modifiers.includes(tsc.SyntaxKind.DefaultKeyword) || modifiers.includes(tsc.SyntaxKind.DeclareKeyword)) continue
    if (tsc.isFunctionDeclaration(stmt)) {
      if (stmt.body && stmt.name) check(stmt.name.text)
    } else for (const decl of stmt.declarationList.declarations) {
      if (tsc.isIdentifier(decl.name)) check(decl.name.text, decl.initializer)
      else reasons.add('unknown')
    }
  }
  return reasons
}

export async function inspectServer(root: string, pages: string[], endpoints: string[], sources: Set<string>, project?: string) {
  const requirements: Array<{ route: string; file: string; reason: 'API' | 'POST' | 'request' | 'unknown'; command: string }> = []
  const stem = (file: string) => file.slice(0, file.lastIndexOf('.'))
  for (const name of endpoints) {
    const route = routePattern(stem(name))
    requirements.push({ route, file: 'src/pages/' + name, reason: 'API', command: traceServer(route, project) })
  }
  for (const page of pages) {
    for (const ext of ['ts', 'js', 'mjs']) {
      const name = stem(page) + '.page.' + ext
      if (!sources.has(name)) continue
      const { default: ts } = await import('typescript')
      const file = 'src/pages/' + name
      const route = routePattern(stem(page))
      const reasons = pageExports(ts, file, readFileSync(join(root, file), 'utf8'))
      // Prerendered parameters expand to concrete paths only after paths() runs.
      const command = route.includes('[') && !reasons.has('request')
        ? 'kiem why --server' + rootFlag(project) : traceServer(route, project)
      for (const reason of reasons) requirements.push({ route, file, reason, command })
    }
  }
  return requirements
}
