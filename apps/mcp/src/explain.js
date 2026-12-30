// Reviewed, synthetic examples. Code alone cannot supply an edit for a project.
const show = (state, condition) =>
  `<div data-state='${JSON.stringify(state)}'><p data-show="${condition}">Ready</p></div>`
const counter = show({ drops: 1 }, 'drops > 0')
const example = (cause, before, after, data = {}) => ({ cause, before, after, data })
const property = [
  example('A list and its current item have different fields. Test with at least one row.',
    '<li data-each="post of posts">{{ posts.title }}</li>',
    '<li data-each="post of posts">{{ post.title }}</li>', { posts: [{ title: 'Garden' }] }),
  example('A render binding reads page data. A same-name loader field can pass checking but leave aria-expanded stale after a click. Native disclosure keeps visibility and accessibility synchronized.',
    `<div data-state='{"open":false}'><button data-bind-aria-expanded="open" data-on-click="open = !open">Menu</button><nav data-show="open">Links</nav></div>`,
    '<details><summary>Menu</summary><nav>Links</nav></details>'),
]

function guide(code, phase) {
  switch (code) {
    case 'UNKNOWN_STATE_KEY':
      return {
        meaning: 'The nearest state object lacks the requested key. Check spelling and nested scopes.',
        examples: [example('The left-hand key must exist in the nearest data-state.',
          show({ drops: 1 }, 'drop > 0'), counter)],
        verify: 'Render the page and change drops across zero. Check which state scope owns the paragraph.',
      }
    case 'INVALID_SHOW':
      return {
        meaning: 'The data-show condition has invalid syntax or incompatible operand types.',
        examples: [phase === 'compile'
          ? example('The right-hand operand must be a supported literal. A second state key is not a literal.',
            show({ drops: 1, limit: 0 }, 'drops > limit'), show({ drops: 1, limit: 0 }, 'drops > 0'))
          : example('A numeric comparison needs a number in state. A quoted digit is a string.',
            show({ drops: '1' }, 'drops > 0'), counter)],
        verify: 'Check the original condition first. Use a constant threshold only if that matches the intent. Try both sides of the comparison.',
      }
    case 'MISSING_STATE':
      return {
        meaning: 'This directive needs a state scope on the element or an ancestor.',
        examples: [example('The paragraph has no enclosing data-state.',
          '<p data-show="drops > 0">Ready</p>', counter)],
        verify: 'Render the complete page. Check the enclosing element after composing layouts and components.',
      }
    case 'UNKNOWN_PROPERTY':
      return phase === 'compile' ? {
        meaning: 'A template field does not match the declared content binding.',
        examples: [example('Check the declared PostSummary fields in the blog index, even with no published posts.',
          '<li data-each="post of posts">{{ post.titel }}</li>',
          '<li data-each="post of posts">{{ post.title }}</li>')],
        verify: 'Run kiem inspect --bindings src/pages/blog/index.kiem --json and kiem lint --json on the preset template.',
      } : {
        meaning: 'A requested property is absent from the render scope. Check the current loop item, loader data and client state separately.',
        examples: property,
        verify: 'Render with a real row and an empty collection. For a disclosure, toggle it using the keyboard and inspect its expanded state.',
      }
  }
}

export function explainError(inventory, identity, { code, phase }) {
  const { version, revision } = identity
  const records = inventory[version]
  if (!records || !Object.hasOwn(records, code)) return { ...identity, code, error: 'unknown_code' }
  const sources = records[code]
  const phases = Object.keys(sources).sort()
  const choices = phases.map(phase => {
    const { file, line } = sources[phase]
    return { phase, source: `https://github.com/Kiemlabs/kiem/blob/${revision}/${file}#L${line}` }
  })
  const common = { ...identity, code, phases, choices }
  if (phase && !phases.includes(phase)) return { ...common, error: 'unsupported_phase' }
  if (!phase && phases.length !== 1) return { ...common, error: 'ambiguous_phase' }
  const selected = choices.find(c => c.phase === (phase ?? phases[0]))
  const help = guide(code, selected.phase)
  return { ...common, ...selected, status: help ? 'explained' : 'registered', ...help }
}
