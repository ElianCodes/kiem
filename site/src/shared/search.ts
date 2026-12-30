import type { load as guide } from './guide'
import type { reference } from './reference'

// Vocabulary for the section that explains a concept, ahead of incidental
// mentions in examples. Keys are the same public IDs used by the docs links.
const tasks: Record<string, string> = {
  'getting-started#install': 'npm create kiem install start new project',
  'getting-started#start': 'dev server localhost',
  'templates#data': 'templates template loader data',
  'templates#repeat': 'data-each data-if loop list conditional render',
  'templates#empty': 'empty list array no results data-else unsupported_else_directive negation loop index numbering',
  'templates#bindings': 'data-bind data-text data-bind-href attribute attributes data-json',
  'templates#props': 'pass child component boolean props noindex layout data-bind-featured ambiguous_flag',
  'templates#syntax': 'data-syntax highlight code samples',
  'layouts#fill': 'head metadata meta tag tags slot description title add page insert inject',
  'state#scope': 'data-state data-value',
  'state#model': 'data-model model two-way two way binding bind sync synchronize input field value checkbox form state',
  'state#visibility': 'data-show conditional visibility hide show warning alert message below zero negative less threshold value number',
  'state#disclosure': 'keyboard menu disclosure accessible escape focus aria-expanded',
  'state#actions': 'data-on-click click button action',
  'routing#files': 'file-based routing loader filename .page.ts .page.js .page.mjs',
  'routing#drafts': 'draft drafts underscore routes public hidden underscore_route',
  'routing#generate': 'generate static paths slug dynamic routes urls blog',
  'rendering#static': 'static rendering ssg',
  'rendering#request': 'request server side rendering ssr',
  'error-pages#not-found': '404 missing page',
  'error-pages#server-error': '500 server error',
  'forms#form': 'data-on-submit unsupported_event_directive native form submission keyboard',
  'forms#action': 'handle form submission action redirect submit',
  'forms#api': 'return json response api endpoint',
  'forms#body-limit': 'bodylimit invalid_body_limit 413 payload too large upload size limit',
  'forms#mock': 'local contact mock offline retry',
  'deployment#requirements': 'deployment server requirements request_route',
  'rendering#bindings': 'executioncontext waituntil',
  'deployment#resources': 'cloudflarebindings kv d1 r2',
  'forms#json': 'send submit post json request body existing endpoint contact fetch',
  'build-with-ai#connect': 'build ai mcp connect setup install cursor claude code vscode vs codex agents configuration',
  'build-with-ai#version': 'agents.md agent instructions skill installed version',
  'build-with-ai#offline': 'offline llms.txt llms-full.txt unsupported_version revision_mismatch',
  'cli#help': 'kiem help --help -h',
  'cli#create': '--template --add --yes -y --dry-run --install --git github starter',
  'cli#extend': 'kiem make add new component activate enable feature integration list update remove providers packages kiemlabs markdown tailwind node cloudflare netlify vercel',
  'cli#motion': 'kiem add motion experimental.motion upgrade enable install',
  'cli#serve': 'kiem dev build preview --port -p --root',
  'cli#format': 'kiem fmt --check',
  'cli#lint': 'kiem lint --fix --deny-warnings',
  'cli#why': 'kiem why inspect routes --js --server --css --motion --source',
  'cli#links': '--links broken links',
  'cli#seo': '--seo seo duplicate title canonical open graph sharing preview seo_duplicate_title seo_missing_og',
  'cli#check': 'kiem check --max-js --static budget limit bytes javascript js zero json-ld structured data',
  'cli#doctor': 'kiem doctor version --version -v',
  'diagnostics#scope': 'unknown_property',
  'diagnostics#json': '--json diagnostics',
  'deployment#site': 'sitemap site map robots exclude omit remove hide page url noindex canonical',
  'deployment#host-actions': 'hostactions rewrite host-managed',
  'routing#collection': 'content collection collections markdown tag archive archives blog posts frontmatter static local notes draft social cards generate og:image kiem add docs presets',
  'routing#languages': 'i18n translations data-i18n locale locales hreflang localized publishing multilingual catalogs stale messages i18n_missing i18n_stale',
  'routing#rss': 'rss feed blog.xml syndication guid pubdate',
  'styling#images': 'image images optimization srcset sizes responsive picture variants lazy loading webp',
  'styling#motion': 'motion scroll driven scroll-driven animation animations timeline reduced prefers-reduced-motion fade-up zoom-in',
  'styling#presets': 'data-scroll data-reveal data-motion data-place invalid_motion presets stack stacking cards carousel cover-flow parallax shadows fold milestone progress curtain turn horizontal reverse-columns expand popover',
  'styling#motion-css': 'motion css tree shaking tree-shaking generated stylesheet bytes',
  'guide#data': 'meetup schedule',
  'guide#paths': 'talk url',
  'guide#why': 'component added scripts javascript styles trace',
}

