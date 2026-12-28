export function load() {
  return {
    home: 'page',
    guide: null,
    steps: [
      { link: '/guide/#data', label: 'Load a schedule', detail: 'Turn TypeScript data into a list of talks at build time.' },
      { link: '/guide/#state', label: 'Add local state', detail: 'Count raised hands for each talk with independent counters.' },
      { link: '/guide/#checks', label: 'Set a JS budget', detail: 'Fail a check when a page exceeds its limit.' },
    ],
  }
}
