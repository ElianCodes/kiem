import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { git, root } from './index.mjs'
import releases from './releases.json' with { type: 'json' }

// Read syntax only. No imports, project loaders, diagnostic messages or values
// from a user's application enter this catalog.
export function scan(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const rows = []
  function add(node, phases, prefix = '') {
    if (ts.isConditionalExpression(node)) {
      add(node.whenTrue, phases, prefix)
      add(node.whenFalse, phases, prefix)
      return
    }
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1
    if (!ts.isStringLiteral(node) || !/^[A-Z][A-Z_0-9]*$/.test(node.text) || !phases)
      throw Error('Review diagnostic emitter at ' + file + ':' + line)
    for (const phase of phases.split(' ')) rows.push({ code: prefix + node.text, phase, line })
  }
  function emitter(args) {
    const [code, phase] = args
    // Wrappers forward codes selected at the call sites below.
    if (file === 'src/redirects.ts' && code.left?.text === 'REDIRECT_') return
    if (file === 'src/emit-adapters.ts' && code.getText(tree) === 'spec.code') return
    if (['src/cli.ts', 'src/oxc.ts'].includes(file) && code.text === 'code') return
    if (file === 'src/reporter.ts' && ts.isBinaryExpression(code)) add(code.right, 'build')
    else if (phase.text === 'phase' && file === 'src/template.ts') add(code, 'parse validate')
    else if (phase.text === 'phase' && file === 'src/oxc.ts') add(code, 'format')
    else add(code, ts.isStringLiteral(phase) && phase.text)
  }
  function visit(node) {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = node.expression.text
      const args = node.arguments
      if (name === 'issue') emitter(args)
      else if (name === 'contextualize') emitter(args.slice(1))
      else if (name === 'CliError') add(args[0], 'cli')
      else if (name === 'StateError' && args[0].text !== 'code') add(args[0], 'client')
      else if (file === 'src/client.ts' && name === 'readJSON') add(args[2], 'client')
      else if (file === 'src/redirects.ts' && name === 'fail') add(args[0], 'config', 'REDIRECT_')
      else if (file === 'src/oxc.ts' && name === 'failure') add(args[0], 'format lint')
      else if (file === 'src/lint.ts' && name === 'warn' && args[3].text !== 'code') add(args[3], 'lint')
      else if (file === 'src/seo.ts' && ['warn', 'duplicates', 'warning'].includes(name)) {
        const code = args[{ warn: 0, duplicates: 1, warning: 2 }[name]]
        if (code.text !== 'code') add(code, 'check')
      }
    }
    if (ts.isPropertyAssignment(node) && node.name.text === 'code') {
      const code = node.initializer
      const phase = node.parent.properties.find(p => p.name?.text === 'phase')?.initializer?.text
      if (file.startsWith('packages/')) add(code, 'build')
      else if (file === 'src/lint.ts' && code.text === 'IMPLICIT_FORM_SUBMIT') add(code, 'check lint')
      else if (file === 'src/oxc.ts' && code.left?.text === 'OXLINT_') {
        // External rule IDs are open-ended. Only the fallback is owned by Kiem.
        const line = tree.getLineAndCharacterOfPosition(code.getStart(tree)).line + 1
        rows.push({ code: 'OXLINT_PARSE_ERROR', phase: 'lint', line })
      } else if (ts.isStringLiteral(code)) add(code, phase ?? (file === 'src/cli.ts' && 'cli'))
    }
    if (file === 'src/reporter.ts') {
      if (ts.isVariableDeclaration(node) && node.name.text === 'systemErrors')
        for (const item of node.initializer.properties) add(item.initializer.elements[0], 'server')
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          node.left.getText(tree) === 'd.code')
        add(node.right, node.right.text === 'MODULE_SYNTAX' ? 'parse' : 'build loader')
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return rows
}

const isSource = file => /^(?:src\/.+\.ts|packages\/[^/]+\/index\.mjs)$/.test(file)

