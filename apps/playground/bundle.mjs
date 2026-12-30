import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { build } from 'vite'

// Everything here belongs to the playground build, including the browser compiler.
async function bundle(input, define = {}) {
  const result = await build({
    configFile: false, publicDir: false, envDir: false, logLevel: 'error', define,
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

const compiler = await bundle('browser/worker.js')
const runtime = await bundle('browser/client.js')
const script = await bundle('browser/main.js', {
  __KIEM_VERSION__: JSON.stringify(JSON.parse(readFileSync('../../package.json', 'utf8')).version),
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
