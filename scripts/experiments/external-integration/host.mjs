// Fixed local fixtures only. The caller chooses both the package and its public URL.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const version = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url))).version

export async function plan(root, selection, existing = new Map()) {
  const owners = new Map(existing)
  const pending = []
  const assets = []
  // Validate the entire selection before importing even the first package.
  for (const name of Object.keys(selection).sort()) {
    const source = join(root, 'node_modules', name)
    const file = 'node_modules/' + name + '/package.json'
    let pkg
    try { pkg = JSON.parse(readFileSync(join(source, 'package.json'))) }
    catch { /* Missing or unreadable metadata cannot establish compatibility. */ }
    if (pkg?.name !== name || pkg.peerDependencies?.['@kiemlabs/kiem'] !== version) {
      return { diagnostic: {
        code: 'TRIAL_INCOMPATIBLE', severity: 'error', phase: 'config', file,
        message: 'Incompatible package ' + name, hint: 'Use a build for Kiem ' + version + '.',
      } }
    }
    const url = selection[name]
    if (owners.has(url)) {
      const first = owners.get(url)
      return { diagnostic: {
        code: 'TRIAL_CONFLICT', severity: 'error', phase: 'build', file,
        message: name + ' and ' + first + ' both own ' + url, hint: 'Choose a different stylesheet URL.',
      } }
    }
    owners.set(url, name)
    pending.push({ name, url })
  }
  const project = createRequire(join(root, 'package.json'))
  for (const { name, url } of pending) {
    try {
      const provider = await import(pathToFileURL(project.resolve(name)).href)
      const { stylesheet } = await provider.assets({ root })
      if (typeof stylesheet !== 'string') throw new TypeError('Expected CSS text')
      assets.push({ name, url, stylesheet })
    } catch (error) {
      const diagnostic = error?.diagnostic ?? {
        code: 'TRIAL_FAILURE', severity: 'error', phase: 'build',
        message: 'Stylesheet generation failed.', hint: 'Check the package and its input files.',
      }
      return { diagnostic: { ...diagnostic, message: name + ': ' + diagnostic.message } }
    }
  }
  return { assets }
}
