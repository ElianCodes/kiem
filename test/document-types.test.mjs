import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import ts from 'typescript'

test('a plain Markdown import has usable types without Vite, Node or parser declarations', t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-document-types-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // Mirror the starter's npm alias in an isolated consumer with only the
  // declaration files needed for a document. Any host import must fail.
  for (const file of ['package.json', 'templates/documents.d.ts', 'lib/document-types.d.ts', 'lib/markup.d.ts']) {
    const target = join(root, 'node_modules/kiem', file)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(new URL('../' + file, import.meta.url), target)
  }
  const entry = join(root, 'index.mts')
  writeFileSync(entry, `/// <reference types="kiem/documents" />
import intro from './intro.md'
const title: string = intro.title
const html: string = intro.body.html
const line: number = intro.headings[0].line
const locale: string | null = intro.locale
// @ts-expect-error Custom metadata needs narrowing before use.
const year: number = intro.metadata.year
// @ts-expect-error Documents have a defined shape.
const typo = intro.titel
`)
  const program = ts.createProgram([entry], {
    strict: true, noEmit: true, types: [], lib: ['lib.es2022.d.ts'], skipDefaultLibCheck: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext,
  })
  const errors = ts.getPreEmitDiagnostics(program)
  assert.deepEqual(errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
})
