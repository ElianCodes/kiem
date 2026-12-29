export function load() {
  return {
    motion: null,
    home: 'page',
    guide: null,
    docs: null,
    examples: null,
    steps: [
      { link: '/guide/#data', label: 'Load the talks', detail: 'Return the schedule from a TypeScript loader. Loop over it in a .kiem page.' },
      { link: '/guide/#state', label: 'Count raised hands', detail: 'Drop a counter into each talk. Each instance keeps its own count.' },
      { link: '/guide/#paths', label: 'Generate talk pages', detail: 'Use each talk’s slug to build a shareable URL with zero browser JavaScript.' },
    ],
  }
}
