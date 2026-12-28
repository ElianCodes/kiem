import { groups, meta } from '../../shared/reference'

export function load() {
  return {
    meta: meta('Documentation', 'Learn Kiem layouts, components, routing, local state and deployment. Find working examples and CLI commands.', '/docs/'),
    groups: groups(),
  }
}
