import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

// Read a single sibling as text. Never resolve imports, read tsconfig, or
// execute workspace code, including in an untrusted editor window.
function sibling(root: string, page: string) {
  if (!page.startsWith('src/pages/') || !page.endsWith('.kiem')) return
  const dirs = page.split('/').slice(0, -1)
  let dir = root
  for (const part of dirs) {
    if (!part || part === '..' || part === '.') return
    dir = join(dir, part)
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return
  }
  const matches = ['ts', 'js', 'mjs'].map(ext => page.slice(0, -5) + '.page.' + ext).filter(file => {
    const stat = lstatSync(join(root, file), { throwIfNoEntry: false })
    return stat?.isFile() && stat.size <= 1024 * 1024
  })
  if (matches.length === 1) return matches[0]
}

function unwrap(expr: ts.Expression) {
  while (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr))
    expr = expr.expression
  return expr
}

function loader(source: ts.SourceFile) {
  for (const stmt of source.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === 'load' && stmt.body)
      return { name: stmt.name, body: stmt.body }
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== 'load' || !decl.initializer) continue
      const value = unwrap(decl.initializer)
      if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return { name: decl.name, body: value.body }
    }
  }
}

function lookup(source: ts.SourceFile, path: string[]) {
  const fn = loader(source)
  if (!fn) return
  const variables = new Map<string, ts.Expression>()
  const body = fn.body
  const statements: readonly ts.Statement[] = ts.isBlock(body) ? body.statements : []
  for (const stmt of [...source.statements, ...statements]) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations)
      if (ts.isIdentifier(decl.name) && decl.initializer) variables.set(decl.name.text, decl.initializer)
  }
  let value: ts.Expression | undefined = ts.isBlock(body) ? statements.findLast(ts.isReturnStatement)?.expression : body
  let node: ts.Node = fn.name
  for (const part of path) {
    if (!value) break
    value = unwrap(value)
    if (ts.isIdentifier(value)) {
      const init: ts.Expression | undefined = variables.get(value.text)
      if (!init) break
      value = unwrap(init)
    }
    if (part === '[]') {
      if (!ts.isArrayLiteralExpression(value)) break
      value = value.elements[0]
      continue
    }
    if (!ts.isObjectLiteralExpression(value)) break
    const prop: ts.ObjectLiteralElementLike | undefined = value.properties.find(p =>
      p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === part)
    if (!prop || !(ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop))) break
    node = prop.name
    value = ts.isPropertyAssignment(prop) ? prop.initializer : prop.name
  }
  return node
}

export function loaderDefinition(root: string, page: string, path: string[]) {
  try {
    const file = sibling(root, page)
    if (!file) return
    const text = readFileSync(join(root, file), 'utf8')
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest)
    const node = lookup(source, path)
    if (node) return { file, text, start: node.getStart(source), end: node.getEnd() }
  } catch {
    // The file may have moved or been removed while the request was in flight.
  }
}
