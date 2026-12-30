import { readFile, realpath, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'
import { issue } from './diagnostic.js'

type RecordData = Record<string, unknown>
export type DataConfig = Record<string, string | { source: string; references?: Record<string, string> }>
type Declaration = { name: string; source: string; references: Record<string, string> }
type Fields = Map<number, Map<string, number>>

function record(value: unknown): value is RecordData {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function identifier(name: string) {
  return /^[a-zA-Z_$][\w$]*$/.test(name) && !['__proto__', 'prototype', 'constructor'].includes(name)
}

function invalid(message: string): never {
  throw issue('INVALID_DATA_CONFIG', 'config', message, {
    file: 'kiem.config.json', hint: 'Use a local file such as "data": { "projects": "src/data/projects.json" }.',
  })
}

function declarations(config: unknown): Declaration[] {
  if (config === undefined) return []
  if (!record(config)) invalid('"data" must be an object of named sources.')
  const names = new Map<string, string>()
  return Object.entries(config).map(([name, value]) => {
    if (!identifier(name)) invalid(`Invalid template binding "data.${name}".`)
    const item = typeof value === 'string' ? { source: value } : value
    if (!record(item) || Object.keys(item).some(k => k !== 'source' && k !== 'references'))
      invalid(`Expected a file or { source, references } at "data.${name}".`)
    const { source, references = {} } = item
    if (typeof source !== 'string' || !/\.(?:json|ya?ml)$/i.test(source) || /[\\:\0]/.test(source))
      invalid(`Expected a project-relative JSON or YAML file at "data.${name}".`)
    const file = source.replace(/^\.\//, '')
    if (file.split('/').some(s => !s || s === '.' || s === '..') || /^(?:public|dist|\.kiem|node_modules)\//i.test(file))
      invalid(`Keep "data.${name}" inside the project and outside public, dependencies and generated output.`)
    if (names.has(file)) invalid(`"data.${name}" and "data.${names.get(file)}" claim the same source.`)
    names.set(file, name)
    if (!record(references)) invalid(`Expected a field-to-source mapping at "data.${name}.references".`)
    for (const [field, target] of Object.entries(references)) {
      if (!identifier(field) || typeof target !== 'string' || !Object.hasOwn(config, target))
        invalid(`"data.${name}.references.${field}" must name a declared source.`)
    }
    return { name, source: file, references: references as Record<string, string> }
  })
}

export function validateDataConfig(value: unknown): asserts value is DataConfig | undefined {
  declarations(value)
}

export function dataSources(config: unknown): string[] {
  return declarations(config).map(entry => entry.source)
}

export function location(file: string, text: string, offset = 0, lineOffset = 0) {
  const lines = text.slice(0, offset).split(/\r\n?|\n/)
  return { file, line: lineOffset + lines.length, column: lines.at(-1)!.length + 1 }
}

// JSON.parse validates syntax but drops earlier keys. Scan the validated
// tokens once to keep their locations, including differently escaped spellings.
export function parseJson(text: string, file: string, fields?: Fields): unknown {
  let value: unknown
  try {
    value = JSON.parse(text, (_, v) => {
      if (typeof v === 'number' && !Number.isFinite(v)) throw new Error()
      return v
    })
  } catch (error) {
    const offset = /at position (\d+)/.exec(error instanceof Error ? error.message : '')
    throw issue('INVALID_DATA_JSON', 'project', 'Expected valid JSON with finite numbers.',
      location(file, text, offset ? Number(offset[1]) : 0))
  }
  const stack: Array<Map<string, number> | undefined> = []
  let row = 0
  for (const { 0: token, index } of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"\s*:?|[{}\[\],]/g)) {
    if (token === '[') stack.push(undefined)
    else if (token === ']' || token === '}') stack.pop()
    else if (token === '{') {
      const keys = new Map<string, number>()
      if (!stack.length || (stack.length === 1 && Array.isArray(value))) fields?.set(row, keys)
      stack.push(keys)
    } else if (token === ',' && stack.length === 1) row++
    else if (token.endsWith(':')) {
      const keys = stack.at(-1)!
      const key = JSON.parse(token.slice(0, -1))
      if (keys.has(key))
        throw issue('DUPLICATE_DATA_KEY', 'project', 'Duplicate JSON key.', {
          ...location(file, text, index),
          related: [{ ...location(file, text, keys.get(key)), message: 'First definition.' }],
        })
      keys.set(key, index)
    }
  }
  return value
}

// The project supplies YAML only for declared YAML sources. The Markdown
// integration may pass its own parser when reading author frontmatter.
export function parseYaml(text: string, file: string, dependency: unknown, lineOffset = 0, fields?: Fields): unknown {
  const parser = dependency as typeof import('yaml')
  const doc = parser.parseDocument(text, {
    schema: 'core', stringKeys: true, resolveKnownTags: false, prettyErrors: false, uniqueKeys: true,
  })
  const error = doc.errors[0] ?? doc.warnings[0]
  if (error) {
    const duplicate = error.code === 'DUPLICATE_KEY'
    throw issue(duplicate ? 'DUPLICATE_DATA_KEY' : 'INVALID_DATA_YAML', 'project',
      duplicate ? 'Duplicate YAML key.' : `Invalid data-only YAML (${error.code}).`, location(file, text, error.pos[0], lineOffset))
  }
  if (fields) {
    const rows = parser.isSeq(doc.contents) ? doc.contents.items : [doc.contents]
    rows.forEach((row, i) => {
      if (!parser.isMap(row)) return
      const keys = new Map<string, number>()
      for (const { key } of row.items) {
        if (parser.isScalar(key) && key.range) keys.set(String(key.value), key.range[0])
      }
      fields.set(i, keys)
    })
  }
  try {
    // Reject circular aliases and give repeated rows distinct object identities.
    const decoded = doc.toJS({ maxAliasCount: 32 })
    return JSON.parse(JSON.stringify(decoded, (_, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error()
      return value
    }))
  } catch {
    throw issue('INVALID_DATA_YAML', 'project', 'Expected finite values and bounded, non-circular YAML aliases.', { file })
  }
}

function yamlParser(root: string, file: string): typeof import('yaml') {
  try {
    const project = createRequire(resolve(root, 'package.json'))
    if (/^2\./.test(project('yaml/package.json').version)) return project('yaml')
  } catch { /* Do not include host resolution paths. */ }
  throw issue('MISSING_DATA_YAML', 'config', 'YAML data requires the optional yaml@2 parser.', {
    file, hint: 'Install yaml@2 in this project or use JSON.',
  })
}

async function sourceText(root: string, file: string) {
  const path = join(root, file)
  try {
    const local = relative(await realpath(root), await realpath(path)).split(sep).join('/')
    if (local === file && (await stat(path)).isFile()) return await readFile(path, 'utf8')
  } catch { /* Keep host filesystem paths private. */ }
  throw issue('INVALID_DATA_SOURCE', 'project', 'Expected a readable regular file inside the project.', {
    file, hint: 'Check the source path, its casing and any symbolic links.',
  })
}

function validId(id: unknown): id is number | string {
  return typeof id === 'string' ? id.length > 0 && id === id.trim() : Number.isSafeInteger(id)
}

export async function readData(root: string, config: unknown) {
  const entries = declarations(config)
  const data: RecordData = {}
  const targets = new Set(entries.flatMap(e => Object.values(e.references)))
  const collections = new Map<string, {
    source: string
    records: RecordData[]
    summaries: RecordData[]
    ids: Map<string | number, number>
    at: (i: number, field: string) => ReturnType<typeof location>
  }>()
  for (const { name, source, references } of entries) {
    const text = await sourceText(root, source)
    const fields: Fields = new Map()
    const value = /\.json$/i.test(source) ? parseJson(text, source, fields)
      : parseYaml(text, source, yamlParser(root, source), 0, fields)
    data[name] = value
    const linked = targets.has(name) || Object.keys(references).length > 0
    if (!Array.isArray(value)) {
      if (linked) throw issue('INVALID_DATA_RECORD', 'project', `Expected a list of records for "data.${name}".`, { file: source })
      continue
    }
    const ids = new Map<string | number, number>()
    const at = (i: number, field: string) => {
      const row = fields.get(i)
      return location(source, text, row?.get(field) ?? row?.values().next().value)
    }
    for (const [i, row] of value.entries()) {
      if (!record(row)) {
        if (linked) throw issue('INVALID_DATA_RECORD', 'project', `Expected an object at ${name}[${i}].`, { file: source })
        continue
      }
      if (linked && (Object.hasOwn(row, 'references') || Object.hasOwn(row, 'referencedBy')))
        throw issue('RESERVED_DATA_FIELD', 'project', `${name}[${i}] already owns a generated relation field.`, {
          ...at(i, Object.hasOwn(row, 'references') ? 'references' : 'referencedBy'),
          hint: 'Rename references or referencedBy before adding a relation.',
        })
      if (!Object.hasOwn(row, 'id') && !targets.has(name)) continue
      const id = row.id
      if (!validId(id)) throw issue('INVALID_DATA_ID', 'project',
        `Expected a nonempty string or safe integer at ${name}[${i}].id.`, at(i, 'id'))
      const first = ids.get(id)
      if (first !== undefined) throw issue('DUPLICATE_DATA_ID', 'project', `Duplicate ID at ${name}[${i}].id.`, {
        ...at(i, 'id'), related: [{ ...at(first, 'id'), message: `First defined at ${name}[${first}].id.` }],
      })
      ids.set(id, i)
    }
    if (linked) collections.set(name, { source, records: value, summaries: value.map(row => ({ ...row })), ids, at })
  }

  // Snapshot all summaries before adding either side of any relationship.
  // Mutual references stay shallow and all arrays retain author order.
  for (const { name, references } of entries) {
    const from = collections.get(name)
    if (!from) continue
    const relations = Object.entries(references)
    if (!relations.length) continue
    for (const target of new Set(Object.values(references))) {
      for (const row of collections.get(target)!.records) {
        const links = (row.referencedBy ??= {}) as RecordData
        links[name] = []
      }
    }
    from.records.forEach((row, i) => {
      const links: RecordData = {}
      for (const [field, target] of relations) {
        const id = Object.hasOwn(row, field) ? row[field] : null
        if (id == null) {
          links[field] = null
          continue
        }
        const to = collections.get(target)!
        const index = validId(id) ? to.ids.get(id) : undefined
        if (index === undefined)
          throw issue('UNKNOWN_DATA_REFERENCE', 'project', `${name}[${i}].${field} does not match an ID in "${target}".`, {
            ...from.at(i, field), related: [{ file: to.source, message: 'Declared target data.' }],
            hint: 'Use an existing ID of the same type or omit the optional reference.',
          })
        links[field] = to.summaries[index]
        const incoming = (to.records[index].referencedBy as Record<string, RecordData[]>)[name]
        if (incoming.at(-1) !== from.summaries[i]) incoming.push(from.summaries[i])
      }
      row.references = links
    })
  }
  return { data, sources: entries.map(entry => entry.source) }
}
