// Kiem 0.0.1-alpha.8. Build the project and run kiem check --json.
// Take jsBytes and sum stylesheets[].bytes on /. Skip request-rendered pages.
// Kiemlabs/examples @ 03080f56. Starter revisions appear beside their rows.
const sizes: Record<string, [number, number] | null> = {
  'starter-blog': [0, 2527], // eab62f14
  'starter-docs': [720, 3708], // cbe142ec
  'starter-portfolio': [0, 2932], // e5f6c5cb
  'starter-i18n': [0, 2366], // 78a90fd5
  'starter-business': [0, 3483], // 9953f3d6
  'starter-saas': [0, 5481], // 33eedf0d
  'starter-shop': [0, 4587], // e2a6de7e
  'demos/accessibility': [0, 3195],
  'demos/api': [0, 2331],
  'demos/content': [0, 2331],
  'demos/errors': [0, 2331],
  'demos/forms': [0, 2331],
  'demos/i18n': [0, 2331],
  'demos/images': [0, 2457],
  'demos/motion': [0, 5885],
  'demos/progressive-enhancement': [1040, 2331],
  'demos/redirects': [0, 2331],
  'demos/rendering': [0, 2397],
  'demos/seo': [0, 2331],
  'demos/state': [4758, 2401],
  'demos/view-transitions': [0, 3335],
  'demos/zero-js': [0, 2412],
  'integrations/cloudflare': [0, 2305],
  'integrations/database': null,
  'integrations/docker': [0, 2427],
  'integrations/headless-cms': [0, 2145],
  'integrations/mcp': [0, 2643],
  'integrations/netlify': [0, 2478],
  'integrations/node': [0, 2396],
  'integrations/tailwind': [0, 7376],
  'integrations/testing': [0, 2645],
  'integrations/vercel': [0, 2611],
  'starter-lichtlijn': [2359, 10911], // 39755939
  'starter-nachtlijn': [2299, 14503], // 47ab7836
}

export function budget(id: string) {
  const size = sizes[id]
  if (size === undefined) throw Error('Missing gallery measurement for ' + id)
  if (size === null) return 'Request page · size varies'
  return 'JS ' + size[0].toLocaleString('en') + ' B · CSS ' + size[1].toLocaleString('en') + ' B'
}
