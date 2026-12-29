import { issue } from './diagnostic.js'
import { resolveFeature } from './feature-packages.js'

export const adapters = ['node', 'cloudflare', 'netlify', 'vercel'] as const
type Adapter = typeof adapters[number]

export function validateAdapters(config: Record<string, unknown>) {
  const active = adapters.filter(name => config[name] === true)
  // Older projects can emit both a Node server and a Worker in the same build.
  if (active.length > 1 && (config.netlify || config.vercel))
    throw issue('CONFLICTING_ADAPTERS', 'config', 'Conflicting adapters: ' + active.join(', ') + '.', {
      file: 'kiem.config.json', hint: 'Disable the previous adapter before selecting a static host.',
    })
  if ((config.netlify || config.vercel) && (config.trailingSlash === 'always' ||
      config.trailingSlash === 'never' || config.redirectsInWorker === true))
    throw issue('REDIRECT_UNSUPPORTED', 'config', 'This static host cannot enforce the requested routing policy.', {
      file: 'kiem.config.json', hint: 'Omit trailingSlash and redirectsInWorker. Choose Node or Cloudflare for enforced slash policies.',
    })
  return active
}

export function resolveAdapter(root: string, name: Adapter) {
  return resolveFeature(root, name) ?? new URL('../packages/' + name + '/index.mjs', import.meta.url).href
}
