import { meta } from '../shared/reference'
import catalog from '../shared/motion.json'

export function load() {
  return {
    meta: meta('Motion · Native CSS with one attribute',
      'Try a scroll-driven animation in Kiem. Switch the effect on and off, inspect generated CSS and edit each experimental preset in the playground.', '/motion/'),
    ...catalog,
  }
}
