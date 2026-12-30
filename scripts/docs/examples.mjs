import { readFileSync } from 'node:fs'
import { marked } from 'marked'
import { git, root } from './index.mjs'

// A separate build artifact. Never add later examples to frozen article text
// and never derive a filename from a search term or a Markdown caption.
export function exampleSet({ version, revision, pages }, read = version === 'main'
  ? path => readFileSync(root + path, 'utf8') : path => git('show', revision + ':' + path)) {
  const sources = new Map(pages.map(page => [page.id, page.source]))
  const sections = new Map(pages.flatMap(page => page.sections.map(s => [s.id, s.markdown])))
  function fence(section, caption, choose = () => true) {
    const matches = marked.lexer(sections.get(section)).filter(token =>
      token.type === 'code' && token.lang === caption && choose(token.text))
    if (matches.length !== 1 || !matches[0].text.trim()) throw Error('Expected one ' + caption + ' in ' + section)
    return matches[0].text + '\n'
  }
  function files(directory, paths) {
    return Object.fromEntries(paths.map(path => {
      const content = read('examples/' + directory + '/' + path)
      if (!content?.trim()) throw Error('Missing example file ' + path)
      return [path, content]
    }))
  }
  const recipes = []
  const browser = {
    counter: 'Native buttons and output. Use a module-capable browser for live updates.',
    visibility: 'HTML hidden and JavaScript modules. The comparison is Kiem syntax.',
    checkbox: 'Native checkbox and HTML hidden. Live binding needs JavaScript modules.',
    'static-loader': 'Ordinary HTML. No browser scripting required.',
    'native-form': 'Native form POST and email controls. Server validation still applies.',
    'static-json': 'Requires modules, FormData and fetch. Keep a working email link as fallback.',
    disclosure: 'Native details and summary. The enhancement uses modules and KeyboardEvent.key.',
    migration: 'Picture with img fallback. Layout falls back to one column without CSS container queries.',
    'list-binding': 'The loader runs during the build. No browser scripting required.',
  }
  function add(id, title, terms, topic, files, checks, behavior, manual, extra = {}) {
    const [page, anchor] = topic.split('#')
    const source = anchor ? sources.get(page) : 'https://github.com/Kiemlabs/kiem/tree/' + revision + '/examples/' + topic
    const directory = '.kiem/' + id
    const setup = { directory, context: 'In a fresh Kiem checkout at the returned revision, write the files relative to directory. Run commands from the checkout root.',
      commands: ['npm ci', 'npm run build', 'node bin/kiem.mjs check --root ' + directory,
        'node bin/kiem.mjs build --root ' + directory] }
    if (files['mock.mjs']) setup.commands.push('node ' + directory + '/mock.mjs')
    recipes.push({ id, title, terms, kind: 'runnable', topic, source, files, setup, behavior, browser: browser[id],
      verification: { status: 'ci-tested', checks, manual, realBrowser: false, deployedHost: false }, ...extra })
  }

  const schedule = {
    'src/pages/meetup.page.ts': fence('guide#data', 'ts src/pages/meetup.page.ts'),
    'src/components/Talk.kiem': fence('guide#components', 'kiem src/components/Talk.kiem'),
  }
  add('counter', 'Independent counters', 'click component state meetup button data-on-click reset', 'guide#state', {
    ...schedule,
    'src/pages/meetup.kiem': fence('guide#state', 'kiem src/pages/meetup.kiem', text => text.includes('<Counter')),
    'src/components/Counter.kiem': fence('guide#state', 'kiem src/components/Counter.kiem'),
  }, ['Build', 'Simulated DOM clicks and independent reset'],
  'The schedule and initial counts render as HTML. Updating counts needs the Kiem browser module.',
  'On /meetup/ use the keyboard to increment each count. Reset one and check that the other keeps its value.')
  add('visibility', 'Conditional visibility', 'data-show negative counter value warning water drops below zero comparison state toggle', 'state#visibility', {
    'src/pages/index.kiem': fence('state#visibility', 'kiem Water a seedling'),
  }, ['Build', 'Initial HTML', 'Simulated DOM drain and reset'],
  'HTML hidden gives the initial state. Numeric comparisons need Kiem support and the browser module for updates.',
  'Drain below zero, listen for a status update and reset.')
  add('checkbox', 'Checkbox and conditional field', 'data-model data-show input toggle', 'state#visibility', {
    'src/pages/index.kiem': fence('state#visibility', 'kiem A checkbox and a conditional field'),
  }, ['Build', 'Initial hidden field'], 'Keep the label and state scope together. Changes need the Kiem module.',
  'Toggle Add a guest with Space and check both messages.', { kind: 'partial', placement: 'Insert inside a page. The file is an isolated preview.' })
  add('static-loader', 'Static page with a loader', 'zero js component schedule meetup data-if data-each list talks', 'guide#components', {
    ...schedule,
    'src/pages/meetup.kiem': fence('guide#components', 'kiem src/pages/meetup.kiem'),
  }, ['Build', 'Two talks, one workshop label', '0 B direct JS'], 'Render the list and its labels at build time.',
  'Open /meetup/ with scripts disabled and compare the two headings and times.')

  const signup = files('forms', ['kiem.config.json', 'src/pages/index.md', 'src/pages/signup.kiem',
    'src/shared/signup.ts', 'src/pages/signup.page.ts', 'src/pages/thanks.kiem', 'src/pages/api/signup.ts'])
  for (const [section, caption] of [['form', 'kiem src/pages/signup.kiem'], ['validate', 'ts src/shared/signup.ts'],
    ['action', 'ts src/pages/signup.page.ts'], ['thanks', 'kiem src/pages/thanks.kiem'], ['api', 'ts src/pages/api/signup.ts']]) {
    if (fence('forms#' + section, caption).trimEnd() !== signup[caption.split(' ')[1]].trimEnd())
      throw Error('Signup source drift in ' + section)
  }
  add('native-form', 'Native HTML signup form', 'forms email newsletter post handler server action api validation redirect json response', 'forms',
    signup, ['Build', '0 B direct JS', 'Node HTML POST 303 and 422', 'Form fields to JSON 200', 'check /signup --static reports REQUEST_ROUTE'],
    'Use a server adapter for POST. A native submission works without JS and saves nothing. /api/signup/ accepts form fields and returns JSON.',
    'Test /signup/ with scripts disabled. Inspect keyboard recovery from the error and the /thanks/ redirect on the deployed host.')
  if (sections.has('forms#json')) {
    const mock = sections.has('forms#mock')
    add('static-json', 'Static JSON contact form', 'forms client api post submit send request body six fields fetch existing endpoint', 'forms#json',
      mock ? files('contact', ['kiem.config.json', 'src/pages/index.kiem', 'src/layouts/Shell.kiem',
        'public/shared.js', 'src/pages/contact.kiem', 'public/contact.js', 'mock.mjs'])
        : { 'src/pages/contact.kiem': fence('forms#json', 'kiem src/pages/contact.kiem') },
      ['Static build', 'Six JSON keys and a 422 then 204 in a simulated DOM'],
      'Prefer ordinary form data when accepted. A JSON-only endpoint needs a browser module, fetch and FormData. Without JS only the email link is offered.',
      'Test the fallback, recovery and same-origin host rewrite with test data. Replace the sample email before publishing.',
      mock ? {} : { kind: 'partial', placement: 'Supply your own /api/contact/ handler. This release has no local mock.' })
  }
  if (sections.has('state#disclosure')) {
    add('disclosure', 'Accessible disclosure menu', 'keyboard navigation escape aria-expanded button links details summary', 'state#disclosure', {
      'src/pages/index.kiem': fence('state#disclosure', 'kiem src/pages/links.kiem'),
      'src/pages/menu.kiem': fence('state#disclosure', 'kiem src/pages/menu.kiem'),
    }, ['Native details at 0 B', 'Simulated DOM toggle, Escape, expanded state and focus return'],
    'Use native details where supported. The optional module at /menu/ adds Escape handling. If it fails, links stay available.',
    'Use Space, Tab and Escape with a keyboard. Confirm focus and announcements with assistive technology.')
  }
  if (pages.find(p => p.id === 'getting-started')?.sections.some(s => s.markdown.includes('examples/migration'))) {
    add('migration', 'Migrate a homepage and article', 'content migration layout slots canonical image images responsive picture alt metadata astro notes', 'migration',
      files('migration', ['kiem.config.json', 'src/site.ts', 'src/layouts/Notebook.kiem', 'src/pages/index.kiem',
        'src/pages/index.page.ts', 'src/pages/notes.kiem', 'src/pages/notes.page.ts', 'public/notebook.css',
        'public/mark.svg', 'public/hill.svg', 'public/hills.svg', 'public/preference.js']),
      ['Static build', 'Canonical, skip link, decorative alt and dimensions', '0 B on /notes/, direct JS on /'],
      'Start with native details and a single column. Container queries enhance layout. An optional module changes line length. The default width works without storage or JS.',
      'Replace the canonical origin. Check focus, Enter and Space, img.currentSrc at two widths and blocked storage.')
  }

  const path = 'src/pages/blog.kiem'
  const broken = fence('diagnostics#scope', 'kiem ' + path)
  if (!broken.includes('posts.title')) throw Error('Missing list exercise')
  add('list-binding', 'Repair a broken list binding', 'posts.title post.title unknown_property loop diagnostic', 'diagnostics#scope',
    { [path]: broken, 'src/pages/blog.page.ts': fence('diagnostics#loader', 'ts src/pages/blog.page.ts') },
    ['Empty input masks error', 'One post reports UNKNOWN_PROPERTY', 'Corrected build renders a title'],
    'The loop variable post has a title. The collection posts does not.',
    'Expect the check to fail. Apply the correction before building. Keep at least one post in the fixture.',
    { kind: 'intentional-failure', expected: 'UNKNOWN_PROPERTY', correction: { [path]: broken.replace('posts.title', 'post.title') } })
  return { revision, recipes }
}
