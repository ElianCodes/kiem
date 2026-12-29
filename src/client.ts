import type { Diagnostic } from './diagnostic.js'

// Only production page bundles define these constants. Dev, the playground
// and direct imports of mount() must handle markup we haven't seen yet.
export const clientFeatures = [
  'value', 'show', 'compare', 'step', 'toggle', 'assign',
  'modelText', 'modelSelect', 'modelCheckbox', 'modelRadio', 'modelNumber', 'modelReset',
] as const
export type ClientFeature = typeof clientFeatures[number]
declare global {
  interface ImportMeta extends Partial<Record<`kiem_${ClientFeature}`, boolean>> {}
}
const hasValue = import.meta.kiem_value !== false
const hasShow = import.meta.kiem_show !== false
const hasCompare = import.meta.kiem_compare !== false
const hasStep = import.meta.kiem_step !== false
const hasToggle = import.meta.kiem_toggle !== false
const hasAssign = import.meta.kiem_assign !== false
const hasClick = hasStep || hasToggle || hasAssign
const hasText = import.meta.kiem_modelText !== false
const hasSelect = import.meta.kiem_modelSelect !== false
const hasCheckbox = import.meta.kiem_modelCheckbox !== false
const hasRadio = import.meta.kiem_modelRadio !== false
const hasNumber = import.meta.kiem_modelNumber !== false
const hasReset = import.meta.kiem_modelReset !== false
const hasModel = hasText || hasSelect || hasCheckbox || hasRadio || hasNumber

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

function readJSON(source: string, attribute: string, code: string): unknown {
  try {
    return JSON.parse(source)
  } catch {
    throw new StateError(code, `Invalid JSON in ${attribute}`)
  }
}

function scalar(value: unknown): value is State[string] {
  return typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)
}

export function parseState(json: string): State {
  const value = readJSON(json, 'data-state', 'INVALID_STATE')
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
  const pattern = hasCompare
    ? /^(!?)\s*([a-zA-Z_$][\w$]*)(?:\s*(===|!==|<=?|>=?)\s*([\s\S]*))?$/
    : /^(!?)\s*([a-zA-Z_$][\w$]*)$/
  const match = pattern.exec(source.trim())
  if (!match || (match[1] && match[3]))
    throw new StateError('INVALID_SHOW', 'Expected a key, !key or a single comparison in data-show')
  const [, negate, key, op, rhs] = match
  if (!hasCompare || !op) return { key, op: negate }
  const value = readJSON(rhs, 'data-show', 'INVALID_SHOW')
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
  if (!hasCompare || !op || op === '!') return op === '!' ? () => !state[key] : () => !!state[key]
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
  state: State, key: string, tag: string, type: string, multiple = false, hasValueAttribute = false,
): 'text' | 'checkbox' | 'radio' | 'number' {
  assertKey(state, key)
  const kind = type.toLowerCase()
  const input = tag === 'input'
  const text = (hasSelect && tag === 'select' && !multiple) || hasText && (tag === 'textarea' ||
    (input && ['', 'text', 'search', 'email', 'tel', 'url'].includes(kind)))
  if (text && typeof state[key] === 'string') return 'text'
  if (hasRadio && input && kind === 'radio' && hasValueAttribute && typeof state[key] === 'string') return 'radio'
  if (hasCheckbox && input && kind === 'checkbox' && typeof state[key] === 'boolean') return 'checkbox'
  if (hasNumber && input && (kind === 'number' || kind === 'range') && typeof state[key] === 'number') return 'number'
  throw new StateError('INVALID_MODEL', `data-model="${key}" does not match <${tag}${kind ? ' type="' + kind + '"' : ''}>. Use a string for text, single select or radio with a value, a number for number or range, and a boolean for checkbox.`)
}

// Parse once. No part of a directive is executed as JavaScript.
export function parseAction(state: State, source: string): () => void {
  const assignment = hasToggle || hasAssign
  const pattern = assignment ? /^([\w$]+)\s*(\+\+|--|=\s*(.+))$/ : /^([\w$]+)\s*(\+\+|--)$/
  const match = pattern.exec(source.trim())
  if (!match) throw new StateError('INVALID_ACTION', `Invalid data-on-click action "${source}"`)
  const key = match[1]!
  const op = match[2]!
  assertKey(state, key)
  if (hasStep && (!assignment || op === '++' || op === '--')) {
    if (typeof state[key] !== 'number') throw new StateError('INVALID_ACTION', `Expected a number for "${key}"`)
    const delta = op === '++' ? 1 : -1
    return () => {
      state[key] = Number(state[key]) + delta
    }
  }
  const rhs = match[3]?.trim() ?? ''
  if (hasToggle && rhs.startsWith('!') && rhs.slice(1).trim() === key) {
    if (typeof state[key] !== 'boolean') throw new StateError('INVALID_ACTION', `Expected a boolean for "${key}"`)
    return () => {
      state[key] = !state[key]
    }
  }
  if (!hasAssign) throw new StateError('INVALID_ACTION', 'Unexpected assignment')
  const literal = readJSON(rhs, 'data-on-click', 'INVALID_ACTION')
  if (typeof literal !== typeof state[key] || (typeof literal === 'number' && !Number.isFinite(literal))) {
    throw new StateError('INVALID_ACTION', `Invalid assignment to "${key}"`)
  }
  return () => {
    state[key] = literal as State[string]
  }
}

