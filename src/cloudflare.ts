import { existsSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import type { Route } from './project.js'
import { readCloudflareDomain } from './scaffold.js'

function customDomain(root: string) {
  const domain = readCloudflareDomain(root)
  if (domain === undefined) return
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
  if (
    typeof domain !== 'string' ||
    domain.length > 253 ||
    !/\.[a-z][^.]*$/i.test(domain) ||
    !domain.split('.').every((part) => label.test(part))
  ) {
    throw new Error('kiem.config.json: "cloudflareDomain" must be a bare hostname such as kiem.build')
  }
  return domain.toLowerCase()
}

function workerName(root: string) {
  const pkg = join(root, 'package.json')
  const name = existsSync(pkg) ? JSON.parse(readFileSync(pkg, 'utf8')).name : undefined
  const base = typeof name === 'string' ? name : basename(root)
  return (
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 63)
      .replace(/^-|-$/g, '') || 'kiem-site'
  )
}

// Workers checks static assets first. The binding is also the fallback for unmatched requests.
const workerModule = `
  export default {
    async fetch(request, env) {
      const head = request.method === 'HEAD'
      if (!head && request.method !== 'GET') {
        return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
      }
      try {
        decodeURIComponent(new URL(request.url).pathname)
      } catch {
        return new Response(head ? null : 'Bad Request', { status: 400 })
      }
      try {
        const response = (await handler(request)) ?? (await env.ASSETS.fetch(request))
        if (!head) return response
        await response.body?.cancel()
        return new Response(null, response)
      } catch {
        return new Response(head ? null : 'Internal Server Error', { status: 500 })
      }
    },
  }
`

export async function cloudflare(
  root: string,
  routes: Route[],
  staticPaths: string[],
  script: string,
): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>()
  const requests = routes.filter((route) => route.mode === 'request')
  const domain = customDomain(root)
  const config = {
    name: workerName(root),
    compatibility_date: '2026-10-01',
    ...(domain ? { routes: [{ pattern: domain, custom_domain: true }] } : {}),
    ...(requests.length ? { main: './worker.mjs' } : {}),
    assets: { directory: './client', ...(requests.length ? { binding: 'ASSETS' } : {}) },
  }
  files.set('wrangler.jsonc', Buffer.from(JSON.stringify(config, null, 2) + '\n'))
  if (!requests.length) return files

  // Keep the worker independent of both the development server and the Node HTTP adapter.
  const entry = 'virtual:kiem-worker'
  const imports = requests.map(
    (route, i) => `import * as m${i} from ${JSON.stringify(join(root, route.loader!))}`,
  )
  const pages = requests.map(
    ({ template, components, pattern, clientSources, tailwind }, i) =>
      `[${JSON.stringify({ template, components, pattern, clientSources, tailwind })}, m${i}]`,
  )
  const runtime = fileURLToPath(new URL('./route.js', import.meta.url))
  const source = `
    import { requestHandler } from ${JSON.stringify(runtime)}
    ${imports.join('\n')}
    const handler = requestHandler([${pages.join(',')}], ${JSON.stringify(staticPaths)}, ${JSON.stringify(script)})
    ${workerModule}
  `
  const result = await build({
    root,
    mode: 'production',
    publicDir: false,
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    ssr: {
      target: 'webworker',
      noExternal: true,
      resolve: { conditions: ['workerd', 'worker', 'browser', 'module', 'production'] },
    },
    plugins: [
      {
        name: 'kiem:cloudflare',
        enforce: 'pre',
        resolveId(id) {
          if (id === entry) return '\0' + entry
          if (isBuiltin(id))
            throw new Error(`Kiem Cloudflare loaders require Web APIs. Found Node module "${id}".`)
        },
        load(id) {
          if (id === '\0' + entry) return source
        },
      },
    ],
    build: {
      ssr: true,
      write: false,
      target: 'es2022',
      minify: true,
      rolldownOptions: {
        input: entry,
        output: { format: 'es', entryFileNames: 'worker.mjs', codeSplitting: false },
      },
    },
  })
  const output = Array.isArray(result) ? result[0] : result
  if (!('output' in output)) throw new Error('Cannot build the Cloudflare Worker')
  const [worker] = output.output
  if (output.output.length !== 1 || worker.type !== 'chunk' || !worker.isEntry || worker.imports.length) {
    throw new Error('Cloudflare loaders must bundle into a single portable Worker module')
  }
  files.set('worker.mjs', Buffer.from(worker.code))
  return files
}
