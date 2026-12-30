import { page } from '../site'

export function load() {
  return { page: page('/'), description: 'Small observations from a city garden.' }
}
