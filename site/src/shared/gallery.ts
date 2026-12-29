import editors from './play-gallery.json'
import { budget } from './gallery-sizes'

const playground: Record<string, string> = editors
const org = 'https://github.com/Kiemlabs/'

// Clone the full repository to retain each project's scripts, lockfile and tests.
function commands(repo: string, folder = '') {
  return [
    'git clone ' + org + repo + '.git',
    'cd ' + repo + folder,
    'npm ci',
    'npm run dev',
  ].join('\n')
}

function starter(slug: string, title: string, kind: string, runtime: string, description: string) {
  const repo = 'starter-' + slug
  return {
    id: repo, title, kind, runtime, description, size: budget(repo),
    cover: '/gallery/' + slug + '.svg',
    source: org + repo,
    template: 'https://github.com/new?template_owner=Kiemlabs&template_name=' + repo,
    useLabel: 'Use template for ' + title,
    sourceLabel: 'Source for ' + title,
    runLabel: 'Run locally with ' + title,
    command: commands(repo),
  }
}

export const starters = [
  starter('blog', 'Loose Leaf', 'Blog', 'Static',
    'Publish Markdown essays with a feed, topic labels and draft filtering.'),
  starter('i18n', 'Day Return', 'Travel guide', 'Node',
    'Switch between Dutch, French and English on a city walk. See how the guide handles a missing translation.'),
  starter('shop', 'Side B', 'Record shop', 'Node',
    'Filter records and update a shopping bag with ordinary forms. The demo checkout clears the bag.'),
  starter('portfolio', 'North Room', 'Portfolio', 'Static',
    'Follow a project from grid to detail with native View Transitions and experimental Kiem Motion.'),
  starter('docs', 'Trellis CSS', 'Documentation', 'Static',
    'Search five chapters, try a layout and download the same CSS used by the examples.'),
  starter('business', 'Maat', 'Studio', 'Node',
    'Browse furniture commissions and submit a sample brief to a server action for validation.'),
  starter('lichtlijn', 'Lichtlijn', 'Light festival', 'Node',
    'Combine a static festival programme with a personalised greeting and a JSON endpoint.'),
  starter('saas', 'Watchglass', 'SaaS', 'Node',
    'Compare monthly and annual prices. Try a sample waitlist through an HTML form or its JSON API.'),
  starter('nachtlijn', 'Nachtlijn', 'Music festival', 'Node',
    'Save a shortlist, filter two venues and print a sample festival pass.'),
]

function collection(
  id: 'demos' | 'integrations', title: string, description: string,
  entries: [slug: string, title: string, description: string][],
) {
  return {
    id: 'examples-' + id, title, description, heading: 'gallery-' + id,
    items: entries.map(([slug, title, description]) => {
      const folder = '/' + id + '/' + slug
      return {
        id: id + '-' + slug, title, description,
        source: org + 'examples/tree/main' + folder,
        size: budget(id + '/' + slug),
        editor: id === 'demos' ? playground[slug] ?? '' : '',
        editLabel: 'Edit ' + title + ' in the playground',
        runLabel: 'Run locally with ' + title,
        command: commands('examples', folder),
      }
    }),
  }
}

const demos = collection('demos', 'Feature demos',
  'Open a topic for its source and a change to try. All demos and integrations share one repository. Clone it once and run npm ci inside each folder you try.', [
    ['motion', 'Motion', 'Scroll through landscapes and inspect the CSS generated for each effect.'],
    ['view-transitions', 'View Transitions', 'Follow a print into a larger frame with a native CSS page transition.'],
    ['state', 'Local state', 'Pick a studio, adjust the hours and toggle a proof without a round trip.'],
    ['forms', 'Forms', 'Submit a reading pass and compare a validation error with a successful redirect.'],
    ['api', 'API endpoints', 'Request a price list and post a quantity to get a JSON quote.'],
    ['rendering', 'Rendering', 'Compare the time at build with the time of each request.'],
    ['i18n', 'Internationalisation', 'Link translated paths by hand and omit an unpublished edition.'],
    ['content', 'Markdown', 'Generate a journal index and article pages from the same directory.'],
    ['images', 'Responsive images', 'Switch between two hand-drawn crops with a picture element.'],
    ['seo', 'SEO', 'Inspect a canonical URL, structured data and a generated sitemap.'],
    ['redirects', 'Redirects', 'Compare permanent and temporary redirects with the Node adapter.'],
    ['errors', 'Error pages', 'Trigger a missing page and a failed request in a local preview.'],
    ['accessibility', 'Accessibility', 'Use a keyboard to explore opening times and plan a visit.'],
    ['zero-js', 'Zero JavaScript', 'Browse a workshop programme and enforce a zero-byte script budget.'],
    ['progressive-enhancement', 'Progressive enhancement', 'Try a search with scripts disabled, then update results in place.'],
  ])

const integrations = collection('integrations', 'Integrations',
  'Run each project locally. The README in each folder covers platform setup, sample data and deployment limits.', [
    ['node', 'Node.js', 'Render a clock for three cities on every request.'],
    ['cloudflare', 'Cloudflare Workers', 'Read a tide bulletin from an optional KV binding.'],
    ['vercel', 'Vercel', 'Build a static type specimen with print styles and a custom 404.'],
    ['netlify', 'Netlify', 'Set up a static walking guide with a redirect from its old address.'],
    ['docker', 'Docker', 'Package a print calculator with a container health check.'],
    ['tailwind', 'Tailwind CSS', 'Build a colour palette using custom theme tokens.'],
    ['headless-cms', 'Headless CMS', 'Build a journal from a sample file or a remote JSON feed.'],
    ['database', 'SQLite', 'Search a record catalogue with parameterised queries on Node.'],
    ['testing', 'Node test runner', 'Check a frame quote from the pricing function to the HTTP response.'],
    ['mcp', 'Docs MCP', 'Look up a section at a specific revision using fixtures or the live CLI option.'],
  ])

export const projectGroups = [demos, integrations]
export const counts = { starters: starters.length, demos: demos.items.length, integrations: integrations.items.length }
