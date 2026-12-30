import { readFileSync } from 'node:fs'

// These reviewed examples are public. The links in the guide are the inputs to
// both suites so a changed report, fixture or proposed correction fails the test.
export const release = {
  version: '0.0.1-alpha.12', revision: '57aa488005960d4e0bc1399826ba33679774fff2',
}
export const reports = [
  {
    id: 'binding', steps: 'Open the preview.',
    inputs: { template: '<h1>{{ titel }}</h1>', data: '{"title":"Basil 🌱"}', css: 'h1 { color: teal }', motion: true },
    diagnostic: { code: 'UNKNOWN_PROPERTY', file: 'index.kiem', line: 1, column: 8, endColumn: 13 },
    edit: { field: 'template', before: 'titel', after: 'title' },
    expected: 'Basil 🌱',
  },
  {
    id: 'data', steps: 'Open the Data tab.',
    inputs: { template: '<h1>{{ title }}</h1>', data: '{"title":"Mint",}', css: 'h1 { color: green }' },
    diagnostic: { code: 'INVALID_JSON', file: 'data.json', line: 1, column: 17 },
    edit: { field: 'data', before: ',}', after: '}' },
    expected: 'Mint',
  },
  {
    id: 'click', steps: 'Start at 0. Click Add one once.',
    inputs: {
      template: `<main data-state='{"count":0}'><button data-on-click="count--">Add one</button><output data-value="count">0</output></main>`,
      data: '{}', css: 'output { margin-left: 1rem }',
    },
    edit: { field: 'template', before: 'count--', after: 'count++' },
    actual: '-1', expected: '1',
  },
]

export function candidate({ inputs, edit: { field, before, after } }) {
  if (inputs[field].split(before).length !== 2) throw Error('Expected one exact source match')
  return { ...inputs, [field]: inputs[field].replace(before, after) }
}

export function evidence(id) {
  const guide = readFileSync(new URL('../../docs/build-with-ai.md', import.meta.url), 'utf8')
  const href = kind => {
    const prefix = '[' + id + '-' + kind + ']: '
    const row = guide.split('\n').find(line => line.startsWith(prefix))
    if (!row) throw Error('Missing guide link ' + prefix)
    return row.slice(prefix.length)
  }
  return { original: href('original'), proposed: href('proposed') }
}
