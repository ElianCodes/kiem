// Run from the checkout after packing both workspaces into .kiem/artifacts.
// No workspace imports. First install core alone, then migrate the same site.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const folder = resolve(process.argv[2] ?? '.kiem/artifacts')
const cwd = mkdtempSync(join(tmpdir(), 'kiem-markdown-smoke-'))
const write = (file, value) => writeFileSync(join(cwd, file), value)
const read = file => readFileSync(join(cwd, file), 'utf8')
function install(markdown) {
  const tarball = name => pathToFileURL(join(folder, 'kiemlabs-' + name + '-' + version + '.tgz')).href
  const devDependencies = { kiem: tarball('kiem'), ...(markdown && { '@kiemlabs/markdown': tarball('markdown') }) }
  write('package.json', JSON.stringify({ private: true, type: 'module', devDependencies }))
  execFileSync('npm', ['install', '--no-fund', '--no-audit', '--ignore-scripts', '--prefer-offline'], { cwd, timeout: 120000 })
}
function kiem(command, status = 0) {
  const result = spawnSync(process.execPath, ['node_modules/kiem/bin/kiem.mjs', command, '--json'], {
    cwd, encoding: 'utf8', timeout: 20000,
  })
  assert.equal(result.status, status, result.stdout + result.stderr)
  return JSON.parse(result.stdout)
}

try {
  mkdirSync(join(cwd, 'src/pages'), { recursive: true })
  install(false)
  const tree = Object.keys(JSON.parse(read('package-lock.json')).packages)
  assert.ok(!tree.some(path => /node_modules\/(marked|@kiemlabs\/markdown)$/.test(path)))
  write('src/pages/index.kiem', '<h1>Before</h1>')
  kiem('build')
  const before = read('dist/client/index.html')
  write('kiem.config.json', '{"markdown":true}')
  const [diagnostic] = kiem('build', 1).diagnostics
  assert.equal(diagnostic.code, 'MISSING_INTEGRATION')
  assert.equal(diagnostic.file, 'kiem.config.json')
  assert.equal(read('dist/client/index.html'), before)
  install(true)
  assert.ok(existsSync(join(cwd, 'node_modules/@kiemlabs/markdown/index.mjs')))
  write('src/pages/notes.md', '# Notes\n\nLiteral {{ title }} and **strong** text.')
  write('src/pages/index.kiem', '<article data-markdown="post" />')
  write('src/pages/index.page.ts', `export function load({ markdown }) {
    const [heading] = markdown.blocks('# Timetable')
    return { post: markdown('**' + heading.text + '**') }
  }`)
  kiem('check')
  const { routes } = kiem('build')
  assert.deepEqual(routes.map(route => route.path).sort(), ['/', '/notes'])
  assert.ok(routes.every(route => route.jsBytes === 0 && !route.unmeasuredScripts))
  assert.match(read('dist/client/index.html'), /<strong>Timetable<\/strong>/)
  assert.match(read('dist/client/notes/index.html'), /Literal &#123;&#123; title }} and <strong>strong<\/strong>/)
  console.log('PASS plain install, missing package recovery, legacy flag, pages, blocks, fragments and zero JS')
} finally {
  rmSync(cwd, { force: true, recursive: true })
}
