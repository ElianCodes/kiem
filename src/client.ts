import type { Diagnostic } from './diagnostic.js'

// Keep the browser entry self-contained. Programmatic mount() may also run
// against newly inserted markup that the build never saw.
export class StateError extends Error {
  readonly diagnostic: Diagnostic
  constructor(code: string, message: string) {
    super(message)
    this.name = 'Kiem[' + code + ']'
    this.diagnostic = { code, message, phase: 'client', severity: 'error' }
  }
}

// Shared by the build checks and the opt-in browser module.
export type State = Record<string, string | boolean | number>

function readJSON(source: string, attribute: string): unknown {
  try {
    return JSON.parse(source)
  } catch {
    const code = attribute === 'data-state' ? 'INVALID_STATE' : attribute === 'data-show' ? 'INVALID_SHOW' : 'INVALID_ACTION'
    throw new StateError(code, `Invalid JSON in ${attribute}`)
  }
}

function scalar(value: unknown): value is State[string] {
  return typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)
}

export function parseState(json: string): State {
  const value = readJSON(json, 'data-state')
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new StateError('INVALID_STATE', 'data-state requires a JSON object')
  }
  for (const [key, initial] of Object.entries(value)) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(key) || ['__proto__', 'prototype', 'constructor'].includes(key)) {
      throw new StateError('INVALID_STATE', `Invalid data-state key "${key}"`)
    }
    if (!scalar(initial)) {
      throw new StateError('INVALID_STATE', `Expected a string, boolean or number for data-state key "${key}"`)
    }
  }
  return value as State
}

export function assertKey(state: State, key: string): void {
  if (!Object.hasOwn(state, key)) throw new StateError('UNKNOWN_STATE_KEY', `Unknown data-state key "${key}"`)
}

// Check literal syntax even in templates whose state is supplied by a parent
// or a request. Only the right operand is JSON. Never evaluate template code.
export function readCondition(source: string) {
  const match = /^(!?)\s*([a-zA-Z_$][\w$]*)(?:\s*(===|!==|<=?|>=?)\s*([\s\S]*))?$/.exec(source.trim())
  if (!match || (match[1] && match[3]))
    throw new StateError('INVALID_SHOW', 'Expected a key, !key or a single comparison in data-show')
  const [, negate, key, op, rhs] = match
  if (!op) return { key, op: negate }
  const value = readJSON(rhs, 'data-show')
  if (!scalar(value))
    throw new StateError('INVALID_SHOW', 'Expected a string, boolean or finite number')
  if (op !== '===' && op !== '!==' && typeof value !== 'number')
    throw new StateError('INVALID_SHOW', 'Expected a number after ' + op)
  return { key, op, value }
}

// Bind once per element. Read the current value on every update.
export function parseShow(state: State, source: string): () => boolean {
  const { key, op, value } = readCondition(source)
  assertKey(state, key)
  if (!op) return () => !!state[key]
  if (op === '!') return () => !state[key]
  if (typeof value !== typeof state[key])
    throw new StateError('INVALID_SHOW', `Cannot compare ${typeof state[key]} "${key}" with ${typeof value}`)
  if (op === '===') return () => state[key] === value
  if (op === '!==') return () => state[key] !== value
  const limit = value as number
  if (op === '<') return () => (state[key] as number) < limit
  if (op === '>') return () => (state[key] as number) > limit
  if (op === '<=') return () => (state[key] as number) <= limit
  return () => (state[key] as number) >= limit
}

