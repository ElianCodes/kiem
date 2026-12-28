import { load as loadGuide } from '../shared/guide'

export function load() {
  return { ...loadGuide(), home: null, guide: 'page' }
}
