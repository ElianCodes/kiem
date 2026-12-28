import { load as loadGuide } from '../shared/guide'

export function load() {
  return {
    ...loadGuide(),
    home: null,
    guide: 'page',
    docs: null,
    examplesPage: null,
    topics: [
      { link: '/docs/layouts/', label: 'Share a layout' },
      { link: '/docs/state/', label: 'Bind form controls' },
      { link: '/docs/forms/', label: 'Handle a form or return JSON' },
      { link: '/docs/routing/', label: 'Plan your routes' },
      { link: '/docs/rendering/', label: 'Render on request' },
      { link: '/docs/cli/#navigation', label: 'Follow a binding in VS Code' },
      { link: '/docs/cli/#ci', label: 'Run CI checks locally' },
      { link: '/docs/diagnostics/', label: 'Trace an error' },
      { link: '/docs/runtimes/', label: 'Use Bun or Deno' },
      { link: '/docs/deployment/', label: 'Deploy your site' },
    ],
  }
}
