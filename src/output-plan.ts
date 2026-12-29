import { fileURLToPath } from 'node:url'
import { serverRoutes, type Route } from './project.js'
import type { RedirectConfig, RedirectPlan } from './redirects.js'

// Build-time loader modules and the mutable route graph stay in core. Both
// emitters receive the same dispatch table and the paths to this Kiem runtime.
export interface OutputPlan {
  readonly root: string
  readonly site?: string
  readonly slash?: RedirectConfig['trailingSlash']
  readonly redirects?: Readonly<RedirectPlan>
  readonly staticPaths: readonly string[]
  readonly notFound: boolean
  readonly errorPage?: string
  readonly requests: readonly Readonly<Pick<Route, 'pattern' | 'loader'>>[]
  readonly hasHandlers: boolean
  readonly dispatch: Readonly<{ imports: string; entries: string }>
  readonly runtime: Readonly<{ route: string; redirects: string; http: string; serverError: string }>
}

type OutputInput = {
  root: string
  site?: string
  slash?: RedirectConfig['trailingSlash']
  redirects?: RedirectPlan
  reports: readonly { mode: 'static' | 'request'; path: string; errorStatus?: number }[]
  requests: Route[]
  assets: ReadonlyMap<string, Buffer>
}

const runtimePath = (file: string) => fileURLToPath(new URL(file, import.meta.url))

export function planOutput(input: OutputInput): OutputPlan {
  const { root, site, slash, redirects, reports, requests, assets } = input
  return {
    root, site, slash, redirects,
    staticPaths: reports.filter(r => r.mode === 'static').map(r => r.path),
    notFound: reports.some(r => r.errorStatus === 404),
    errorPage: reports.some(r => r.errorStatus === 500) && requests.some(r => r.mode === 'request' && 'template' in r)
      ? assets.get('/500.html')!.toString()
      : undefined,
    requests: requests.map(({ pattern, loader }) => ({ pattern, loader })),
    hasHandlers: requests.some(route => route.methods),
    dispatch: serverRoutes(root, requests),
    runtime: {
      route: runtimePath('route.js'), redirects: runtimePath('redirects.js'),
      http: runtimePath('http.js'), serverError: runtimePath('server-error.js'),
    },
  }
}
