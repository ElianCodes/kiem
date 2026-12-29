import { encodeShare } from '../../apps/playground/browser/share.js'

// Keep these editable excerpts self-contained. The full projects also use
// files, links and server code that cannot run inside a playground frame.
export const excerpts = {
  state: {
    template: `<main data-state='{"hours":2,"room":"Print","proof":true}'>
  <h1>Set your studio hours</h1>
  <label>Studio
    <select data-model="room"><option>Print</option><option>Photo</option></select>
  </label>
  <label>Hours <input type="range" min="1" max="4" value="2" data-model="hours"></label>
  <p aria-live="polite">
    <span data-value="room">Print</span> · <output data-value="hours">2</output> h
  </p>
  <p data-show='room === "Photo"'>Bring your negatives.</p>
  <p data-show="proof">A proof is included.</p>
  <button data-on-click="proof = !proof">Toggle proof</button>
</main>`,
  },
  motion: {
    template: `<main>
  <div data-scroll="progress"></div>
  <h1>A changing horizon</h1>
  <p>Scroll slowly, then reverse direction.</p>
  <figure data-scroll="fade-up">Dawn</figure>
  <figure data-scroll="zoom-in">Noon</figure>
  <figure data-reveal="fade-up">Dusk</figure>
</main>`,
    motion: true,
    css: `figure { margin: 18vh 0 42vh; height: 45vh; border-radius: 12px; padding: 1rem;
  background: radial-gradient(circle at 35% 45%, #ffe5a7 0 12%, transparent 12.5%),
    radial-gradient(ellipse at 60% 135%, #275747 0 50%, transparent 50.5%), #ef825f }
figure:nth-of-type(2) { background-color: #82b0db }
figure:last-child { background-color: #b196c4 }`,
  },
  accessibility: {
    template: `<main>
  <h1>Plan a quiet visit</h1>
  <details data-motion="expand">
    <summary>When is the room quiet?</summary>
    <p>Our first two sessions have fewer visitors.</p>
  </details>
  <button popovertarget="route">Step-free entrance</button>
  <p id="route" popover>Use the riverside entrance. Press Escape to close.</p>
</main>`,
    motion: true,
  },
  'zero-js': {
    template: `<main>
  <h1>An evening of type</h1>
  <details name="program" open>
    <summary>18:30 · Set a line of type</summary>
    <p>Build your name in metal letters.</p>
  </details>
  <details name="program">
    <summary>20:00 · Trade a print</summary>
    <p>Bring one impression to exchange with a fellow printer.</p>
  </details>
</main>`,
  },
}

const sheet = `body { padding: 5vw; background: #f8f6ed; color: #152f2c; font: 1rem/1.6 system-ui }
h1 { font: 2rem Georgia, serif }
label, details { display: block; padding-block: .8rem }
button, select, [popover] { padding: .6rem; font: inherit }
summary, button { cursor: pointer }`

export function galleryLinks() {
  return Object.fromEntries(Object.entries(excerpts).map(([name, item]) => [
    name,
    'https://play.kiem.build/' + encodeShare({
      ...item, data: '{}', css: sheet + (item.css ? '\n' + item.css : ''),
    }),
  ]))
}
