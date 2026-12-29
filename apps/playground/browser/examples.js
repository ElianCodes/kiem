const sheet = `* { box-sizing: border-box }
body {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #f5f8ee;
  color: #103c2d;
  font: 16px/1.5 system-ui, sans-serif;
  padding: clamp(16px, 5vw, 40px);
}
main { width: min(100%, 340px) }
h1 { margin: 0 0 10px; font-size: 32px; line-height: 1.15; letter-spacing: -.05em }
p { color: #4a665a; margin: 8px 0 24px }
small { font: bold 12px monospace; letter-spacing: .12em; color: #407545 }
button, input {
  font: inherit;
  border-radius: 12px;
  padding: 12px 18px;
  border: 1px solid #c6d9cc;
  background: white;
  color: inherit;
}
button { background: #143d30; color: white; border: 0; cursor: pointer }
button:hover { background: #28624a }
button:focus-visible { outline: 3px solid #76ae54; outline-offset: 3px }`

const counter = {
  name: 'Water a seedling',
  template: `<main data-state='{"drops":0}'>
  <div class="sprout" aria-hidden="true"></div>
  <small>KIEM / 01</small>
  <h1>{{ title }}</h1>
  <p>Water balance · <output data-value="drops">0</output></p>
  <div role="status">
    <p data-show="drops < 0">Too dry. Add water.</p>
    <p data-show="drops === 0">Just enough water.</p>
    <p data-show="drops > 0">Too wet. Drain a drop.</p>
  </div>
  <div class="controls">
    <button data-on-click="drops++">Add water</button>
    <button data-on-click="drops--">Drain</button>
    <button data-on-click="drops = 0">Reset</button>
  </div>
</main>`,
  data: '{\n  "title": "Grow a little basil."\n}',
  css: sheet + `
main {
  padding: 32px;
  background: white;
  border: 1px solid #d6e5d0;
  border-radius: 24px;
  box-shadow: 0 14px 36px #143d300c;
}
.sprout {
  width: 104px; height: 104px;
  margin-bottom: 24px;
  border-radius: 50%;
  background: linear-gradient(#215638 0 0) 50% 76% / 4px 34px no-repeat, #e5f7bc;
  position: relative;
}
.sprout::before, .sprout::after {
  content: ""; position: absolute;
  width: 32px; height: 24px;
  top: 31px; left: 21px;
  border-radius: 0 100% 0 100%;
  background: #275b3f;
}
.sprout::after {
  height: 32px; left: 51px; top: 21px;
  transform: scaleX(-1); background: #76a438;
}
h1 { margin-top: 8px }
output { color: #143d30; font-weight: bold }
main > p { margin-bottom: 0 }
[role="status"] p { margin-top: 4px; color: #285d3a }
.controls { display: flex; flex-wrap: wrap; gap: 8px }
button { padding: 10px 12px }
button + button { color: #143d30; background: #e9f1e4 }
button + button:hover { background: #daeace }`,
}

const schedule = {
  name: 'Meetup schedule',
  template: `<main>
  <small>{{ city }} / MEETUP</small>
  <h1>Tonight’s talks</h1>
  <article data-each="talk of talks">
    <time>{{ talk.at }}</time>
    <strong>{{ talk.title }}</strong>
    <em data-if="talk.lab">Lab</em>
  </article>
</main>`,
  data: JSON.stringify({ city: 'GENT', talks: [
    { at: '18:00', title: 'HTML first', lab: false },
    { at: '18:30', title: 'Build a compiler', lab: true },
    { at: '19:30', title: 'Tiny runtimes', lab: false },
  ] }, null, 2),
  css: sheet + `
h1 { margin: 10px 0 24px }
article {
  display: flex; align-items: baseline; gap: 12px;
  padding: 16px 0; border-top: 1px solid #c6d9cc;
}
time { font: 14px monospace; color: #48705d }
em {
  font-size: 13px; font-style: normal; margin-left: auto;
  background: #cef398; border-radius: 1em; padding: 2px 8px;
}`,
}

