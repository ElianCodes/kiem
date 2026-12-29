function tabs(items: [string, string][]) {
  return items.map(([id, label], index) => ({
    id, label, hidden: id === 'motion', selected: index === 0 ? 'true' : 'false', tabIndex: index === 0 ? 0 : -1,
  }))
}

export function load() {
  return {
    title: 'Playground · Kiem',
    description: 'Try Kiem in your browser. Edit a template, change its data and styles, and inspect the compiled HTML, syntax tree and diagnostics.',
    inputs: tabs([['template', 'index.kiem'], ['data', 'Data (JSON)'], ['css', 'CSS']]),
    outputs: tabs([['preview', 'Preview'], ['html', 'HTML'], ['motion', 'Motion CSS'], ['ast', 'AST'], ['diagnostics', 'Diagnostics']]),
  }
}
