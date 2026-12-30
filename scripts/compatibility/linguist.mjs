import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
const read = file => readFileSync(join(root, file), 'utf8')
const kiem = file => read('vendor/grammars/kiem/' + file)
const manifest = JSON.parse(kiem('packages/vscode/package.json'))
const spec = manifest.contributes.grammars.find(entry => entry.language === 'kiem')
const grammar = JSON.parse(kiem('packages/vscode/' + spec.path))
assert.equal(manifest.license, 'MIT')
assert.ok(kiem('LICENSE').startsWith('MIT License'))
assert.match(read('vendor/licenses/config.yml').split('reviewed:')[0], /^  - mit$/m)
assert.equal(spec.scopeName, 'text.html.kiem')
assert.equal(grammar.scopeName, spec.scopeName)
assert.ok(manifest.contributes.languages.some(lang => lang.id === 'kiem' && lang.extensions.includes('.kiem')))
assert.doesNotMatch(read('lib/linguist/languages.yml'), /^  - \.kiem$/m)
const dependencies = new Set()
function visit(value) {
  if (!value || typeof value !== 'object') return
  const ref = value.include
  if (typeof ref === 'string') {
    if (ref.startsWith('#')) assert.ok(Object.hasOwn(grammar.repository, ref.slice(1)), ref)
    else if (!ref.startsWith('$')) dependencies.add(ref.split('#')[0])
  }
  for (const child of Object.values(value)) visit(child)
}
visit(grammar)
assert.ok(dependencies.has('text.html.basic'))
for (const scope of dependencies) assert.ok(read('grammars.yml').split('\n').includes('- ' + scope), scope)
console.log(spec.scopeName, 'includes', [...dependencies].join(', '), '·', manifest.license)
