import { page } from '../site'

export function load() {
  return { page: page('/notes/'), description: 'How to recognise basil seedlings.' }
}
