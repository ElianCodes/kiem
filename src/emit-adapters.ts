import { resolveAdapter } from './adapter-packages.js'
import { contextualize, DiagnosticError, issue } from './diagnostic.js'
import type { OutputPlan } from './output-plan.js'
import { importRange, localFile } from './reporter.js'
import { readCloudflareBindings, readCloudflareDomain } from './scaffold.js'
import { build } from './vite.js'

type Bundle = {
  name: string
  entry: string
  source: string
  target: string
  minify: boolean
  output: { entryFileNames: string; chunkFileNames?: string; codeSplitting?: boolean }
  conditions?: string[]
  checkImport?(id: string, importer?: string): void
  code: string
  hint: string
}

// Keep one Vite instance, diagnostic reporter and output writer in core.
// Adapters choose their own entry source and platform constraints.
async function bundleEntry(root: string, spec: Bundle) {
  const { entry, conditions } = spec
  const result = await build({
    root, mode: 'production', publicDir: false, configFile: false, envDir: false, logLevel: 'silent',
    ssr: {
      noExternal: true,
      ...(conditions && { target: 'webworker' as const, resolve: { conditions } }),
    },
    plugins: [{
      name: spec.name,
      ...(spec.checkImport && { enforce: 'pre' as const }),
      resolveId(id, importer) {
        if (id === entry) return '\0' + entry
        spec.checkImport?.(id, importer)
      },
      load(id) {
        if (id === '\0' + entry) return spec.source
      },
    }],
    build: {
      ssr: true, write: false, target: spec.target, minify: spec.minify,
      rolldownOptions: { input: entry, output: { format: 'es', ...spec.output } },
    },
  }).catch(error => {
    // Rolldown wraps errors raised while resolving a loader import.
    const detail = error.errors?.find((item: unknown) => item instanceof DiagnosticError)
    if (detail) throw detail
    throw contextualize(error, spec.code, 'build', { hint: spec.hint })
  })
  const out = Array.isArray(result) ? result[0] : result
  if (!('output' in out)) throw issue(spec.code, 'build', 'No server output', { hint: spec.hint })
  return out.output
}

export async function emitAdapters(
  plan: OutputPlan,
  config: { node: boolean; cloudflare: boolean; netlify?: boolean; vercel?: boolean },
  assets: Map<string, Buffer>,
) {
  const { root, requests } = plan
  const bundle = (options: Bundle) => bundleEntry(root, options)
  if (config.netlify) {
    const netlify: typeof import('../packages/netlify/index.mjs') = await import(resolveAdapter(root, 'netlify'))
    return netlify.emit(plan, {
      move(from, to) {
        const bytes = assets.get(from)
        if (!bytes || assets.has(to)) throw issue('ASSET_CONFLICT', 'build', 'Cannot move ' + from + ' to ' + to, {
          hint: 'Check the destination file and the page URL.',
        })
        assets.set(to, bytes)
        assets.delete(from)
      },
    })
  }
  if (config.vercel) {
    const vercel: typeof import('../packages/vercel/index.mjs') = await import(resolveAdapter(root, 'vercel'))
    return vercel.emit(plan, { assets, issue })
  }
  let files = new Map<string, Buffer>()
  if (config.node && (requests.length || plan.redirects)) {
    const node: typeof import('../packages/node/index.mjs') = await import(resolveAdapter(root, 'node'))
    files = await node.emit(plan, { bundle })
  }
  if (config.cloudflare) {
    const cloudflare: typeof import('../packages/cloudflare/index.mjs') = await import(resolveAdapter(root, 'cloudflare'))
    const artifacts = await cloudflare.emit(plan, {
      bundle, issue,
      domain: readCloudflareDomain(root),
      bindings: readCloudflareBindings(root, requests.length > 0),
      importLocation(id, importer) {
        const file = importer && localFile(root, importer)
        return {
          file, ...(file && importRange(file, root, id)),
          route: requests.find(route => route.loader === file)?.pattern,
        }
      },
    })
    for (const [file, bytes] of artifacts) files.set(file, bytes)
  }
  return files
}