// Compare with HTML defaults before the first effect overwrites live values.
// Use the browser's own normalization for e.g. range midpoints and email spaces.
function edited(node: Element): boolean {
  if (hasSelect && node.localName === 'select') {
    const select = node as HTMLSelectElement
    const options = [...select.options]
    let index = options.findLastIndex(option => option.defaultSelected)
    if (index < 0 && select.size <= 1)
      index = options.findIndex(option => !option.disabled && !option.closest('optgroup[disabled]'))
    return select.selectedIndex !== index
  }
  const input = node as HTMLInputElement
  if ((!hasText && !hasNumber) || (hasCheckbox && input.type === 'checkbox') || (hasRadio && input.type === 'radio'))
    return input.checked !== input.defaultChecked
  if (hasNumber && input.validity.badInput) return true
  if (input.value === input.defaultValue) return false
  // Some DOMs expose an out-of-bounds initial midpoint. It cannot be a slider edit.
  if (hasNumber && input.type === 'range' && !input.validity.valid) return false
  const copy = input.cloneNode() as HTMLInputElement
  copy.value = input.defaultValue
  return input.value !== copy.value
}

const mounted = new WeakSet<Element>()
const directives = [
  hasValue && '[data-value]', hasShow && '[data-show]',
  hasModel && '[data-model]', hasClick && '[data-on-click]',
].filter(Boolean).join(',')

function bind(scope: Element): void {
  if (mounted.has(scope)) return
  const initial = parseState(scope.getAttribute('data-state')!)
  const state = hasReset ? { ...initial } : initial
  const defaults = hasReset ? new Map<HTMLFormElement, Set<string>>() : undefined
  const effects: Array<() => void> = []
  const listeners: Array<() => void> = []
  const update = () => effects.forEach((effect) => effect())

  for (const node of [scope, ...scope.querySelectorAll(directives)]) {
    if (node.closest('[data-state]') !== scope) continue
    const value = hasValue ? node.getAttribute('data-value') : null
    const show = hasShow ? node.getAttribute('data-show') : null
    const action = hasClick ? node.getAttribute('data-on-click') : null
    const model = hasModel ? node.getAttribute('data-model') : null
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
      if (defaults && input.form) {
        const form = input.form
        if (!defaults.has(form)) defaults.set(form, new Set())
        defaults.get(form)!.add(model)
      }
      const read = () => {
        if (hasRadio && kind === 'radio' && !input.checked) return false
        if (hasNumber && kind === 'number' && !Number.isFinite(input.valueAsNumber)) return false
        state[model] = hasCheckbox && kind === 'checkbox' ? input.checked
          : hasNumber && kind === 'number' ? input.valueAsNumber : input.value
        return true
      }
      // Read all edits in document order before updating any bound control.
      const changed = edited(node)
      if (changed) read()
      let draft = changed
      effects.push(() => {
        // Writing "12" over "12.0" while typing changes where the next digit goes.
        // Keep an unfinished edit on mount and preserve equivalent numbers on every update.
        if (hasNumber && kind === 'number') {
          const value = input.valueAsNumber
          const unfinished = draft && !Number.isFinite(value)
          draft = false
          if (unfinished || value === state[model]) return
        }
        if (hasCheckbox && kind === 'checkbox') input.checked = Boolean(state[model])
        else if (hasRadio && kind === 'radio') input.checked = input.value === state[model]
        else if (input.value !== String(state[model])) input.value = String(state[model])
      })
      const sync = () => { if (read()) update() }
      listeners.push(() => input.addEventListener('input', sync))
      listeners.push(() => input.addEventListener('change', () => {
        if (hasNumber && kind === 'number' && !Number.isFinite(input.valueAsNumber)) input.value = String(state[model])
        else sync()
      }))
    }
  }

  // Validate the entire scope before attaching any listeners, so a failed mount can be retried.
  update()
  for (const listen of listeners) listen()
  if (defaults) for (const [form, keys] of defaults) {
    // The browser resets controls after dispatching this cancelable event.
    // Restore only the model keys belonging to this form, once per scope.
    form.addEventListener('reset', event => queueMicrotask(() => {
      if (event.defaultPrevented) return
      for (const key of keys) state[key] = initial[key]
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
