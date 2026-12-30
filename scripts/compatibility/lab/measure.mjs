import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Load the installed archive in its own process for each side of the upgrade.
const root = process.cwd()
const installed = file => import(pathToFileURL(join(root, 'node_modules/kiem/lib', file)))
const { buildSite } = await installed('build.js')
const { createDevServer } = await installed('dev.js')
const times = { preparation: [], coreBuild: [], coreProcessCpu: [], editToResponse: [] }
const elapsed = start => +(performance.now() - start).toFixed(2)
for (let run = 0; run < 4; run++) {
  const start = performance.now()
  await import(pathToFileURL(join(root, 'prepare.mjs')).href + '?run=' + run)
  if (run) times.preparation.push(elapsed(start))
  const cpu = process.cpuUsage()
  const build = performance.now()
  await buildSite(root)
  if (run) {
    times.coreBuild.push(elapsed(build))
    const { user, system } = process.cpuUsage(cpu)
    times.coreProcessCpu.push((user + system) / 1000)
  }
}

const page = 'src/pages/contact.kiem'
const original = readFileSync(page, 'utf8')
const server = await createDevServer(root, 0)
try {
  await server.listen()
  const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/contact/'
  const read = async () => {
    const response = await fetch(url)
    assert.equal(response.status, 200)
    return response.text()
  }
  assert.match(await read(), /Check an address/)
  for (let run = 1; run <= 3; run++) {
    const marker = 'Revision ' + run
    const start = performance.now()
    writeFileSync(page, original.replace('Check an address', marker))
    while (!(await read()).includes(marker)) {
      assert.ok(elapsed(start) < 10000, 'Timed out waiting for the edited page')
    }
    times.editToResponse.push(elapsed(start))
  }
} finally {
  writeFileSync(page, original)
  await server.close()
}
writeFileSync('timings.json', JSON.stringify(times))
