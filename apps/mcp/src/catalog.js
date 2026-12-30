import { explainError } from './explain.js'
import { pageText } from '../../../scripts/docs/text.mjs'

const words = text => text.toLowerCase().match(/\.?[\w-]+(?:\.\w+)*/g) ?? []
const ignored = new Set('a an the of to in into my how do i on is from put for with when it can and which see'.split(' '))

// Keep later clarifications out of immutable release text and ranking. Each
// note applies to one reviewed revision and cites its own source.
function guidance(index, id) {
  if (index.revision !== '430c23248dd463d2cdbfe5bd7e51ffa65d691d83' || id !== 'cli#check') return {}
  return {
    notes: [
      { kind: 'limitation', source: 'https://github.com/Kiemlabs/kiem/issues/45',
        text: 'This release counts inline JSON-LD toward the JavaScript budget, even in static HTML.' },
      { kind: 'proposal', source: 'https://github.com/Kiemlabs/kiem/issues/47',
        text: 'Generating structured data from a loader was proposed separately. This release has no such helper.' },
    ],
  }
}
function transpose(word, terms) {
  if (!/^[a-z]{4,32}$/.test(word)) return false
  for (let i = 1; i < word.length; i++) {
    if (terms.includes(word.slice(0, i - 1) + word[i] + word[i - 1] + word.slice(i + 1))) return true
  }
  return false
}

function prepare(index) {
  const rows = index.pages.flatMap(page => page.sections.map(s => {
    const [tasks, terms] = s.terms.split('|')
    const fields = [tasks, s.title, page.title, terms].map(words)
    const excerpt = s.markdown.split('\n').slice(1).join(' ').trim().slice(0, 240)
    const { id, title, section, url, related, context, kind, scope } = s
    return { fields, result: { id, topic: page.id, section, title, url, source: page.source,
      related, context, kind, scope, excerpt, ...guidance(index, id) } }
  }))
  return { ...index, rows }
}

function score(fields, query) {
  let total = 0
  for (const word of query) {
    const exact = fields.findIndex(f => f.includes(word))
    if (exact >= 0) total += [10, 6, 3, 2][exact]
    else if (/^(--|data-)|_/.test(word)) return 0
    else if (fields[0].some(t => t.startsWith(word)) || transpose(word, fields[0])) total += 4
    else if (fields.some(f => f.some(t => t.startsWith(word)))) total++
    else return 0
  }
  return total
}

export function catalog(indexes, diagnostics = {}, examples = {}) {
  const available = new Map()
  for (const index of indexes) {
    if (index.schema !== 1 || available.has(index.version)) throw Error('Invalid snapshot ' + index.version)
    available.set(index.version, prepare(index))
  }
  // Release order comes from versions, never arrival order or package.json.
  const versions = [...available.keys()].filter(v => v !== 'main')
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  const supported = [...versions, 'main']
  return (tool, args) => {
    const requested = args.version ?? null
    const version = requested === null ? versions[0] : requested.replace(/^v(?=\d)/, '')
    const index = available.get(version)
    if (!index) return { error: 'unsupported_version', requested, supported }
    const selection = requested === null ? 'default-release' : version === 'main' ? 'development' : 'explicit-release'
    const identity = { requested, version, revision: index.revision, defaulted: requested === null, selection }
    if (args.revision && args.revision !== index.revision)
      return { ...identity, error: 'revision_mismatch', requestedRevision: args.revision }
    if (tool === 'explain_error') return explainError(diagnostics, identity, args)
    if (tool === 'get_examples') {
      const set = examples[version]
      if (!set || set.revision !== index.revision) return { ...identity, error: 'examples_unavailable' }
      const query = words(args.query).filter(word => !ignored.has(word))
      const rank = ({ id, title }) => id === query[0] ? 100 : query.filter(word => words(title).includes(word)).length
      const results = set.recipes.filter(({ id, title, terms }) => {
        const labels = words(id + ' ' + title + ' ' + terms)
        return query.length && query.every(word => labels.includes(word))
      }).sort((a, b) => rank(b) - rank(a)).slice(0, args.limit ?? 3)
        .map(({ terms, ...example }) => example)
      return { ...identity, results, ...(!results.length && { status: 'no_documented_match' }) }
    }
    if (tool === 'search_docs') {
      const query = words(args.query).filter(w => !ignored.has(w))
      // Match a full topic ID ahead of incidental mentions, preserving section order.
      const slug = args.query.trim().toLowerCase()
      const results = index.rows.map(({ result, fields }) => ({
        result, score: result.topic === slug ? 20 : score(fields, query),
      }))
        .filter(row => row.score > 0).sort((a, b) => b.score - a.score)
        .slice(0, args.limit ?? 5).map(row => row.result)
      return { ...identity, results, ...(!results.length && { status: 'no_documented_match' }) }
    }
    const [topic, fragment] = args.topic.split('#')
    if (fragment && args.section && fragment !== args.section) return { ...identity, error: 'conflicting_section' }
    const page = index.pages.find(p => p.id === topic)
    if (!page) return { ...identity, error: 'unknown_topic' }
    const section = fragment ?? args.section
    if (!section) return { ...identity, topic, title: page.title, source: page.source, url: page.url,
      markdown: pageText(page), sections: page.sections.map(s => s.id) }
    const item = page.sections.find(s => s.section === section)
    if (!item) return { ...identity, error: 'unknown_section' }
    const { terms, ...content } = item
    return { ...identity, topic, source: page.source, ...content, ...guidance(index, item.id) }
  }
}
