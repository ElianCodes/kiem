import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const framework = fileURLToPath(new URL('../', import.meta.url))
const featuresList = ['node', 'markdown', 'cloudflare', 'tailwind']
const configFile = 'kiem.config.json'
const json = (object: unknown) => JSON.stringify(object, null, 2) + '\n'
type Files = Record<string, string | Buffer>

// Inspect the whole path, including dangling links, before creating any directories.
function destination(root: string, file: string): string {
  let path = root
  for (const segment of ['', ...file.split('/')]) {
    path = join(path, segment)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`Refusing to follow symlink: ${path}`)
    }
  }
  return path
}

function generate(root: string, plan: Files, dryRun: boolean) {
  const files = Object.keys(plan).sort()
  for (const file of files) {
    if (existsSync(destination(root, file))) throw new Error(`File already exists: ${file}`)
  }
  if (!dryRun) {
    for (const file of files) {
      const path = destination(root, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, plan[file], { flag: 'wx' })
    }
  }
  return { files, dryRun }
}

function config(root: string): Record<string, unknown> {
  const path = destination(root, configFile)
  if (!existsSync(path)) return {}
  let value
  try {
    value = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new Error(`Cannot read ${configFile}: ${error}`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${configFile} must contain a JSON object`)
  }
  for (const name of featuresList) {
    if (Object.hasOwn(value, name) && typeof value[name] !== 'boolean') {
      throw new Error(`${configFile}: "${name}" must be a boolean`)
    }
  }
  return value
}

export function readConfig(root: string) {
  const current = config(root)
  return {
    node: current.node === true,
    markdown: current.markdown === true,
    cloudflare: current.cloudflare === true,
    tailwind: current.tailwind === true,
  }
}

export function readCloudflareDomain(root: string) {
  return config(root).cloudflareDomain
}

export function add(root: string, features: string[], dryRun = false) {
  if (!features.length) throw new Error('Usage: kiem add node | markdown | cloudflare | tailwind')
  const current = config(root)
  for (const name of features) {
    if (!featuresList.includes(name))
      throw new Error(`Unknown feature "${name}". Choose node, markdown, cloudflare or tailwind.`)
  }
  const added = [...new Set(features)].filter((name) => current[name] !== true)
  if (!added.length) return { files: [], added, dryRun }
  for (const name of added) current[name] = true
  if (!dryRun) {
    // Replace the config atomically. Keep settings unrelated to this invocation.
    const path = destination(root, configFile)
    const temp = path + '.' + randomUUID()
    writeFileSync(temp, json(current), { flag: 'wx' })
    try {
      renameSync(temp, path)
    } catch (error) {
      unlinkSync(temp)
      throw error
    }
  }
  return { files: [configFile], added, dryRun }
}

function loader(param?: string) {
  if (!param) return 'export function load() {\n  return {}\n}\n'
  return `export function paths() {
  return [{ ${param}: 'hello' }]
}

export function load({ params }: { params: { ${param}: string } }) {
  return { title: params.${param} }
}
`
}

export function make(root: string, kind: string, name: string, dryRun = false) {
  if (!name) throw new Error('Usage: kiem make <page|loader|component> <name>')
  if (kind === 'component') {
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) throw new Error('Use a PascalCase component name, e.g. Card')
    return generate(root, { [`src/components/${name}.kiem`]: '<div>\n  <slot />\n</div>\n' }, dryRun)
  }
  if (kind !== 'page' && kind !== 'loader')
    throw new Error(`Unknown generator "${kind}". Choose page, loader or component.`)
  const segments = name.split('/')
  const leaf = segments.pop()!
  const param = /^\[([a-zA-Z][a-zA-Z0-9_]*)\]$/.exec(leaf)?.[1]
  const valid = (segment: string) => /^[\p{L}\p{N}_-]+$/u.test(segment)
  if (
    !segments.every(valid) ||
    (!valid(leaf) && !param) ||
    param === 'constructor' ||
    param === 'prototype'
  ) {
    throw new Error('Use a relative route name, e.g. hello or blog/[slug]')
  }
  const prefix = 'src/pages/' + name
  const sidecar = prefix + '.page.ts'
  const existing = (suffix: string) => existsSync(destination(root, prefix + suffix))
  const existingLoader = ['.page.ts', '.page.js', '.page.mjs'].find(existing)
  if (kind === 'loader') {
    if (existingLoader) throw new Error(`Loader already exists: ${prefix}${existingLoader}`)
    return generate(root, { [sidecar]: loader(param) }, dryRun)
  }
  const existingPage = ['.kiem', '.html', '.md'].find(existing)
  if (existingPage) throw new Error(`Page already exists: ${prefix}${existingPage}`)
  const title = param ? '{{ title }}' : leaf[0].toUpperCase() + leaf.slice(1).replace(/[-_]/g, ' ')
  const files: Files = {
    [prefix + '.kiem']: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
    </main>
  </body>
</html>
`,
  }
  if (param && !existingLoader) files[sidecar] = loader(param)
  return generate(root, files, dryRun)
}

export function create(root: string, name: string, dryRun = false) {
  if (!name || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new Error('Choose a directory name like my-site')
  const project = destination(root, name)
  if (existsSync(project)) throw new Error(`Directory already exists: ${name}`)
  const local = existsSync(join(framework, 'src', 'scaffold.ts'))
  // npm resolves relative dependencies against the physical path (e.g. /private/var on macOS).
  const dependency = local
    ? 'file:' +
      relative(join(realpathSync(root), name), framework)
        .split(sep)
        .join('/')
    : JSON.parse(readFileSync(join(framework, 'package.json'), 'utf8')).version
  const files: Files = {
    [name + '/package.json']: json({
      name,
      private: true,
      type: 'module',
      scripts: {
        dev: 'kiem dev',
        build: 'kiem build',
        check: 'kiem check',
        preview: 'kiem preview',
        kiem: 'kiem',
      },
      devDependencies: { kiem: dependency },
    }),
    [name + '/.gitignore']: 'node_modules/\n.kiem/\ndist/\n.env*\n*.log\n',
  }
  function collect(dir: string) {
    const from = join(framework, 'starter', dir)
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const file = dir + '/' + entry.name
      if (entry.isDirectory()) collect(file)
      else if (entry.isFile()) files[name + '/' + file] = readFileSync(join(from, entry.name))
    }
  }
  collect('src')
  collect('public')
  return { ...generate(root, files, dryRun), name }
}
