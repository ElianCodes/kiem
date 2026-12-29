import type { Template } from './template.js'

type Span = { file: string; line: number; column: number; endColumn: number; origin?: 'generated' }
export type StateBinding = {
  tag: string
  key: string
  value?: string
  location: Span
  showKey?: Span
  inputType?: string
}

// Build-time facts belong to a template instance. Keep them out of the
// serialized render plans in Node and Worker deployments.
export const stateBindings = new WeakMap<Template, StateBinding[]>()