const motion = {
  id: 'motion',
  name: 'Motion · Scroll prints',
  motion: true,
  template: `<main>
  <small>KIEM / MOTION</small>
  <h1>Leaves in motion.</h1>
  <p>Scroll slowly, pause, then reverse direction.</p>

  <!-- Try zoom-in, then remove the scroll
       attribute for 0 B of Motion CSS. -->
  <figure data-scroll="fade-up"
          data-each="leaf of leaves">
    <div class="frond" aria-hidden="true"></div>
    <figcaption>{{ leaf }}</figcaption>
  </figure>
</main>`,
  data: JSON.stringify({ leaves: ['Basil', 'Mint', 'Sage'] }, null, 2),
  css: `body { background: #eff5e7 }
main {
  width: min(86%, 24rem);
  margin: 0 auto;
  padding: 8vh 0;
}
small { font: bold .78rem monospace; letter-spacing: .12em }
h1 { margin: .4rem 0; font: italic 2.5rem/1.1 Georgia, serif }
p { margin: 0; color: #415e51 }
figure {
  padding: 1.2rem;
  margin: 10vh 0 0;
  overflow: clip;
  border-radius: 1rem;
  background: #c5f47e;
}
figure:nth-of-type(2) { background: #143d30; color: #c5f47e }
figure:nth-of-type(3) { background: #ffb77c }
.frond {
  margin: 15% auto 20%;
  width: 58%;
  aspect-ratio: 1;
  background: currentColor;
  border-radius: 100% 0;
  transform: rotate(-15deg);
  position: relative;
}
.frond::before, .frond::after {
  content: "";
  position: absolute;
  inset: 0;
  border: 1px solid;
  border-radius: inherit;
  transform-origin: bottom left;
  transform: rotate(-30deg);
}
.frond::after { transform: rotate(30deg) }
figure:nth-of-type(2) .frond { transform: rotate(-45deg) }
figure:nth-of-type(3) .frond { transform: rotate(-68deg) }
figcaption { border-top: 1px solid; padding-top: .8rem }`,
}

const stack = {
  id: 'stack',
  name: 'Motion · Stacking cards',
  motion: true,
  template: `<main>
  <h1>A walk through Ghent</h1>
  <p>Scroll the cards. Add a seventh stop in Data
     and watch the stack adjust.</p>

  <!-- Remove data-scroll to see the plain list. -->
  <ol data-scroll="stack">
    <li data-each="stop of stops">{{ stop }}</li>
  </ol>
</main>`,
  data: JSON.stringify({ stops: [
    'Kouter', 'Belfort', 'Korenmarkt', 'Graslei', 'Gravensteen', 'Patershol',
  ] }, null, 2),
  css: `body { background: #f5f8ee }
main { width: min(88%, 28rem); margin: auto; padding: 6svh 0 62svh }
h1 { margin: 0; font: italic 2rem/1.1 Georgia, serif }
p { margin: .75rem 0 1.5rem }
ol { list-style: none; padding: 0; counter-reset: stop }
li {
  counter-increment: stop;
  box-sizing: border-box;
  display: grid;
  align-content: space-between;
  min-height: 45svh;
  margin-bottom: 1rem;
  padding: clamp(1rem, 5vw, 2rem);
  border: 1px solid #143d30;
  border-radius: 1rem;
  background: #c5f47e;
  font: bold clamp(1.6rem, 11vw, 4rem)/1 system-ui;
  letter-spacing: -.06em;
  overflow-wrap: anywhere;
}
li::before {
  content: "GENT / " counter(stop, decimal-leading-zero);
  font: bold .8rem monospace;
  letter-spacing: .12em;
}
li:nth-child(3n+2) { background: #ffb77c }
li:nth-child(3n) { background: #143d30; color: #f5f8ee }`,
}

export const examples = [counter, schedule, {
  name: 'Live name badge',
  template: `<main data-state='{"name":"Elian"}'>
  <article>
    <small>HELLO, I’M</small>
    <h1 data-value="name">Elian</h1>
    <span>{{ event }}</span>
  </article>
  <label>
    Your name
    <input data-model="name" maxlength="24">
  </label>
</main>`,
  data: '{\n  "event": "Kiem meetup · Gent"\n}',
  css: sheet + `
article {
  padding: 28px;
  background: #143d30; color: #fff;
  border-radius: 16px; margin-bottom: 24px;
}
small { color: #c5f47e }
h1 { font-size: 40px; margin: 16px 0 32px; overflow-wrap: anywhere }
input { width: 100%; margin-top: 8px }`,
}, motion, stack, {
  name: 'Fix a binding',
  template: `<main>
  <h1>Field notes</h1>
  <article data-each="post of posts">
    <p>{{ posts.title }}</p>
  </article>
</main>`,
  data: JSON.stringify({ posts: [
    { title: '01 · Start with healthy soil' },
    { title: '02 · Leave space to grow' },
  ] }, null, 2),
  css: sheet + '\narticle { border-top: 1px solid #c6d9cc; padding-top: 8px }',
}]
