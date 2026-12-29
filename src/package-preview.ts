import { issue } from './diagnostic.js'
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

// Config flags alone cannot prove that a dependency can be safely removed.
// Leave dependency ownership and edits to the project until use is verified.
export function previewPackages(inventory: Inventory, command: 'update' | 'remove', features: string[]) {
  const changes = [...new Set(features)].map(feature => {
    const pkg = inventory.providers.find(p => p.feature === feature)
    if (!pkg) throw issue('UNKNOWN_FEATURE', 'cli', 'Unknown Kiem feature.', {
      hint: 'Use kiem list for the supported names.',
    })
    const key = feature === 'motion' ? 'experimental.motion' : feature
    const spec = 'name' in pkg ? pkg.name + '@' + pkg.requiredVersion : undefined
    const steps: string[] = []
    if (command === 'remove') {
      if (pkg.enabled) {
        steps.push('Check affected pages and rendered output before disabling ' + key + ' in kiem.config.json.')
        if (pkg.kind === 'adapter') steps.push('Review request routes, actions and redirects before switching hosts.')
      }
      if ('name' in pkg && pkg.declared)
        steps.push('Check shared use before removing ' + pkg.name + ' from package.json.')
    } else if (pkg.source === 'package' && (pkg.declared || pkg.enabled)) {
      if (!pkg.declared || !pkg.compatible) steps.push('Align the project dependency with ' + spec + ' and reinstall.')
    } else if (pkg.enabled && pkg.source !== 'package') {
      steps.push('This feature updates with Kiem.')
    }
    return { feature, steps }
  })
  const text = changes.map(({ feature, steps }) => feature + ' · ' + (steps.join(' ') || 'No changes.')).join('\n')
  return { fields: { dryRun: true, changes }, text: 'Preview only. No files changed.\n' + text }
}
