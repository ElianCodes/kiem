// Shared by the build checks and the opt-in browser module.
export type State = Record<string, string | boolean | number>

function readJSON(source: string, attribute: string): unknown {
  try {
    return JSON.parse(source)
  } catch {
    throw new Error(`Invalid JSON in ${attribute}`)
  }
}

export function parseState(json: string): State {
  const value = readJSON(json, 'data-state')
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('data-state requires a JSON object')
  }
  for (const [key, initial] of Object.entries(value)) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(key) || ['__proto__', 'prototype', 'constructor'].includes(key)) {
      throw new Error(`Invalid data-state key "${key}"`)
    }
    if (typeof initial !== 'string' && typeof initial !== 'boolean' && !Number.isFinite(initial)) {
      throw new Error(`Expected a string, boolean or number for data-state key "${key}"`)
    }
  }
  return value as State
}

export function assertKey(state: State, key: string): void {
  if (!Object.hasOwn(state, key)) throw new Error(`Unknown data-state key "${key}"`)
}

export function assertModel(state: State, key: string, tag: string, type: string): void {
  assertKey(state, key)
  const kind = type.toLowerCase()
  const text = tag === 'textarea' || (tag === 'input' && (!kind || kind === 'text'))
  const checkbox = tag === 'input' && kind === 'checkbox'
  if ((text && typeof state[key] === 'string') || (checkbox && typeof state[key] === 'boolean')) return
  throw new Error('data-model requires a text field with string state or a checkbox with boolean state')
}

// Parse once. No part of a directive is executed as JavaScript.
export function parseAction(state: State, source: string): () => void {
  const match = /^([\w$]+)\s*(\+\+|--|=\s*(.+))$/.exec(source.trim())
  if (!match) throw new Error(`Invalid data-on-click action "${source}"`)
  const key = match[1]!
  const op = match[2]!
  assertKey(state, key)
  if (op === '++' || op === '--') {
    if (typeof state[key] !== 'number') throw new Error(`Expected a number for "${key}"`)
    const delta = op === '++' ? 1 : -1
    return () => {
      state[key] = Number(state[key]) + delta
    }
  }
  const rhs = match[3]!.trim()
  if (rhs.startsWith('!') && rhs.slice(1).trim() === key) {
    if (typeof state[key] !== 'boolean') throw new Error(`Expected a boolean for "${key}"`)
    return () => {
      state[key] = !state[key]
    }
  }
  const literal = readJSON(rhs, 'data-on-click')
  if (typeof literal !== typeof state[key] || (typeof literal === 'number' && !Number.isFinite(literal))) {
    throw new Error(`Invalid assignment to "${key}"`)
  }
  return () => {
    state[key] = literal as State[string]
  }
}

const mounted = new WeakSet<Element>()
const directives = '[data-value],[data-show],[data-model],[data-on-click]'

function bind(scope: Element): void {
  if (mounted.has(scope)) return
  const state = parseState(scope.getAttribute('data-state')!)
  const effects: Array<() => void> = []
  const listeners: Array<() => void> = []
  const update = () => effects.forEach((effect) => effect())

  for (const node of [scope, ...scope.querySelectorAll(directives)]) {
    if (node.closest('[data-state]') !== scope) continue
    const value = node.getAttribute('data-value')
    const show = node.getAttribute('data-show')
    const action = node.getAttribute('data-on-click')
    const model = node.getAttribute('data-model')
    if (value !== null) {
      assertKey(state, value)
      if (node.childElementCount || node.matches('script,style')) {
        throw new Error('data-value requires a text-only element')
      }
      effects.push(() => {
        const text = String(state[value])
        if (node.textContent !== text) node.textContent = text
      })
    }
    if (show !== null) {
      assertKey(state, show)
      effects.push(() => node.toggleAttribute('hidden', !state[show]))
    }
    if (action !== null) {
      const run = parseAction(state, action)
      listeners.push(() =>
        node.addEventListener('click', () => {
          run()
          update()
        }),
      )
    }
    if (model !== null) {
      assertModel(state, model, node.localName, node.getAttribute('type') ?? '')
      const input = node as HTMLInputElement
      const checkbox = input.type === 'checkbox'
      effects.push(() => {
        if (checkbox) input.checked = Boolean(state[model])
        else if (input.value !== state[model]) input.value = String(state[model])
      })
      listeners.push(() =>
        input.addEventListener('input', () => {
          state[model] = checkbox ? input.checked : input.value
          update()
        }),
      )
    }
  }

  // Validate the entire scope before attaching any listeners, so a failed mount can be retried.
  update()
  for (const listen of listeners) listen()
  mounted.add(scope)
}

export function mount(root: Document | Element): void {
  if ('matches' in root && root.matches('[data-state]')) bind(root)
  for (const scope of root.querySelectorAll('[data-state]')) bind(scope)
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mount(document), { once: true })
  } else mount(document)
}