// A related section can answer part of a task. State its scope in the
// result itself, before the reader follows the link.
const scope: Record<string, string> = {
  'styling#images': 'Native HTML and an optional project script. No automatic resizing.',
  'styling#motion': 'Experimental. Try it in the playground or enable Motion in your project.',
  'styling#presets': 'Experimental Motion. Each example lists the HTML elements it needs.',
  'routing#rss': 'Project script in examples/blog. The blog preset regenerates RSS during dev and build.',
  'routing#collection': 'Project recipe with Vite imports, plus built-in blog and docs presets.',
  'forms#api': 'This example takes form fields and returns JSON. It does not show how to send a JSON body.',
  'deployment#site': 'Covers automatic exclusions and replacing the sitemap. No per-page setting is needed to exclude rendered noindex pages.',
  'cli#check': 'Covers byte budgets for scripts and inline JSON-LD.',
}

// Keep the directory small. Favor exact syntax and identifiers over words
// repeated throughout the guide or the markup of an example.
const filler = new Set(('the and with are for from use run src this your can its one keep that you when before same ' +
  'without see each only these both all also own after first not should still has every then into our out ' +
  'there will but which what how than now just example like inside choose need local other instead terminal ' +
  'generated return const export function true false https href class div span main').split(' '))

// Freeze the term budget alongside tasks and scope in release vocabularies.
// The original snapshots used 30 terms before this was configurable.
export function searchIndex(tutorial: ReturnType<typeof guide>['tutorial'], topics: ReturnType<typeof reference>['topics'],
  vocabulary: { tasks: typeof tasks; scope: typeof scope; termLimit?: number } = { tasks, scope, termLimit: 15 }) {
  const pages = [...topics, {
    slug: 'guide', title: 'Meetup guide', href: '/guide/', description: '',
    sections: [...tutorial.steps, ...tutorial.further],
  }]
  return pages.flatMap(page => page.sections.map((section, i) => {
    const key = page.slug + section.anchor
    // The rendered fragment already contains the resolved, highlighted examples.
    // Keep distinct words only. Preserve CLI flags, directives and error codes.
    const text = (i ? '' : page.description + ' ') + section.body.html.replace(/<[^>]+>|&\w+;/g, ' ')
    const tokens = text.match(/--[\w-]+|\w*(?:\.\w+)+|\w+(?:-\w+)+|\w{3,}/g) ?? []
    const terms = new Set(tokens.map(word => word.toLowerCase()))
    // Keep filenames and camelCase API fields even when the prose limit is reached.
    const identifiers = new Set(tokens.filter(word => /[._0-9-]|[a-z][A-Z]/.test(word))
      .map(word => word.toLowerCase()))
    // Never advertise a directive, flag or error code that left the section.
    const tasksForSection = (vocabulary.tasks[key] ?? '').split(' ')
      .filter(word => !/^(?:--|data-|\.)|_/.test(word) || terms.has(word)).join(' ')
    const included = new Set([section.title, page.title, tasksForSection].join(' ').toLowerCase().split(/\s+/))
    const words = [...terms].filter(word => !filler.has(word) && !included.has(word))
    const syntax = words.filter(word => identifiers.has(word))
    const prose = words.filter(word => !identifiers.has(word))
    return {
      href: page.href + section.anchor, title: section.title, topic: page.title, scope: vocabulary.scope[key] ?? '',
      terms: tasksForSection + '|' + [...syntax, ...prose].slice(0, Math.max(vocabulary.termLimit ?? 30, syntax.length)).join(' '),
    }
  }))
}
