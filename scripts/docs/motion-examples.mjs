// Each entry is one editable playground project. The compiler supplies the
// effect, so removing its attribute also removes every byte of Motion CSS.
function example(template, data, css) {
  return {
    template,
    data: JSON.stringify(data, null, 2),
    css: `* { box-sizing: border-box }
body { background: #f5f8ee; color: #143d30; overflow-wrap: anywhere }
h1 { margin: 0; font: italic 2rem/1.1 Georgia, serif }
p { margin: .75rem 0 1.5rem }
${css}`,
  }
}

const page = `main { width: min(88%, 28rem); margin: auto; padding: 6svh 0 }`
const leaves = { leaves: ['Basil', 'Sage', 'Mint', 'Sorrel'] }
const leaf = `figure {
  margin: 0;
  padding: 1rem;
  background: #c5f47e;
  border-radius: 1rem;
  text-align: center;
  font: italic 1.5rem Georgia, serif;
}
figure:nth-child(3n+2) { background: #ffbf91 }
figure:nth-child(3n) { background: #c7e9e2 }
figure::before {
  content: "";
  display: block;
  width: min(54%, 26svh);
  aspect-ratio: 1;
  margin: 1rem auto 1.75rem;
  border-radius: 100% 0;
  background: linear-gradient(135deg, #317957 49%, #143d30 49%);
  rotate: -18deg;
}
figure:nth-child(even)::before { scale: -1 1 }`

function album(attribute, hint) {
  return example(`<main>
  <h1>Pressed leaves</h1>
  <p>${hint}</p>
  <div>
    <figure data-each="name of leaves" ${attribute}>
      <figcaption>{{ name }}</figcaption>
    </figure>
  </div>
</main>`, leaves, `${page}
${leaf}
figure { margin: 14svh auto }`)
}

const valley = { hours: ['First light', 'High noon', 'Dusk'] }

// Use real img elements for the two image presets. Their art is painted in
// CSS on a transparent 4:3 image, so the preview never needs a remote asset.
const landscape = `background:
    linear-gradient(23deg, #143d30 30%, transparent 30.2%),
    linear-gradient(-30deg, #39785e 40%, transparent 40.2%),
    radial-gradient(circle at 35% 38%, #fff3bd 12%, transparent 12.4%),
    linear-gradient(var(--sky, #ffae83), #ffe8ac 64%, #83c9c0 64%);`

function prints(effect, hint) {
  return example(`<main>
  <h1>The valley</h1>
  <p>${hint}</p>
  <figure data-each="hour of hours">
    <div>
      <img data-scroll="${effect}" alt=""
           src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='3'/%3E">
    </div>
    <figcaption>{{ hour }}</figcaption>
  </figure>
</main>`, valley, `${page}
figure { margin: 30svh 0 }
figure:nth-of-type(2) { --sky: #83d6ef }
figure:nth-of-type(3) { --sky: #917ec5 }
figure div { overflow: clip; border-radius: 1rem }
img {
  display: block;
  width: 100%;
  ${landscape}
}
figcaption { margin-top: .75rem; font: italic 1.5rem Georgia, serif }`)
}

const fieldNotes = { notes: [
  { day: 'Day one', text: 'I pressed six seeds into damp soil on the windowsill.' },
  { day: 'Day four', text: 'A green loop pushed through the surface this morning.' },
  { day: 'Day six', text: 'Two tiny leaves unfolded and turned towards the glass.' },
  { day: 'Day nine', text: 'I turned the pot. By noon the leaves faced the window again.' },
] }
const notes = `<section data-each="note of notes">
    <h2>{{ note.day }}</h2>
    <p>{{ note.text }}</p>
  </section>`
const journal = `${page}
section { min-height: 55svh; padding-top: 12svh; border-top: 1px solid }
h2 { font: italic 2rem Georgia, serif }
section p { font-size: 1.25rem }`

