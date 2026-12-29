import { readFileSync } from 'node:fs'
import { compile } from '../../../lib/template.js'
import { isMotionAttribute, planMotion } from '../../../lib/motion.js'

const prints = [
  ['dawn', 'First light', 'A golden river beneath a snowy mountain at sunrise', '05:35', 'We took the high pass while the shadows still held a trace of blue.'],
  ['marsh', 'Still water', 'A white heron among reeds and reflections in a teal marsh', '07:10', 'A heron waded into the reeds. We watched the water smooth itself out behind it.'],
  ['dunes', 'Wind lines', 'Sunlit ridges of sand sweeping across the dunes', '10:45', 'The wind erased our footprints almost as quickly as we left them.'],
  ['pines', 'In the pines', 'Birds flying over misty layers of pine trees', '13:20', 'Mist settled between the trunks. Each ridge was one shade lighter than the last.'],
  ['falls', 'White water', 'A waterfall between sandstone cliffs', '16:40', 'At the foot of the falls, the spray caught the last direct light.'],
  ['dusk', 'The late tide', 'A sailboat below a full moon and a shooting star', '21:15', 'We pulled the boat ashore. The tide left a silver line on the sand.'],
].map(([slug, title, alt, time, note], i) => ({ slug, title, alt, time, note, src: '/prints/' + slug + '.svg', no: '0' + (i + 1) }))

// Keep visual examples and the source readers can inspect in sync.
const studies = [
  {
    name: 'Opening', title: 'From cover to header',
    instruction: 'Scroll back to the top and watch the cover fold into a narrow bar. The green line tracks your progress through the whole page.',
    note: 'Progress follows the entire page. Fold finishes as soon as the cover reaches the height of the navigation. Set --kiem-fold-height to match the bar.',
    links: [['progress-bar', 'Reading progress'], ['cover-to-fixed-header', 'Cover to header'], ['shrinking-header-shadow', 'Shrinking header']],
  },
  {
    name: 'Reveal', title: 'Through the aperture',
    instruction: 'Bring the print slowly into view. Pause as the opening widens, then scroll back to close it.',
    note: 'Only the image is clipped. The caption stays readable. Kiem ends the reveal during entry so a print close to the end of the page can fully open.',
    links: [['image-reveal', 'Image reveal']],
  },
  {
    name: 'Directory', title: 'In and out',
    instruction: 'Scroll inside the field team list. Check the shadows at the edges when you reach the last name.',
    note: 'Put shadows on the scrolling list and fly-through on each row. The shadows follow the list’s scroll position. Each row follows its own entry and exit.',
    links: [['contact-list', 'Contact list'], ['scroll-shadows', 'Scroll shadows']],
  },
  {
    name: 'Carousel', title: 'A moving window',
    instruction: 'Swipe across the prints, use the number links or focus the strip and press an arrow key. Watch the crop, the line and the selected number.',
    note: 'The carousel snaps one slide at a time. Give the nav one link per slide and Kiem uses the link count to time each marker. Parallax on an image follows the horizontal axis here.',
    links: [['horizontal-carousel', 'Step indicator'], ['carousel-with-markers', 'Markers'], ['parallax-carousel', 'Window carousel']],
  },
  {
    name: 'Flow', title: 'On the shelf',
    instruction: 'Slide the row sideways. A print faces you as it crosses the center and turns away as it leaves.',
    note: 'The track snaps each slot to the center. Only the child inside it turns, so the rotation leaves the snap position alone. Try changing --kiem-cover-angle.',
    links: [['cover-flow', 'Cover Flow']],
  },
  {
    name: 'Stack', title: 'Stacking cards',
    instruction: 'Scroll down slowly. Look for the top edge of each print as the next one settles over it.',
    note: 'Add a seventh print without touching the CSS. Each li reads its index and the number of siblings. Browsers without sibling-index() and sibling-count() show the regular list.',
    links: [['stacking-cards', 'Stacking cards']],
  },
  {
    name: 'Strip', title: 'Across the landscape',
    instruction: 'Keep scrolling down. The strip takes a sideways turn, then returns you to the page.',
    note: 'Put the panels directly inside the container. Each panel measures its own width and reads the sibling count to find its start and end positions.',
    links: [['horizontal-section', 'Horizontal section']],
  },
  {
    name: 'Columns', title: 'Against the current',
    instruction: 'Follow the center column down the page. The two outer columns pass it in reverse.',
    note: 'Only the decorative copies marked aria-hidden move in reverse. The center column keeps the full collection in reading order.',
    links: [['reverse-scroll', 'Reverse columns']],
  },
  {
    name: 'Objects', title: 'Turn the edition',
    instruction: 'Swipe sideways through the boxed editions. Each box rotates as it passes through the center.',
    note: 'Bramus rotates a 3D shoe model using a script. Here the object is a six-sided CSS box. Its front, spine and back turn together on an inline view timeline.',
    links: [['3d-shoe-explorer', '3D shoe explorer']],
  },
  {
    name: 'Timeline', title: 'A day in the field',
    instruction: 'Follow the route from sunrise to the last light. Watch the marks appear as each entry crosses the page.',
    note: 'Each decorative dot uses milestone. The text follows its own fade-up timeline and the final print uses zoom-in. The label stays readable while the dot fills in.',
    links: [['baseline-newly-available', 'Road to Baseline']],
  },
]

export const slugs = studies.map(s => s.name.toLowerCase())
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

export function exhibition(only?: string) {
  const all = !only
  const chapters = studies.flatMap((s, index) => {
    const slug = slugs[index]
    if (only && only !== slug) return []
    const css = read('../public/' + slug + '.css')
    const file = './components/' + s.name + '.kiem'
    const markup = read(file)
    // Show each component's own declarations in the source panel. The offline
    // export checks them against the bytes emitted for the corresponding route.
    const component = compile(markup, file, { kind: 'component', preserve: isMotionAttribute })
    const sheet = planMotion([component])?.('request').finish()
    return [{
      ...s, [slug]: true, slug, no: String(index + 1).padStart(2, '0'),
      href: '#' + slug, css, markup, generated: sheet?.css ?? '',
      authored: Buffer.byteLength(css).toLocaleString('en-US') + ' B',
      cost: sheet ? sheet.report.bytes.toLocaleString('en-US') + ' B Motion CSS' : 'Custom CSS',
      links: s.links.map(([id, label]) => ({ label, url: 'https://scroll-driven-animations.style/demos/' + id + '/css/' })),
      next: all && '#' + (slugs[index + 1] ?? 'credits'),
    }]
  })
  return { page: {
    title: all ? 'Scroll studies' : chapters[0].title,
    license: read('../BRAMUS-LICENSE.txt'),
    styles: chapters.map(s => '/' + s.slug + '.css'),
    chapters, prints, cover: all || only === 'opening', simple: !!only && only !== 'opening',
    guide: all ? '#index' : '#opening',
    team: ['Ada Moss', 'Noor De Wit', 'Flor Dale', 'Sam Bell', 'Iris Woods', 'Leo Park', 'Nora Lee', 'Omar Reed',
      'Ari Holm', 'Lotte Maas', 'Kai Brook', 'Sofie Lynn'].map((name, i) => ({
      name, initials: name.split(' ').map(part => part[0]).join('').slice(0, 2),
      role: ['Field guide', 'Illustrator', 'Printmaker', 'Editor'][i % 4],
      place: prints[Math.floor(i / 2)].title,
    })),
  } }
}
