import type { Report } from './build.js'

export function describeClient(features: NonNullable<Report['clientFeatures']>) {
  const parts: string[] = []
  if (features.includes('value')) parts.push('data-value')
  if (features.includes('show')) parts.push(features.includes('compare') ? 'data-show (comparison)' : 'data-show')
  const actions = []
  if (features.includes('step')) actions.push('++/--')
  if (features.includes('assign')) actions.push('assign')
  if (features.includes('toggle')) actions.push('toggle')
  if (actions.length) parts.push(`data-on-click (${actions.join(', ')})`)
  const models = features.filter(f => f.startsWith('model')).map(f => f.slice(5).toLowerCase())
  if (models.length) parts.push(`data-model (${models.join(', ')})`)
  return parts.join(' · ')
}
