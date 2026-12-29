import { existsSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, join } from 'node:path'

function workerName(root, issue) {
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

export async function emit(plan, { bundle, domain, bindings, issue, importLocation }) {
  const { root, requests, staticPaths, notFound, errorPage, slash, redirects, runtime } = plan
  const files = new Map()
  const config = {
    ...bindings,
    name: workerName(root, issue),
    compatibility_date: '2026-10-01',
    ...(domain ? { routes: [{ pattern: domain, custom_domain: true }] } : {}),
    ...(requests.length ? { main: './worker.mjs' } : {}),
    assets: {
      directory: './client',
      ...(slash && { html_handling: slash === 'never' ? 'drop-trailing-slash' : 'force-trailing-slash' }),
      ...(notFound && { not_found_handling: '404-page' }),
      ...(requests.length ? { binding: 'ASSETS' } : {}),
      ...((plan.hasHandlers || redirects?.executor === 'cloudflare-worker') && { run_worker_first: true }),
    },
  }
  files.set('wrangler.jsonc', Buffer.from(JSON.stringify(config, null, 2) + '\n'))
  if (!requests.length) return files

  // Keep the worker independent of both the development server and the Node HTTP adapter.
  const entry = 'virtual:kiem-worker'
  const { imports, entries } = plan.dispatch
  const source = `
    import { requestHandler } from ${JSON.stringify(runtime.route)}
    import { logServerError } from ${JSON.stringify(runtime.serverError)}
    ${imports}
    ${redirects ? `import { withRedirects } from ${JSON.stringify(runtime.redirects)}` : ''}
    const dispatch = requestHandler(
      [${entries}], ${JSON.stringify(staticPaths)}, ${JSON.stringify(errorPage)}
    )
    const handler = ${redirects ? `withRedirects(${JSON.stringify(redirects)}, dispatch)` : 'dispatch'}
    ${workerModule}
  `
  const output = await bundle({
    name: 'kiem:cloudflare', entry, source, target: 'es2022', minify: true,
    conditions: ['workerd', 'worker', 'browser', 'module', 'production'],
    output: { entryFileNames: 'worker.mjs', codeSplitting: false },
    checkImport(id, importer) {
      if (!isBuiltin(id)) return
      throw issue('WORKER_NODE_IMPORT', 'build', `Kiem Cloudflare loaders require Web APIs. Found Node module "${id}".`, {
        ...importLocation(id, importer),
        hint: 'Use a Web API, move this import to a static loader, or target the Node adapter.',
      })
    },
    code: 'WORKER_BUILD', hint: 'Check the imports of request loaders. Worker dependencies must be portable and bundle together.',
  })
  const [worker] = output
  if (output.length !== 1 || worker.type !== 'chunk' || !worker.isEntry || worker.imports.length) {
    throw new Error('Cloudflare loaders must bundle into a single portable Worker module')
  }
  files.set('worker.mjs', Buffer.from(worker.code))
  return files
}
