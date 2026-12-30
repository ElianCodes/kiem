import { contentBindings, type ContentTemplate } from './content-bindings.js'
import type { Report } from './build.js'
import type { Route } from './project.js'
import { issue } from './diagnostic.js'
import { translationGroup, type Artifact, type Binding } from './publication.js'
import type { ProjectConfig } from './route.js'

export interface PublicationReport {
  routeId: string
  edition?: Binding['edition']
  params: Binding['params']
  href: string
  output: string
  sources: readonly string[]
  dependencies: string[]
  conservative: boolean
  counts?: Record<string, number>
}

// Only the CLI's trusted inspection requests this projection. Never spread a
// binding or an artifact into a report. Both can carry arbitrary author data.
export function inspectPublication(config: ProjectConfig, routes: Route[], files: Map<string, Artifact>, reports: Report[]) {
  const declarations = contentBindings(config)
  const pages = new Map(reports.map(r => [r.path, r]))
  const shared = declarations.data.map(d => d.source)
  for (const route of routes) {
    if (!('template' in route) || route.mode !== 'static') continue
    const model = declarations.templates.find(t => t.template === route.template.file)
    const inputs = [route.template.file, ...Object.values(route.components).map(t => t.file), ...shared]
    if (route.loader) inputs.push(route.loader)
    if (model || shared.length) inputs.push('kiem.config.json')
    for (const binding of route.bindings!.values()) {
      const { routeId, edition, params, href, output, sources } = binding
      const counts: Record<string, number> = {}
      for (const field of model?.bindings ?? []) {
        const value = binding.data?.[field.name]
        if (Array.isArray(value)) counts[field.name] = value.length
      }
      pages.get(binding.path)!.publication = {
        routeId, edition, params, href, output, sources, dependencies: [...new Set([...inputs, ...sources])],
        conservative: !!(model || route.loader || shared.length), ...(model && { counts }),
      }
    }
  }
  const artifacts = [...files.values()].map(({ path, owner, edition, sources }) =>
    ({ output: path, owner, edition, sources, conservative: owner === 'docs' || edition.sourceSet === 'blog-index' }))
  return { ...declarations, artifacts, execution: 'trusted' as const }
}

type Inspection = ReturnType<typeof inspectPublication>

export function translatedRoute(route: Report, reports: Report[], locale: string) {
  const edition = route.publication?.edition
  if (edition) {
    const group = translationGroup(route.file, edition)
    const result = reports.find(r => {
      const other = r.publication?.edition
      return other?.locale === locale && translationGroup(r.file, other) === group
    })
    if (result) return result
  }
  throw issue('CONTENT_TRANSLATION_UNAVAILABLE', 'project', 'No published edition for "' + locale + '".', {
    file: route.publication?.sources[0] ?? route.file, route: route.path,
    ...(edition && { edition: { ...edition, locale } }),
    related: [{ file: route.file, message: 'Template for the requested route.' }],
    hint: 'Publish this translation with the same ID and version or inspect the original route without --locale.',
  })
}

// A post can change its neighbours, archive membership or a related list.
// Keep this broader impact separate from the provider's recorded inputs.
export function affectedOutputs(source: string, inspection: Inspection, reports: Report[]) {
  const owners = new Set<string>(inspection.templates.filter(t => source.startsWith(t.source + '/')).map(t => t.owner))
  const direct = (r: Report) => r.publication?.dependencies.includes(source)
  const artifact = (a: Inspection['artifacts'][number]) => a.sources.includes(source) || source === 'kiem.config.json'
  if (!reports.some(direct) && !inspection.artifacts.some(artifact)) return
  const templates = new Set(inspection.templates.filter(t => owners.has(t.owner)).map(t => t.template))
  const pages = reports.filter(r => direct(r) || templates.has(r.file))
  const artifacts = inspection.artifacts.filter(a => artifact(a) || (a.conservative && owners.has(a.owner)))
  return {
    source,
    outputs: [
      ...pages.map(r => ({ output: r.publication!.output, route: r.path, conservative: r.publication!.conservative })),
      ...artifacts.map(a => ({ output: a.output, conservative: a.conservative })),
    ],
    pages, artifacts,
  }
}

const clean = (line: string) => line.replace(/[\x00-\x1f\x7f-\x9f]/g, '�')

export function describeBindings(model: ContentTemplate, counts?: Record<string, number>) {
  return [
    model.template + ' · ' + model.owner + ' · static · ' + model.source,
    ...model.bindings.map(b => '  ' + b.name + ' · ' + b.type + (b.optional ? '?' : '') +
      (counts?.[b.name] !== undefined ? ' · ' + counts[b.name] + ' items' : '')),
  ].map(clean)
}

export function describePublication(r: Report, inspection: Inspection) {
  const p = r.publication
  if (!p) return []
  const model = inspection.templates.find(t => t.template === r.file)
  return [
    p.routeId + ' · ' + p.href + ' → ' + p.output,
    ...(p.edition ? ['Edition ' + JSON.stringify(p.edition)] : []),
    'Params ' + JSON.stringify(p.params),
    'Inputs ' + p.dependencies.join(', '),
    ...(p.conservative ? ['Conservative rebuild · other pages can depend on this input.'] : []),
    ...(model ? describeBindings(model, p.counts) : []),
  ].map(clean)
}
