import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Usage } from './feature-use.js'
import { issue } from './diagnostic.js'

// These names are owned by the CLI. Never take a package specifier from a
// config file or try a registry lookup for an unrecognized feature.
const official = {
  tailwind: 'integration',
  markdown: 'integration',
  node: 'adapter',
  cloudflare: 'adapter',
  motion: 'experiment',
  netlify: 'adapter',
  vercel: 'adapter',
  blog: 'preset',
  docs: 'preset',
} as const
export const featuresList = Object.keys(official)
type Feature = keyof typeof official
export function isPreset(name: string): name is 'blog' | 'docs' {
  return name === 'blog' || name === 'docs'
}

export type Extracted = readonly Exclude<Feature, 'motion' | 'blog' | 'docs'>[]
const extracted: Extracted = ['tailwind', 'markdown', 'node', 'cloudflare', 'netlify', 'vercel']

export const lockfiles = {
  npm: ['package-lock.json', 'npm-shrinkwrap.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
  deno: ['deno.lock'],
}

export type Manager = keyof typeof lockfiles

export function defaultManager() {
  if (process.versions.deno) return 'deno'
  if (process.versions.bun) return 'bun'
  const agent = process.env.npm_config_user_agent?.split('/')[0]
  return agent === 'pnpm' || agent === 'yarn' || agent === 'bun' ? agent : 'npm'
}

export function projectManifest(root: string) {
  const path = join(root, 'package.json')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return {}
  if (stat.isFile()) {
    try {
      const pkg = JSON.parse(readFileSync(path, 'utf8'))
      const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
      if (record(pkg) && ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
        .every(field => pkg[field] === undefined || record(pkg[field]))) return pkg
    } catch { /* Parser messages can contain manifest values. */ }
  }
  throw issue('INVALID_PROJECT_MANIFEST', 'scaffold', 'Expected a readable JSON object in a regular file.', {
    file: 'package.json', hint: 'Check the project manifest before adding a package.',
  })
}

function projectManager(root: string) {
  const { packageManager } = projectManifest(root)
  const managers = Object.entries(lockfiles).filter(([, files]) =>
    files.some(file => existsSync(join(root, file)))).map(([name]) => name)
  if (packageManager !== undefined) {
    const name = typeof packageManager === 'string' && packageManager.split('@')[0]
    if (!name || !Object.hasOwn(lockfiles, name))
      throw issue('UNKNOWN_PACKAGE_MANAGER', 'scaffold', 'Unsupported package manager.', {
        file: 'package.json', hint: 'Set packageManager to npm, pnpm, yarn, bun or deno with its version.',
      })
    managers.push(name)
  }
  if (new Set(managers).size > 1)
    throw issue('CONFLICTING_PACKAGE_MANAGERS', 'scaffold', 'Multiple package managers identified.', {
      file: 'package.json', hint: 'Make the packageManager field and project lockfiles agree before installing.',
    })
  return (managers[0] ?? defaultManager()) as Manager
}

function provider(feature: string, registry?: Extracted) {
  if (!Object.hasOwn(official, feature)) throw issue('UNKNOWN_FEATURE', 'scaffold', 'Unknown Kiem feature.')
  const name = feature as Feature
  const kind = official[name]
  if (name === 'motion' || isPreset(name) || !(registry ?? extracted).includes(name)) return { feature, kind, source: 'bundled' as const }
  // Published archives do not include src. Checkout fixtures use workspace
  // providers directly and must never try to install an unpublished version.
  if (!registry && existsSync(new URL('../src/feature-packages.ts', import.meta.url)))
    return { feature, kind, source: 'workspace' as const, name: '@kiemlabs/' + name }
  // Match the CLI that is running, including when installed via the starter's kiem alias.
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  return { feature, kind, source: 'package' as const, name: '@kiemlabs/' + name, version: version as string }
}

export function featurePlan(root: string, features: string[], registry?: Extracted) {
  const providers = [...new Set(features)].map(feature => provider(feature, registry))
  const needsPackages = providers.some(p => p.source === 'package')
  // The legacy boolean flags allow one build to target both Node and Workers.
  return { providers, ...(needsPackages && { packageManager: projectManager(root) }) }
}

export function featureDependencies(plan: ReturnType<typeof featurePlan>, framework: string) {
  const dependencies: Record<string, string> = {}
  for (const pkg of plan.providers) {
    if (pkg.source === 'package') dependencies[pkg.name] = pkg.version
    if (pkg.source === 'workspace') dependencies[pkg.name] = framework + '/packages/' + pkg.feature
  }
  return dependencies
}

// Resolution never imports project code. Inspection and loading must agree
// about the exact package identity, version and executable location.
function installedPackage(root: string, name: string, version: string) {
  const project = createRequire(resolve(root, 'package.json'))
  let path, entry
  try {
    path = project.resolve(name + '/package.json')
    entry = project.resolve(name)
  } catch {
    return
  }
  let installed
  try {
    installed = JSON.parse(readFileSync(path, 'utf8'))
  } catch { /* Invalid metadata must never be treated as compatible. */ }
  const local = relative(dirname(path), entry)
  const compatible = installed?.name === name && installed?.version === version &&
    !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep)
  // Never echo a dependency specifier. It could contain private registry data.
  const actual = installed?.version
  return {
    entry: pathToFileURL(entry).href, compatible,
    version: typeof actual === 'string' && /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.+-]+)?$/.test(actual) ? actual : null,
  }
}

