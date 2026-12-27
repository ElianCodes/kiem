import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { marked } from 'marked'
import { compile, type Template } from './template.js'
import { readConfig } from './scaffold.js'
import { pathnameFor, type Loader, type Page } from './route.js'

export interface Route extends Page {
  mod: Loader
  mode: 'static' | 'request'
  paths: string[]
}

export function* files(dir: string, prefix = ''): Generator<string> {
  if (!existsSync(dir)) return
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const name = prefix + entry.name
    if (entry.isDirectory()) yield* files(join(dir, entry.name), name + '/')
    else if (entry.isFile()) yield name
    else throw new Error(`${name}: expected a regular file or directory`)
  }
}

function graph(template: Template, all: Map<string, Template>) {
  const components: Record<string, Template> = Object.create(null)
  const clientSources: string[] = []
  function collect(t: Template, stack: string[]) {
    if (t.interactive) clientSources.push(t.file)
    for (const name of t.components) {
      if (stack.includes(name))
        throw new Error(`${t.file}: circular component ${[...stack, name].join(' → ')}`)
      const component = all.get(name)
      if (!component) throw new Error(`${t.file}: missing <${name}>. Try "kiem make component ${name}"`)
      if (components[name]) continue
      components[name] = component
      collect(component, [...stack, name])
    }
  }
  collect(template, [])
  return { components, clientSources }
}

function routeName(stem: string) {
  const pieces = stem.split('/')
  if (pieces.at(-1) === 'index') pieces.pop()
  const keys = new Set<string>()
  for (const segment of pieces) {
    if (/^[\p{L}\p{N}_-]+$/u.test(segment)) continue
    const key = /^\[([a-zA-Z]\w*)\]$/.exec(segment)?.[1]
    if (!key || keys.has(key) || key === 'constructor' || key === 'prototype')
      throw new Error(`Invalid route segment in ${stem}`)
    keys.add(key)
  }
  return '/' + pieces.join('/')
}

export async function discover(root: string, loadModule: (file: string) => Promise<Loader>) {
  const config = readConfig(root)
  const source = (file: string) => readFileSync(join(root, file), 'utf8')
  const all = new Map<string, Template>()
  for (const file of files(join(root, 'src/components'))) {
    if (!file.endsWith('.kiem')) continue
    const name = file.slice(0, -5)
    if (!/^[A-Z]\w*$/.test(name)) throw new Error(`Use src/components/PascalCase.kiem, found ${file}`)
    const path = 'src/components/' + file
    all.set(name, compile(source(path), path))
  }
  const routes: Route[] = []
  const patterns = new Set<string>()
  const outputs = new Set<string>()
  for (const file of files(join(root, 'src/pages'))) {
    if (!/\.(kiem|html|md)$/.test(file)) continue
    const stem = file.slice(0, file.lastIndexOf('.'))
    const path = 'src/pages/' + file
    const pattern = routeName(stem)
    const identity = pattern.replace(/\[\w+\]/g, '[]').toLowerCase()
    if (patterns.has(identity)) throw new Error(`${path}: duplicate route ${pattern}`)
    patterns.add(identity)
    let input = source(path)
    if (file.endsWith('.md')) {
      if (!config.markdown) throw new Error(`${path}: run "kiem add markdown" first`)
      // Markdown is trusted author content. Code fences must not become expressions.
      input = '<main>' + marked.parse(input, { async: false }).replaceAll('{{', '&#123;&#123;') + '</main>'
    }
    const template = compile(input, path)
    const modules = ['ts', 'js', 'mjs']
      .map((ext) => `src/pages/${stem}.page.${ext}`)
      .filter((f) => existsSync(join(root, f)))
    if (modules.length > 1) throw new Error(`${path}: multiple loaders`)
    const loader = modules[0]
    const mod: Loader = loader ? await loadModule('/' + loader) : {}
    const mode = mod.render ?? 'static'
    if (mode !== 'static' && mode !== 'request')
      throw new Error(`${loader}: render must be "static" or "request"`)
    if (mod.load !== undefined && typeof mod.load !== 'function')
      throw new Error(`${loader}: load must be a function`)
    if (mode === 'request' && !config.node && !config.cloudflare)
      throw new Error(`${loader}: run "kiem add node" or "kiem add cloudflare" for request rendering`)
    let paths = [pattern]
    if (mode === 'static' && pattern.includes('[')) {
      if (typeof mod.paths !== 'function') throw new Error(`${path}: export paths() from ${stem}.page.ts`)
      const entries = await mod.paths()
      if (!Array.isArray(entries)) throw new Error(`${path}: paths() must return an array`)
      paths = entries.map((params) => pathnameFor(pattern, params))
    }
    for (const output of paths) {
      const key = output.toLowerCase()
      if (outputs.has(key)) throw new Error(`${path}: duplicate output ${output}`)
      outputs.add(key)
    }
    routes.push({
      template,
      pattern,
      tailwind: config.tailwind,
      ...graph(template, all),
      loader,
      mod,
      mode,
      paths,
    })
  }
  if (!routes.length) throw new Error('No pages in src/pages. Run "kiem make page index".')
  return routes.sort((a, b) => a.pattern.split('[').length - b.pattern.split('[').length)
}
