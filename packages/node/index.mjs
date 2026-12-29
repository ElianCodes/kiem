// Include only request loaders in the Node artifact. Build-time data never crosses the boundary.
export async function emit(plan, { bundle }) {
  const { runtime, staticPaths, errorPage, redirects } = plan
  const entry = 'virtual:kiem-server'
  const { imports, entries } = plan.dispatch
  const source = redirects && !plan.requests.length ? `
    import { redirectHandler } from ${JSON.stringify(runtime.redirects)}
    export { createApp, serve } from ${JSON.stringify(runtime.http)}
    export const handler = redirectHandler(${JSON.stringify(redirects)})
  ` : `
    import { requestHandler } from ${JSON.stringify(runtime.route)}
    export { createApp, serve } from ${JSON.stringify(runtime.http)}
    ${imports}
    ${redirects ? `import { withRedirects } from ${JSON.stringify(runtime.redirects)}` : ''}
    const dispatch = requestHandler(
      [${entries}], ${JSON.stringify(staticPaths)}, ${JSON.stringify(errorPage)}
    )
    export const handler = ${redirects ? `withRedirects(${JSON.stringify(redirects)}, dispatch)` : 'dispatch'}
  `
  const output = await bundle({
    name: 'kiem:server', entry, source, target: 'node22', minify: false,
    output: { entryFileNames: 'entry.mjs', chunkFileNames: '[name]-[hash].mjs' },
    code: 'SERVER_BUILD', hint: 'Check request loader imports and confirm their dependencies are installed.',
  })
  const server = new Map()
  for (const chunk of output) {
    server.set('server/' + chunk.fileName, Buffer.from(chunk.type === 'chunk' ? chunk.code : chunk.source))
  }
  server.set(
    'server.mjs',
    Buffer.from(`import { handler, serve } from './server/entry.mjs'
import { fileURLToPath } from 'node:url'
const directory = fileURLToPath(new URL('./client/', import.meta.url))
const host = process.env.HOST || '127.0.0.1'
const timeout = Number(process.env.KIEM_SHUTDOWN_TIMEOUT_MS ?? 10000)
if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647)
  throw new Error('KIEM_SHUTDOWN_TIMEOUT_MS must be an integer from 1 to 2147483647')
const origin = process.env.KIEM_ORIGIN ?? ${JSON.stringify(plan.site)}
const app = await serve(directory, handler, Number(process.env.PORT ?? 3000), host, origin)
function shutdown() {
  if (!app.listening) return
  app.close(() => process.exit(0))
  // close() reaps idle sockets once. Active requests can become idle afterwards.
  setInterval(() => app.closeIdleConnections(), Math.min(50, Math.ceil(timeout / 10))).unref()
  setTimeout(() => {
    console.error('Kiem shutdown timed out after ' + timeout + ' ms')
    process.exit(1)
  }, timeout).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
console.log('Kiem running at http://' + host + ':' + app.address().port)
`),
  )
  return server
}