// Use the first definition in path and source order for each phase. Reuse
// unchanged blobs across releases, but never borrow an absent code from main.
export function registry(indexes) {
  const cache = new Map()
  const catalog = {}
  for (const { version, revision } of indexes) {
    const codes = catalog[version] = {}
    const files = revision ? git('ls-tree', '-r', revision, '--', 'src', 'packages').trimEnd().split('\n')
      : git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'src', 'packages').trimEnd().split('\n')
    for (const record of files) {
      const [header, file] = revision ? record.split('\t') : ['', record]
      if (!isSource(file)) continue
      const sha = header.split(' ')[2]
      if (!revision && !lstatSync(root + file, { throwIfNoEntry: false })?.isFile()) continue
      const key = file + ':' + sha
      if (!cache.has(key)) cache.set(key, scan(file, sha ? git('cat-file', 'blob', sha) : readFileSync(root + file, 'utf8')))
      for (const { code, phase, line } of cache.get(key))
        (codes[code] ??= {})[phase] ??= { file, line }
    }
  }
  return catalog
}

const remedies = {
  INVALID_SHOW: 'troubleshooting/#property',
  MISSING_STATE: 'state/#scope',
  UNKNOWN_PROPERTY: 'diagnostics/#scope',
  UNKNOWN_STATE_KEY: 'troubleshooting/#property',
}

export function reference(catalog) {
  const versions = Object.entries(catalog)
  const rows = [
    '# Diagnostic codes',
    'Look up a code from `kiem check --json` or the browser. Choose the reported phase when a code has several meanings. For example, [INVALID_COMPONENT_NAME](#invalid_component_name) can come from scaffolding or project discovery.',
    'Each heading covers `main`. Phase links open the framework source. **Remedy** links lead to guidance for the four codes with worked examples in Docs MCP. **Registered** codes have source locations only. A code missing from the selected version is **unknown**. Check the exact release before applying a fix.',
    'For exact file and line links, use `explain_error` with the code, version and phase. CLI summaries such as `CONSTRAINT`, `LINT_WARNINGS` and `SEO_WARNINGS` use the `cli` category. Read `diagnostics[]` for the individual failures. Oxlint supplies its own rule names at runtime. Only Kiem’s fallback `OXLINT_PARSE_ERROR` is listed.',
    ['| Version | Codes | Code and phase pairs |', '| --- | ---: | ---: |',
      ...versions.map(([version, codes]) => {
        const pairs = Object.values(codes).reduce((sum, phases) => sum + Object.keys(phases).length, 0)
        return '| ' + version + ' | ' + Object.keys(codes).length + ' | ' + pairs + ' |'
      })].join('\n'),
    'The original alpha.4 directory found 4 of the 83 distinct literal first arguments to `issue`. The inventory also follows conditional codes, CLI summaries, browser state checks, warnings and adapters. Regenerate after `npm run build` with `node scripts/docs/diagnostics.mjs --write` in a checkout with all release tags.',
  ]
  for (const code of Object.keys(catalog.main).sort()) {
    const phases = catalog.main[code]
    const links = Object.keys(phases).sort().map(key => '[' + key + '](../' + phases[key].file + ')')
    const status = remedies[code] ? '[Remedy](https://kiem.build/docs/' + remedies[code] + ')' : 'Registered'
    rows.push('## ' + code, [status, ...links].join(' · '))
  }
  return rows.join('\n\n') + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const versions = Object.entries(releases).map(([version, { revision }]) => ({ version, revision }))
  const output = reference(registry([...versions, { version: 'main' }]))
  const path = root + 'docs/diagnostic-codes.md'
  if (process.argv[2] === '--write') writeFileSync(path, output)
  else if (readFileSync(path, 'utf8') !== output) throw Error('Diagnostic inventory changed. Run node scripts/docs/diagnostics.mjs --write')
}
