import { checkText } from './text.mjs'
const [origin, revision, version = 'main'] = process.argv.slice(2)
if (!origin || !revision) throw Error('Usage: node scripts/docs/smoke.mjs <origin> <revision> [version]')
for (const file of ['llms.txt', 'llms-full.txt']) {
  const response = await fetch(new URL('/' + file, origin), { signal: AbortSignal.timeout(10000) })
  const text = await response.text()
  checkText(response, text, revision, version)
  const expected = file === 'llms.txt' ? ['llms-full.txt', '/examples/'] : ['src/components/Counter.kiem', 'src/pages/signup.page.ts', 'data-on-click']
  if (!expected.every(s => text.includes(s)) || /@src\//.test(text)) throw Error('Incomplete ' + file)
  console.log('Verified ' + file + ' at ' + revision)
}