function declared(manifest: ReturnType<typeof projectManifest>, name: string) {
  return !!(manifest.dependencies?.[name] || manifest.devDependencies?.[name])
}

// Resolve the manifest and executable independently from the consuming project.
// Resolution never imports an integration or runs an installer.
export function resolveFeature(root: string, feature: string, registry?: Extracted) {
  const pkg = provider(feature, registry)
  if (pkg.source !== 'package') return
  const { name, version } = pkg
  const manifest = projectManifest(root)
  const where = {
    file: 'kiem.config.json',
    hint: `Run "kiem add ${feature}" to install ${name}@${version} in this project.`,
  }
  const missing = () => issue('MISSING_INTEGRATION', 'config', `"${feature}" requires ${name}@${version}.`, where)
  if (!declared(manifest, name)) throw missing()
  const installed = installedPackage(root, name, version)
  if (!installed) throw missing()
  if (!installed.compatible)
    throw issue('INCOMPATIBLE_INTEGRATION', 'config', `Expected ${name}@${version} for this Kiem version.`, where)
  return installed.entry
}

export function inspectFeatures(
  root: string, config: Record<string, unknown> & { experimental?: { motion?: boolean } },
  registry?: Extracted, usage?: Usage,
) {
  const manifest = projectManifest(root)
  const requiredVersion: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  const providers = featuresList.map(feature => {
    const pkg = provider(feature, registry)
    const enabled = feature === 'motion' ? config.experimental?.motion === true
      : isPreset(feature) ? !!config[feature] : config[feature] === true
    // Report source evidence separately from selection. Dynamic exports
    // prevent us from ruling out request-time use without running a loader.
    const uses = usage?.uses[feature] ?? []
    const server = usage?.serverRequirements ?? []
    let used: boolean | null = null
    if (usage) {
      used = uses.length > 0
      if (feature === 'tailwind') used ||= enabled && usage.pages.length > 0
      if (pkg.kind === 'adapter') {
        const redirects = !!config.redirects || !!config.trailingSlash
        used = enabled && (feature === 'cloudflare' || feature === 'vercel' || redirects ||
          (feature === 'node' && server.some(s => s.reason !== 'unknown')))
        if (feature === 'node' && enabled && !used && server.length) used = null
      }
    }
    const base = { feature, source: pkg.source, kind: pkg.kind, enabled, requiredVersion, used, uses }
    if (pkg.source === 'bundled')
      return { ...base, declared: false, installed: true, compatible: true, version: requiredVersion }
    const { name } = pkg
    const direct = declared(manifest, name)
    const resolved = pkg.source === 'workspace'
      ? { compatible: true, version: requiredVersion }
      : installedPackage(root, name, requiredVersion)
    const compatible = resolved?.compatible ?? false
    const hint = pkg.source === 'package' && enabled && (!direct || !compatible)
      ? direct && resolved ? 'Align ' + name + ' with ' + requiredVersion + ' in package.json and reinstall.'
        : 'Run kiem add ' + feature + ' to install ' + name + '@' + requiredVersion + '.'
      : undefined
    return { ...base, name, declared: direct, installed: !!resolved, compatible, version: resolved?.version ?? null, hint }
  })
  const activeAdapters = providers.filter(p => p.kind === 'adapter' && p.enabled).map(p => p.feature)
  return { providers, activeAdapters }
}
