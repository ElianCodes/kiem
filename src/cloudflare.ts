import { contextualize, DiagnosticError, issue } from './diagnostic.js'
import { importRange, localFile } from './reporter.js'
import { existsSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from './vite.js'
import { serverRoutes, type Route } from './project.js'
import type { RedirectPlan } from './redirects.js'
import { readCloudflareBindings, readCloudflareDomain } from './scaffold.js'

function workerName(root: string) {
  const pkg = join(root, 'package.json')
  let name
  if (existsSync(pkg)) {
    const text = readFileSync(pkg, 'utf8')
    try {
      name = JSON.parse(text)?.name
    } catch {
      throw issue('INVALID_PACKAGE_JSON', 'config', 'Cannot read the Worker name from package.json.', {
        file: 'package.json', hint: 'Use a valid JSON object with a string name field.',
      })
    }
  }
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
    async fetch(request, env, executionContext) {
      const head = request.method === 'HEAD'
      try {
        decodeURIComponent(new URL(request.url).pathname)
      } catch {
        return new Response(head ? null : 'Bad Request', { status: 400 })
      }
      try {
        const response = (await handler(request, env, executionContext)) ?? (await env.ASSETS.fetch(request))
        if (!head) return response
        await response.body?.cancel()
        return new Response(null, response)
      } catch (error) {
        logServerError(error, request.method)
        return new Response(head ? null : 'Internal Server Error', { status: 500 })
      }
    },
  }
`

export async function cloudflare(
  root: string,
  requests: Route[],
  staticPaths: string[],
  { notFound, errorPage, slash, redirects }: {
    notFound: boolean; errorPage?: string; slash?: 'always' | 'never' | 'ignore'; redirects?: RedirectPlan
  },
): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>()
  const writes = requests.some(route => route.methods)
  const domain = readCloudflareDomain(root)
  const bindings = readCloudflareBindings(root)
  if (!requests.length && bindings && Object.values(bindings).some(list => list.length))
    throw issue('INVALID_CLOUDFLARE_BINDINGS', 'config', 'A static site has no Worker to receive cloudflareBindings.', {
      file: 'kiem.config.json', hint: 'Remove the bindings or add a request page, form action or API route.',
    })
  const config = {
    ...bindings,
    name: workerName(root),
    compatibility_date: '2026-10-01',
    ...(domain ? { routes: [{ pattern: domain, custom_domain: true }] } : {}),
    ...(requests.length ? { main: './worker.mjs' } : {}),
    assets: {
      directory: './client',
      ...(slash && { html_handling: slash === 'never' ? 'drop-trailing-slash' : 'force-trailing-slash' }),
      ...(notFound && { not_found_handling: '404-page' }),
      ...(requests.length ? { binding: 'ASSETS' } : {}),
      ...((writes || redirects?.executor === 'cloudflare-worker') && { run_worker_first: true }),
    },
  }
  files.set('wrangler.jsonc', Buffer.from(JSON.stringify(config, null, 2) + '\n'))
  if (!requests.length) return files

  // Keep the worker independent of both the development server and the Node HTTP adapter.
  const entry = 'virtual:kiem-worker'
  const { imports, entries } = serverRoutes(root, requests)
  const runtime = fileURLToPath(new URL('./route.js', import.meta.url))
  const source = `
    import { requestHandler } from ${JSON.stringify(runtime)}
    import { logServerError } from ${JSON.stringify(fileURLToPath(new URL('./server-error.js', import.meta.url)))}
    ${imports}
    ${redirects ? `import { withRedirects } from ${JSON.stringify(fileURLToPath(new URL('./redirects.js', import.meta.url)))}` : ''}
    const dispatch = requestHandler(
      [${entries}], ${JSON.stringify(staticPaths)}, ${JSON.stringify(errorPage)}
    )
    const handler = ${redirects ? `withRedirects(${JSON.stringify(redirects)}, dispatch)` : 'dispatch'}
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
        resolveId(id, importer) {
          if (id === entry) return '\0' + entry
          if (isBuiltin(id)) {
            const file = importer && localFile(root, importer)
            throw issue('WORKER_NODE_IMPORT', 'build', `Kiem Cloudflare loaders require Web APIs. Found Node module "${id}".`, {
              file, ...(file && importRange(file, root, id)),
              route: requests.find(route => route.loader === file)?.pattern,
              hint: 'Use a Web API, move this import to a static loader, or target the Node adapter.',
            })
          }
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
  }).catch(error => {
    // Rolldown wraps resolveId errors in a build failure.
    const detail = error.errors?.find((item: unknown) => item instanceof DiagnosticError)
    if (detail) throw detail
    throw contextualize(error, 'WORKER_BUILD', 'build', {
      hint: 'Check the imports of request loaders. Worker dependencies must be portable and bundle together.',
    })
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
