import type { inspectFeatures } from './feature-packages.js'

type Inventory = ReturnType<typeof inspectFeatures>

export function describePackages({ providers }: Inventory) {
  return providers.map(pkg => {
    const name = 'name' in pkg ? pkg.name : pkg.feature
    const state = !pkg.installed ? 'missing' : !pkg.compatible ? 'incompatible'
      : pkg.source === 'package' && !pkg.declared ? 'undeclared' : pkg.source
    return [name + (pkg.version ? '@' + pkg.version : ''), pkg.enabled ? 'enabled' : 'off', state,
      'hint' in pkg && pkg.hint].filter(Boolean).join(' · ')
  }).join('\n')
}

export function describePlan(plan: Awaited<ReturnType<typeof import('./scaffold.js').manageFeatures>>) {
  const title = plan.blockers.length ? 'Blocked. No files changed.' : plan.dryRun ? 'Preview only. No files changed.' :
    plan.files.length ? 'Updated ' + plan.files.join(', ') : 'No changes.'
  const steps = plan.changes.map(({ feature, steps }) => feature + ' · ' + (steps.join(' ') || 'No changes.'))
  const blocked = plan.blockers.map(b => '  ' + b.file + (b.line ? ':' + b.line : '') + ' · ' + b.reason)
  return [title, ...steps, ...blocked].join('\n')
}