export function assertModel(
  state: State, key: string, tag: string, type: string, multiple = false, hasValue = false,
): 'text' | 'checkbox' | 'radio' | 'number' {
  assertKey(state, key)
  const kind = type.toLowerCase()
  const input = tag === 'input'
  const text = tag === 'textarea' || (tag === 'select' && !multiple) ||
    (input && ['', 'text', 'search', 'email', 'tel', 'url'].includes(kind))
  if (text && typeof state[key] === 'string') return 'text'
  if (input && kind === 'radio' && hasValue && typeof state[key] === 'string') return 'radio'
  if (input && kind === 'checkbox' && typeof state[key] === 'boolean') return 'checkbox'
  if (input && (kind === 'number' || kind === 'range') && typeof state[key] === 'number') return 'number'
  throw new StateError('INVALID_MODEL', `data-model="${key}" does not match <${tag}${kind ? ' type="' + kind + '"' : ''}>. Use a string for text, single select or radio with a value, a number for number or range, and a boolean for checkbox.`)
}

// Parse once. No part of a directive is executed as JavaScript.
export function parseAction(state: State, source: string): () => void {
  const match = /^([\w$]+)\s*(\+\+|--|=\s*(.+))$/.exec(source.trim())
  if (!match) throw new StateError('INVALID_ACTION', `Invalid data-on-click action "${source}"`)
  const key = match[1]!
  const op = match[2]!
  assertKey(state, key)
  if (op === '++' || op === '--') {
    if (typeof state[key] !== 'number') throw new StateError('INVALID_ACTION', `Expected a number for "${key}"`)
    const delta = op === '++' ? 1 : -1
    return () => {
      state[key] = Number(state[key]) + delta
    }
  }
  const rhs = match[3]!.trim()
  if (rhs.startsWith('!') && rhs.slice(1).trim() === key) {
    if (typeof state[key] !== 'boolean') throw new StateError('INVALID_ACTION', `Expected a boolean for "${key}"`)
    return () => {
      state[key] = !state[key]
    }
  }
  const literal = readJSON(rhs, 'data-on-click')
  if (typeof literal !== typeof state[key] || (typeof literal === 'number' && !Number.isFinite(literal))) {
    throw new StateError('INVALID_ACTION', `Invalid assignment to "${key}"`)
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
  const defaults = new Map<HTMLFormElement, Map<string, State[string]>>()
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
        throw new StateError('INVALID_STATE_BINDING', 'data-value requires a text-only element')
      }
      effects.push(() => {
        const text = String(state[value])
        if (node.textContent !== text) node.textContent = text
      })
    }
    if (show !== null) {
      const visible = parseShow(state, show)
      effects.push(() => node.toggleAttribute('hidden', !visible()))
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
      const kind = assertModel(state, model, node.localName, node.getAttribute('type') ?? '',
        node.hasAttribute('multiple'), node.hasAttribute('value'))
      const input = node as HTMLInputElement
      const form = input.form
      if (form) {
        if (!defaults.has(form)) defaults.set(form, new Map())
        defaults.get(form)!.set(model, state[model])
      }
      effects.push(() => {
        if (kind === 'checkbox') input.checked = Boolean(state[model])
        else if (kind === 'radio') input.checked = input.value === state[model]
        else if (input.value !== String(state[model])) input.value = String(state[model])
      })
      const sync = () => {
        if (kind === 'radio' && !input.checked) return
        if (kind === 'number' && !Number.isFinite(input.valueAsNumber)) return
        state[model] = kind === 'checkbox' ? input.checked : kind === 'number' ? input.valueAsNumber : input.value
        update()
      }
      listeners.push(() => input.addEventListener('input', sync))
      listeners.push(() => input.addEventListener('change', () => {
        if (kind === 'number' && !Number.isFinite(input.valueAsNumber)) input.value = String(state[model])
        else sync()
      }))
    }
  }

  // Validate the entire scope before attaching any listeners, so a failed mount can be retried.
  update()
  for (const listen of listeners) listen()
  for (const [form, values] of defaults) {
    // The browser resets controls after dispatching this cancelable event.
    // Restore only the model keys belonging to this form, once per scope.
    form.addEventListener('reset', event => queueMicrotask(() => {
      if (event.defaultPrevented) return
      for (const [key, value] of values) state[key] = value
      update()
    }))
  }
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
