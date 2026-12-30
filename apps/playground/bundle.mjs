import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'
import { alpha9, alpha10, currentBuild, previousBuild } from './browser/builds.js'

// Keep the replay packages and their CLI binaries outside the project workspace.
const releases = [
  [currentBuild, resolve('replay/node_modules/kiem-replay-12')],
  [previousBuild, resolve('replay/node_modules/kiem-replay-11')],
  [alpha10, resolve('replay/node_modules/kiem-replay-10')],
  [alpha9, resolve('replay/node_modules/kiem-replay-9')],
]
const parser = resolve('replay/node_modules/parse5')
const parserPackage = JSON.parse(readFileSync(parser + '/package.json', 'utf8'))
for (const [build, path] of releases) {
  const pkg = JSON.parse(readFileSync(path + '/package.json', 'utf8'))
  if (pkg.name !== '@kiemlabs/kiem' || pkg.version !== build.version)
    throw new Error('Expected the pinned Kiem release ' + build.version)
  if (pkg.dependencies.parse5 !== parserPackage.version)
    throw new Error('Expected the matching HTML parser for Kiem ' + build.version)
}
const [current, previous, ten, earlier] = releases.map(([, path]) => path + '/lib/')
// Only alpha.10 and alpha.11 share a compiler. All four builds share Motion and the runtime.
const common = ['client.js', 'diagnostic.js', 'compiler-state.js']
for (const file of [...common, ...readdirSync(current).filter(name => /^motion.*\.js$/.test(name))]) {
  const source = readFileSync(current + file)
  if (![previous, ten, earlier].every(path => source.equals(readFileSync(path + file))))
    throw new Error('Separate replay implementations required for ' + file)
}

// Everything here belongs to the playground build, including the browser compiler.
async function bundle(input, define = {}, alias = {}) {
  const result = await build({
    configFile: false, publicDir: false, envDir: false, logLevel: 'error', define, resolve: { alias },
    build: {
      target: 'es2022', write: false, modulePreload: false, minify: 'oxc',
      rolldownOptions: { input, output: { format: 'iife', codeSplitting: false } },
    },
  })
  const [{ output }] = Array.isArray(result) ? result : [result]
  if (output.length !== 1 || output[0].type !== 'chunk' || output[0].imports.length)
    throw new Error('Expected one standalone script for ' + input)
  return output[0].code
}

// Compare complete emitted programs so a change in a transitive import also
// requires a separate implementation. Preserve each release's identity in links.
const worker = (legacy, shared = current) => bundle('browser/worker.js', {}, {
  parse5: resolve(parser, parserPackage.module),
  'replay/current': current + 'template.js',
  'replay/alpha11': legacy + 'template.js',
  'replay/alpha9': earlier + 'template.js',
  'replay/motion': shared + 'motion.js',
  ...Object.fromEntries(common.map(file => ['./' + file, shared + file])),
})
const client = path => bundle('browser/client.js', {}, { 'kiem/client': path + 'client.js' })
const compiler = await worker(previous)
if (compiler !== await worker(ten))
  throw new Error('Separate replay compilers required for ' + alpha10.version)
const runtime = await client(current)
for (const path of [previous, ten, earlier]) {
  if (compiler !== await worker(previous, path)) throw new Error('Separate replay helpers required for ' + path)
  if (runtime !== await client(path)) throw new Error('Separate preview runtime required for ' + path)
}
const script = await bundle('browser/main.js', {
  __COMPILER__: JSON.stringify(compiler),
  __CLIENT__: JSON.stringify(runtime),
})
writeFileSync('public/play.js', script)
for (const file of ['style.css', 'kiem.svg', 'mark.svg'])
  copyFileSync('../../starter/public/' + file, 'public/' + file)
const notices = ['parse5', 'entities', 'fflate'].map(dep =>
  dep + '\n' + readFileSync('../../node_modules/' + dep + '/LICENSE', 'utf8'))
writeFileSync('public/ThirdPartyNotices.txt', notices.join('\n\n'))
console.log('Playground JS ' + Buffer.byteLength(script) + ' B, including compiler and isolated preview runtime.')