function seedList(effect) {
  const rows = effect === 'fly-through'
  const hint = rows ? 'Watch a name enter at the bottom and leave at the top.' : 'Watch the shadows at the top and bottom.'
  return example(`<main>
  <h1>Seed library</h1>
  <p>Scroll inside the list. ${hint}</p>
  <ol${rows ? '' : ' data-scroll="shadows"'} tabindex="0" aria-label="Seeds">
    <li data-each="seed of seeds"${rows ? ' data-scroll="fly-through"' : ''}>{{ seed }}</li>
  </ol>
</main>`, { seeds: ['Basil', 'Chervil', 'Dill', 'Fennel', 'Hyssop', 'Mint', 'Oregano', 'Parsley', 'Sage', 'Thyme'] }, `${page}
ol {
  max-height: min(54svh, 22rem);
  overflow-y: auto;
  padding: 0;
  background: white;
  border: 1px solid;
  border-radius: 1rem;
  list-style-position: inside;
}
li { padding: 1rem; border-bottom: 1px solid #dce5d2; font-size: 1.2rem }
li::marker { color: #35734d; font: 1rem monospace }`)
}

function palette(attribute, hint) {
  return example(`<main>
  <h1>Printing inks</h1>
  <p>${hint}</p>
  <button type="button" popovertarget="inks">Show inks</button>
  <div id="inks" popover ${attribute}>
    <p data-each="ink of inks">{{ ink }}</p>
    <button type="button" popovertarget="inks" popovertargetaction="hide">Close</button>
  </div>
</main>`, { inks: ['Forest', 'Lime', 'Apricot'] }, `${page}
button {
  background: #143d30;
  color: white;
  padding: .75rem 1rem;
  border: 0;
  border-radius: 2rem;
  font: inherit;
  cursor: pointer;
}
[popover] { width: min(15rem, 90vw); padding: 1rem; color: #143d30; border: 1px solid; border-radius: 1rem }
[popover] p { margin: 0 0 .75rem }
[popover] p::before {
  content: "";
  display: inline-block;
  vertical-align: middle;
  width: 2rem;
  height: 1.5rem;
  margin-right: .75rem;
  background: #143d30;
  border-radius: .4rem;
}
[popover] p:nth-child(2)::before { background: #c5f47e }
[popover] p:nth-child(3)::before { background: #ffb77c }
@supports not selector(:popover-open) { button { display: none } }`)
}

export const printsOnPage = [
  { number: '01', title: 'First light', time: '05:35', src: '/motion/dawn.svg', alt: 'A golden river beneath a snowy mountain at sunrise' },
  { number: '02', title: 'Still water', time: '07:10', src: '/motion/marsh.svg', alt: 'A white heron among reeds in a teal marsh' },
  { number: '03', title: 'The late tide', time: '21:15', src: '/motion/dusk.svg', alt: 'A sailboat under a full moon and a shooting star' },
]

export const motionExamples = {
  'scroll:fade-up': example(`<main>
  <h1>Three prints</h1>
  <p>Scroll slowly, pause and reverse direction.</p>
  <figure data-each="print of prints" data-scroll="fade-up">
    <div aria-hidden="true"></div>
    <figcaption>{{ print.title }} · {{ print.time }}</figcaption>
  </figure>
</main>`, { prints: printsOnPage.map(({ title, time }) => ({ title, time })) }, `${page}
figure { margin: 20svh 0 }
figure div {
  aspect-ratio: 1.5;
  border-radius: .75rem;
  ${landscape}
}
figure:nth-of-type(2) { --sky: #83d6ef }
figure:nth-of-type(3) { --sky: #917ec5 }
figcaption { margin-top: .75rem; font: italic 1.5rem Georgia, serif }`),
  'scroll:zoom-in': album('data-scroll="zoom-in"', 'Watch each print grow as you scroll it into view.'),
  'scroll:progress': example(`<div data-scroll="progress" aria-hidden="true"></div>
<main>
  <h1>On the windowsill</h1>
  <p>Scroll through the diary. Watch the line at the top.</p>
  ${notes}
</main>`, fieldNotes, `${journal}
[data-scroll] { color: #317957; --kiem-progress-size: 7px }`),
  'scroll:curtain': prints('curtain', 'Scroll down to uncover each print. The caption stays put.'),
  'scroll:fly-through': seedList('fly-through'),
  'scroll:fold': example(`<header data-scroll="fold">
  <nav><a href="#diary">Read the diary ↓</a></nav>
  <h1>On the windowsill</h1>
</header>
<main id="diary">
  ${notes}
</main>`, fieldNotes, `${journal}
header { background: #143d30; color: white }
nav { height: 4rem; display: grid; align-items: center; padding-inline: 6% }
a { color: #c5f47e }
h1 { padding: 6svh 6% 0 }
h1::after {
  content: "";
  display: block;
  height: 55svh;
  margin-top: 5svh;
  border-radius: 50% 50% 0 0;
  ${landscape}
}
main { scroll-margin-top: 4rem }`),
  'scroll:milestone': example(`<main>
  <h1>On the windowsill</h1>
  <p>Scroll down to follow the dots.</p>
  <ol>
    <li data-each="note of notes">
      <span data-scroll="milestone" aria-hidden="true"></span>
      <strong>{{ note.day }}</strong>
      <p>{{ note.text }}</p>
    </li>
  </ol>
</main>`, fieldNotes, `${page}
ol { list-style: none; padding: 0; margin: 26svh 1rem 50svh }
li { min-height: 40svh; border-left: 2px solid; padding-left: 2rem; position: relative }
li:last-child { border-color: transparent; min-height: 0 }
span {
  position: absolute;
  left: calc(-.75rem - 1px);
  width: 1.5rem;
  height: 1.5rem;
  border: 2px solid;
  border-radius: 50%;
  --kiem-milestone-from: #f5f8ee;
  background: #a4e457;
}`),
  'scroll:stack': example(`<main>
  <h1>A walk through Ghent</h1>
  <p>Scroll the cards. Add a seventh stop in Data.</p>
  <ol data-scroll="stack">
    <li data-each="stop of stops">{{ stop }}</li>
  </ol>
</main>`, { stops: ['Kouter', 'Belfort', 'Korenmarkt', 'Graslei', 'Gravensteen', 'Patershol'] }, `${page}
ol { padding: 0; margin-bottom: 65svh; list-style: none; counter-reset: stop }
li {
  counter-increment: stop;
  display: grid;
  align-content: space-between;
  min-height: 45svh;
  margin-bottom: 1rem;
  padding: 1.5rem;
  border: 1px solid;
  border-radius: 1rem;
  background: #c5f47e;
  font: italic clamp(1.75rem, 11vw, 4rem)/1 Georgia, serif;
}
li::before { content: "GENT / " counter(stop, decimal-leading-zero); font: bold .8rem monospace }
li:nth-child(3n+2) { background: #ffbf91 }
li:nth-child(3n) { background: #143d30; color: white }`),
  'scroll:shadows': seedList('shadows'),
  'scroll:cover-flow': example(`<main>
  <h1>Pressed leaves</h1>
  <p>Scroll sideways to centre a print.</p>
  <div data-scroll="cover-flow" role="region" aria-label="Prints" tabindex="0">
    <div data-each="name of leaves">
      <figure><figcaption>{{ name }}</figcaption></figure>
    </div>
  </div>
</main>`, leaves, `${page}
${leaf}
[role="region"] { padding-block: 1rem }
[role="region"] > div:nth-child(even) figure { background: #ffbf91 }
[role="region"] > div:nth-child(3n) figure { background: #c7e9e2 }`),
  'scroll:carousel': example(`<main>
  <h1>Pressed leaves</h1>
  <p>Swipe or choose a leaf below the prints.</p>
  <div data-scroll="carousel">
    <div role="region" aria-label="Prints" tabindex="0">
      <figure data-each="name of leaves" id="leaf-{{ name }}">
        <figcaption>{{ name }}</figcaption>
      </figure>
    </div>
    <nav aria-label="Choose a print">
      <a data-each="name of leaves" href="#leaf-{{ name }}">{{ name }}</a>
    </nav>
  </div>
</main>`, leaves, `${page}
${leaf}
nav { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr) }
a { text-align: center; color: inherit; padding-block: .75rem }`),
  'scroll:parallax': prints('parallax', 'Scroll past each print and watch the sun move inside the frame.'),
  'scroll:turn': example(`<main>
  <h1>Seed packets</h1>
  <p>Scroll sideways to turn the packets.</p>
  <div role="region" aria-label="Packets" tabindex="0">
    <figure data-each="name of leaves">
      <div data-scroll="turn" aria-hidden="true"></div>
      <figcaption>{{ name }}</figcaption>
    </figure>
  </div>
</main>`, leaves, `${page}
[role="region"] { display: flex; overflow-x: auto; padding-block: 1.5rem; scroll-snap-type: x mandatory }
figure { margin: 0; flex: 0 0 70%; perspective: 50rem; scroll-snap-align: center; text-align: center }
figure:first-child { margin-left: 15% }
figure:last-child { margin-right: 15% }
figure div {
  position: relative;
  margin: 0 auto 1rem;
  width: min(80%, 33svh);
  aspect-ratio: 3 / 4;
  transform-style: preserve-3d;
  --kiem-turn-angle: 18deg;
}
figure div::before, figure div::after {
  content: "";
  display: block;
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  border: .6rem solid #143d30;
  ${landscape}
}
figure div::after { transform: rotateY(180deg); background: repeating-linear-gradient(#c5f47e 0 8px, #143d30 8px 10px) }
figure:nth-child(even) { --sky: #83d6ef }`),
  'scroll:horizontal': example(`<main>
  <h1>The valley</h1>
  <p>Scroll down to travel from sunrise to sunset.</p>
  <div data-scroll="horizontal">
    <figure data-each="hour of hours">
      <figcaption>{{ hour }}</figcaption>
    </figure>
  </div>
</main>`, valley, `${page}
figure { display: grid; margin: 0; padding-block: 1rem }
figure:nth-child(2) { --sky: #83d6ef }
figure:nth-child(3) { --sky: #917ec5 }
figure::before {
  content: "";
  height: 54svh;
  border-radius: 1rem;
  ${landscape}
}
figcaption { margin-top: .75rem; font: italic 1.5rem Georgia, serif }`),
  'scroll:reverse-columns': example(`<main>
  <h1>Pressed leaves</h1>
  <p>Scroll down and follow the middle column.</p>
  <div data-scroll="reverse-columns">
    <div aria-hidden="true">
      <i data-each="name of leaves"></i>
    </div>
    <div>
      <figure data-each="name of leaves">
        <figcaption>{{ name }}</figcaption>
      </figure>
    </div>
    <div aria-hidden="true">
      <i data-each="name of leaves"></i>
    </div>
  </div>
</main>`, leaves, `${page}
${leaf}
main > div { display: grid; grid-template-columns: 1fr 4fr 1fr; gap: .6rem }
main > div > div { display: grid; gap: .6rem; min-width: 0 }
figure { min-height: 44svh; align-content: center }
i { border-radius: 1rem; background: #143d30 }
i:nth-child(even) { background: #5da27a }
div:last-child > i { border-radius: 100% 0 }`),
  'reveal:fade-up': album('data-reveal="fade-up"', 'Pause when a leaf enters. The effect plays once per leaf.'),
  'motion:expand': example(`<main>
  <h1>On the windowsill</h1>
  <p>Open a day to read the field note.</p>
  <details data-each="note of notes" data-motion="expand">
    <summary>{{ note.day }}</summary>
    <p>{{ note.text }}</p>
  </details>
</main>`, fieldNotes, `${page}
details { margin-bottom: .75rem; border: 1px solid; border-radius: .75rem }
summary { padding: 1rem; cursor: pointer; font-weight: bold }
details[open] { background: #c5f47e }
details p { padding: 0 1rem }`),
  'motion:fade-up': palette('data-motion="fade-up"', 'Open and close the palette to see the inks fade in and out.'),
  'place:bottom-start': palette('data-place="bottom-start"', 'Open the palette, then resize the preview to see how it fits.'),
}
