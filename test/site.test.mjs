import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { mock } from '../examples/contact/mock.mjs'
import { analyze, buildSite } from '../lib/build.js'
import { createApp } from '../lib/http.js'
import { add, create, make } from '../lib/scaffold.js'
import { decodeShare } from '../apps/playground/browser/share.js'
import { compile, render } from '../lib/template.js'
import { excerpts } from '../scripts/docs/gallery.mjs'
import { motionExamples } from '../scripts/docs/motion-examples.mjs'
import { motionCatalog } from '../scripts/docs/motion.mjs'
import { renderPreview } from '../scripts/preview.mjs'
import { queries, paraphrases } from './fixtures/docs-search.mjs'

async function buildDocs(t) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-docs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of ['src', 'public', 'kiem.config.json', 'package.json']) {
    cpSync(new URL('../site/' + file, import.meta.url), join(root, file), { recursive: true })
  }
  const read = (file) => readFileSync(join(root, 'dist', file), 'utf8')
  const routes = await buildSite(root)
  return { root, read, routes }
}

test('kiem.build uses the local Kiem compiler, route budgets and Cloudflare adapter', async (t) => {
  const { root, read, routes } = await buildDocs(t)
  const topics = routes.filter((r) => r.path.startsWith('/docs/'))
  assert.ok(topics.length >= 14)
  assert.ok(topics.every((r) => r.jsBytes === 0 && r.components.includes('DocsShell')))
  assert.ok(routes.some((r) => r.path === '/examples' && r.clientSources.includes('src/components/GuestPass.kiem')))
  assert.ok(routes.some((r) => r.path === '/docs' && r.jsBytes > 0 && r.jsBytes <= 3000))
  assert.ok(routes.some((r) => r.path === '/404'))
  assert.ok(routes.every((r) => r.mode === 'static' && !r.unmeasuredScripts))
  const home = routes.find((r) => r.path === '/')
  const guide = routes.find((r) => r.path === '/guide')
  assert.ok(home.jsBytes > 0 && home.jsBytes <= 3000)
  assert.deepEqual(home.clientSources, ['src/components/Counter.kiem'])
  assert.equal(guide.jsBytes, 0)
  assert.ok(guide.components.includes('Guide'))
  assert.deepEqual(guide.clientSources, [])
  const config = JSON.parse(read('wrangler.jsonc'))
  assert.equal(config.name, 'kiem-build')
  assert.deepEqual(config.routes, [{ pattern: 'kiem.build', custom_domain: true }])
  assert.deepEqual(config.assets, { directory: './client', not_found_handling: '404-page' })
  assert.ok(!existsSync(join(root, 'dist/worker.mjs')))

  const app = createApp(join(root, 'dist/client'), async () => undefined)
  const imageResponse = await app(new Request('https://kiem.build/og.png'))
  assert.equal(imageResponse.status, 200)
  const png = Buffer.from(await imageResponse.arrayBuffer())
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630])
  const pages = new Map()
  const sitemap = read('client/sitemap.xml')
  assert.match(read('client/robots.txt'), /Sitemap: https:\/\/kiem\.build\/sitemap\.xml/)
  const missing = await app(new Request('https://kiem.build/nothing-here'))
  assert.equal(missing.status, 404)
  assert.match(await missing.text(), /Lost a/)
  assert.ok(!sitemap.includes('/404'))
  for (const route of routes.filter((r) => r.path !== '/404')) {
    const path = route.path === '/' ? '/' : route.path + '/'
    const url = 'https://kiem.build' + path
    const response = await app(new Request(url))
    assert.equal(response.status, 200)
    const { window } = new JSDOM(await response.text(), { url })
    t.after(() => window.close())
    const doc = window.document
    assert.equal(doc.querySelector('link[rel=canonical]').href, url)
    assert.ok(sitemap.includes('<loc>' + url + '</loc>'))
    assert.equal(doc.querySelector('nav.primary a[aria-current=page]').href,
      path.startsWith('/docs/') ? 'https://kiem.build/docs/' : url)
    const metadata = key => doc.head.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content
    assert.equal(metadata('og:url'), url)
    assert.equal(metadata('og:image'), 'https://kiem.build/og.png')
    assert.equal(metadata('og:image:width'), '1200')
    assert.equal(metadata('og:image:height'), '630')
    assert.ok(metadata('og:image:alt'))
    assert.equal(metadata('twitter:card'), 'summary_large_image')
    assert.equal(metadata('twitter:image'), metadata('og:image'))
    if (path.startsWith('/docs/') && path !== '/docs/')
      assert.equal(doc.querySelector('.doc-nav [aria-current=page]').href, url)
    assert.equal(doc.querySelectorAll('h1').length, 1)
    assert.equal(doc.querySelector('[data-each],[data-text],[data-if],[data-markdown]'), null)
    for (const asset of doc.querySelectorAll('link[rel=stylesheet],link[rel=icon],img,script[src]')) {
      const file = asset.href || asset.src
      assert.equal((await app(new Request(file))).status, 200, file)
    }
    pages.set(path, doc)
  }
  const catalog = motionCatalog()
  const motion = pages.get('/motion/')
  const proof = routes.find(r => r.path === '/motion')
  assert.equal(proof.jsBytes, 0)
  assert.equal(motion.scripts.length, 0)
  assert.equal(motion.querySelectorAll('figure[data-scroll="fade-up"]').length, 3)
  assert.equal(proof.motion.presets.included, 1)
  assert.equal(read('client' + proof.motion.source), catalog.fade.css)
  assert.equal(motion.querySelector('.motion-output pre code').textContent, catalog.fade.css)
  assert.equal(motion.querySelector('.motion-links .action').href, catalog.fade.editor)
  assert.equal(motion.querySelectorAll('.preset').length, Object.keys(motionExamples).length)
  for (const row of catalog.rows) {
    const example = motion.getElementById(row.id)
    assert.ok(pages.get('/docs/styling/').querySelector('a[href="/motion/#' + row.id + '"]'))
    const link = example.querySelector('a')
    assert.equal(link.href, row.editor)
    const draft = decodeShare(link.hash)
    assert.deepEqual(draft, { ...motionExamples[row.id.replace('-', ':')], motion: true })
    const [source, generated] = example.querySelectorAll('pre code')
    assert.equal(source.textContent, draft.template)
    assert.equal(generated.textContent, row.css)
    assert.equal(example.querySelector('.preset-cost').firstChild.textContent.trim(), Buffer.byteLength(row.css).toLocaleString('en') + ' B')
  }
  const motionLinks = new Set([
    'https://play.kiem.build/#motion', 'https://play.kiem.build/#stack',
    'https://www.elian.codes/demos/kiem-scroll/', 'https://scroll-driven-animations.style/',
    ...catalog.rows.map(row => row.editor),
  ])
  const external = [
    'https://play.kiem.build/',
    'https://github.com/Kiemlabs/kiem',
    'https://github.com/Kiemlabs',
    'https://github.com/Kiemlabs/kiem/tree/main/site',
    'https://github.com/sponsors/ElianCodes',
  ]
  const imageExample = pages.get('/docs/styling/').querySelector('#images a[href="https://github.com/Kiemlabs/kiem/tree/main/examples/images"]')
  const migrationExample = pages.get('/docs/getting-started/').querySelector('#install a[href="https://github.com/Kiemlabs/kiem/tree/main/examples/migration"]')
  assert.ok(migrationExample)
  assert.ok(existsSync(new URL('../examples/migration/README.md', import.meta.url)))
  assert.ok(imageExample)
  assert.ok(existsSync(new URL('../examples/images/prepare.mjs', import.meta.url)))
  const migrationURL = 'https://github.com/Kiemlabs/kiem/blob/main/docs/redirects.md#verify-the-migration-fixture'
  const migration = pages.get('/docs/deployment/').querySelector('#static-adapters a[href="' + migrationURL + '"]')
  assert.ok(migration)
  assert.match(readFileSync(new URL('../docs/redirects.md', import.meta.url), 'utf8'), /^## Verify the migration fixture$/m)
  const collection = pages.get('/docs/routing/').getElementById('collection')
  assert.ok(existsSync(new URL('../docs/content-publishing.md', import.meta.url)))
  const sources = ['https://github.com/Kiemlabs/kiem/tree/main/examples/blog',
    'https://github.com/Kiemlabs/kiem/blob/main/docs/content-publishing.md',
    'https://github.com/Kiemlabs/kiem/blob/main/examples/blog/src/posts.ts']
  for (const url of sources) assert.ok(collection.querySelector('a[href="' + url + '"]'))
  assert.equal(collection.querySelector('pre[aria-label="src/pages/blog/[slug].page.ts"] code').textContent,
    readFileSync(new URL('../examples/blog/src/pages/blog/[slug].page.ts', import.meta.url), 'utf8').trimEnd())
  const tutorial = pages.get('/guide/')
  const guideLinks = [...tutorial.querySelectorAll('a[href^="https://play.kiem.build/#code="]')]
  assert.deepEqual(guideLinks.map(a => a.closest('section').id), ['state', 'fixes'])
  assert.equal(tutorial.querySelector('#server a[href^="https://play.kiem.build/"]'), null)
  for (const link of guideLinks) {
    assert.equal(link.textContent, 'Open in Playground')
    assert.match(link.hash, /^#code=2\./)
  }
  const [counter, broken] = guideLinks.map(link => decodeShare(link.hash))
  assert.equal(counter.template, readFileSync(new URL('../starter/src/components/Counter.kiem', import.meta.url), 'utf8').trim())
  assert.equal(counter.template, tutorial.querySelector('#state pre code').textContent)
  assert.deepEqual(JSON.parse(counter.data), {})
  assert.match(counter.css, /\.counter output\s*\{/)
  assert.match(counter.css, /--mono:/)
  assert.match(counter.css, /@media [^{]+\{ \.counter \{/)
  const compileDraft = draft => render(compile(draft.template, 'index.kiem', { kind: 'page' }), JSON.parse(draft.data))
  assert.match(compileDraft(counter), /data-on-click="count\+\+"/)
  assert.match(tutorial.querySelector('#fixes').textContent, /Intentionally broken example/)
  assert.equal(broken.template, pages.get('/docs/diagnostics/').querySelector('#scope pre code').textContent)
  assert.equal(broken.template, tutorial.querySelector('#fixes pre code').textContent)
  assert.deepEqual(JSON.parse(broken.data), { posts: [{ title: 'Sow basil' }] })
  assert.equal(broken.css, '')
  assert.throws(() => compileDraft(broken), ({ diagnostic: d }) =>
    d.code === 'UNKNOWN_PROPERTY' && d.line === 2 && d.column === 10 && d.edit.after === 'post.title')
  assert.match(compileDraft({ ...broken, template: broken.template.replace('posts.title', 'post.title') }), /<h2>Sow basil<\/h2>/)
  const gallery = pages.get('/examples/')
  assert.deepEqual(routes.find(route => route.path === '/examples').clientSources, ['src/components/GuestPass.kiem'])
  assert.equal(gallery.querySelectorAll('.gallery-cost').length, 34)
  const galleryLinks = new Set()
  const edited = new Set()
  const cards = gallery.querySelectorAll('#examples-starters article')
  assert.equal(cards.length, 9)
  for (const card of cards) {
    const source = 'https://github.com/Kiemlabs/' + card.id
    const template = 'https://github.com/new?template_owner=Kiemlabs&template_name=' + card.id
    for (const href of [source, template]) {
      const link = card.querySelector('a[href="' + href + '"]')
      assert.ok(link, href)
      galleryLinks.add(link)
    }
    assert.equal(card.querySelector('code').textContent, `git clone ${source}.git\ncd ${card.id}\nnpm ci\nnpm run dev`)
  }
  for (const [section, count] of [['demos', 15], ['integrations', 10]]) {
    const items = gallery.querySelectorAll('#examples-' + section + ' li')
    assert.equal(items.length, count)
    for (const item of items) {
      const folder = section + '/' + item.id.slice(section.length + 1)
      const link = item.querySelector('h3 a')
      assert.equal(link.href, 'https://github.com/Kiemlabs/examples/tree/main/' + folder)
      galleryLinks.add(link)
      const editor = item.querySelector('a[href^="https://play.kiem.build/#code="]')
      if (editor) {
        const slug = item.id.slice('demos-'.length)
        const draft = decodeShare(editor.hash)
        assert.equal(draft.template, excerpts[slug].template)
        assert.equal(draft.motion, excerpts[slug].motion)
        edited.add(slug)
        galleryLinks.add(editor)
      }
      assert.ok(item.querySelector('code').textContent.endsWith('cd examples/' + folder + '\nnpm ci\nnpm run dev'))
    }
  }
  assert.deepEqual(edited, new Set(Object.keys(excerpts)))
  const testingGuide = pages.get('/docs/forms/').querySelector(
    'article a[href="https://github.com/Kiemlabs/kiem/blob/main/docs/testing.md"]',
  )
  assert.ok(testingGuide && existsSync(new URL('../docs/testing.md', import.meta.url)))
  const titleGuide = pages.get('/docs/routing/').querySelector(
    'article a[href="https://github.com/Kiemlabs/kiem/blob/main/docs/localized-content.md#translate-the-collection-title"]',
  )
  assert.ok(titleGuide)
  const localizedContent = readFileSync(new URL('../docs/localized-content.md', import.meta.url), 'utf8')
  assert.match(localizedContent, /^## Translate the collection title$/m)
  const ai = pages.get('/docs/build-with-ai/')
  const references = [
    'https://github.com/Kiemlabs/kiem/blob/main/templates/agents/AGENTS.md',
    'https://github.com/Kiemlabs/kiem/tree/main/skills/kiem',
    'https://github.com/Kiemlabs/kiem/blob/main/docs/build-with-ai.md',
    'https://github.com/Kiemlabs/kiem/blob/main/docs/local-mcp.md',
    'https://cursor.com/docs/context/mcp',
    'https://code.claude.com/docs/en/mcp',
    'https://code.visualstudio.com/docs/agents/reference/mcp-configuration',
    'https://developers.openai.com/codex/mcp/',
  ]
  for (const url of references) assert.ok(ai.querySelector('article a[href="' + url + '"]'), url)
  for (const file of ['templates/agents/AGENTS.md', 'skills/kiem/SKILL.md', 'docs/build-with-ai.md', 'docs/local-mcp.md'])
    assert.ok(existsSync(new URL('../' + file, import.meta.url)), file)
  for (const doc of pages.values()) {
    for (const url of external) assert.ok(doc.querySelector('a[href="' + url + '"]'), url)
    assert.equal(doc.querySelector('nav.primary a[href="https://play.kiem.build/"]').textContent, 'Playground')
    assert.equal(doc.querySelector('script[src*="play.js"],#playground'), null)
    for (const link of doc.links) {
      if (doc === ai && references.includes(link.href)) continue
      if (galleryLinks.has(link) || guideLinks.includes(link) || link === migrationExample || link === testingGuide || link === titleGuide) continue
      if (motionLinks.has(link.href) || link === imageExample || link === migration || external.includes(link.href) || (collection.contains(link) && sources.includes(link.href))) continue
      const target = pages.get(link.pathname)
      assert.ok(target, link.href)
      if (link.hash) assert.ok(target.getElementById(link.hash.slice(1)), link.href)
    }
  }
  checkSearch(t, read('client/docs/index.html'), read('client/docs-search.js'), pages)
  assert.ok(!existsSync(join(root, 'dist/client/play.js')))
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies, { kiem: 'file:..' })
  const { tag } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).publishConfig
  const quickstart = 'npm create kiem my-site'
  for (const [path, selector] of [['/', '#get-started'], ['/guide/', '#start'], ['/docs/getting-started/', '#install']]) {
    const section = pages.get(path).querySelector(selector)
    assert.equal(section.querySelector('pre code').textContent, quickstart)
    assert.ok(section.querySelector('pre code .tok-command'))
    assert.match(section.textContent, /minimal.*demo.*Git/s)
    assert.match(pages.get(path).body.textContent, /npm install/)
    assert.match(pages.get(path).body.textContent, /npm run dev/)
  }
  for (const path of ['README.md', 'packages/create-kiem/README.md']) {
    const readme = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    assert.ok(readme.includes(`npm view create-kiem@${tag} version`), path)
    assert.ok(readme.includes(`npm create kiem@${tag} my-site`), path)
    assert.equal(readme.match(/```sh\n([\s\S]*?)\n```/)?.[1], quickstart, path)
    assert.ok(readme.includes('cd my-site\nnpm run dev'), path)
    assert.doesNotMatch(readme, /(?:why|check|inspect) \/guide\b/, path)
  }
  const deployment = pages.get('/docs/deployment/')
  const inline = (section) => [...deployment.querySelectorAll(section + ' p code')].map((el) => el.textContent)
  assert.deepEqual(inline('#node'), ['dist', 'dist/client', '127.0.0.1:3000', 'HOST', 'PORT'])
  assert.deepEqual(inline('#cloudflare'), [
    'kiem add cloudflare', 'dist/wrangler.jsonc', 'dist/worker.mjs', 'cloudflareDomain',
    'wrangler dev --config dist/wrangler.jsonc',
  ])
  assert.ok(deployment.querySelector('#node pre code .tok-command'))
  assert.ok(deployment.querySelector('#cloudflare pre code .tok-string'))
  assert.ok([...pages.get('/guide/').querySelectorAll('td code')].some((el) => el.textContent === 'count++'))
  const cli = pages.get('/docs/cli/')
  assert.ok(cli.querySelector('#create pre code').textContent.includes(quickstart + ' -- --template demo --add tailwind,markdown --git --install'))
  for (const path of ['/', '/guide/', '/docs/getting-started/', '/docs/cli/']) {
    for (const code of pages.get(path).querySelectorAll('pre code'))
      assert.doesNotMatch(code.textContent, /(?:why|check|inspect) \/guide\b/, path)
  }
  assert.match(cli.querySelector('#lsp pre code').textContent, /kiem-lsp --stdio/)
  assert.match(cli.querySelector('#ci pre code').textContent, /fmt --check[\s\S]+lint --deny-warnings/)
  assert.deepEqual([...cli.querySelectorAll('#navigation .tok-binding')].map(el => el.textContent),
    ['post', 'posts', '{{ post.title }}'])
  await checkErrorExamples(t, pages.get('/docs/error-pages/'))
  const signup = pages.get('/docs/forms/')
  await checkJsonContact(t, signup)
  for (const [id, file] of Object.entries({ form: 'pages/signup.kiem', validate: 'shared/signup.ts',
    action: 'pages/signup.page.ts', thanks: 'pages/thanks.kiem', api: 'pages/api/signup.ts' })) {
    const section = signup.getElementById(id)
    const code = section.querySelector('pre code')
    assert.ok(code.querySelector('.tok-keyword, .tok-tag'))
    assert.equal(section.querySelector('figcaption').textContent, 'src/' + file)
    assert.equal(code.textContent, readFileSync(new URL('../examples/forms/src/' + file, import.meta.url), 'utf8').trimEnd())
  }
  await checkSignupStarter(t, signup)
  const source = pages.get('/').querySelector('#counter pre code').textContent
  assert.equal(source, pages.get('/guide/').querySelector('#state pre code').textContent)
  assert.equal(pages.get('/guide/').scripts.length, 0)
  assert.match(pages.get('/docs/diagnostics/').querySelector('.doc-body').textContent, /npm run --silent kiem -- check --json/)

  const diagnostics = pages.get('/docs/diagnostics/')
  assert.deepEqual([...diagnostics.querySelectorAll('#scope .tok-binding')].map(el => el.textContent),
    ['post', 'posts', '{{ posts.title }}'])
  assert.equal(diagnostics.querySelector('#loader .tok-keyword').textContent, 'export')
  assert.equal(JSON.parse(diagnostics.querySelector('#edit pre code').textContent).edit.after, 'post.title')
  assert.ok(pages.get('/examples/').querySelector('.example .tok-tag'))
  // The counter and guest pass have different clients in production, but
  // share one document in the tour. Keep one mount plus the docs search.
  assert.notEqual(pages.get('/').querySelector('script[src^="/_kiem/client-"]').src,
    pages.get('/examples/').querySelector('script[src^="/_kiem/client-"]').src)
  for (const file of ['play.js', 'play.css', 'play/index.html', 'preview.html', 'wrangler.jsonc', 'kiem-manifest.json', 'src/pages/guide.page.ts']) {
    assert.equal((await app(new Request('https://kiem.build/' + file))).status, 404)
  }
})

test('the offline docs tour combines working clients, search and deep links', async t => {
  const { root } = await buildDocs(t)
  const catalog = motionCatalog()
  const preview = await renderPreview(pathToFileURL(join(root, 'dist') + '/'))
  const { window } = new JSDOM(preview, { url: 'https://kiem.build/preview.html', runScripts: 'outside-only' })
  t.after(() => window.close())
  const doc = window.document
  const ids = [...doc.querySelectorAll('[id]')].map((node) => node.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const link of doc.querySelectorAll('a[href^="#"]'))
    assert.ok(doc.getElementById(link.hash.slice(1)), link.hash)
  assert.equal(doc.scripts.length, 2)
  for (const tag of doc.scripts) window.eval(tag.textContent)
  doc.dispatchEvent(new window.Event('DOMContentLoaded'))
  doc.querySelector('#counter [data-on-click="count++"]').click()
  assert.equal(doc.querySelector('#counter output').textContent, '1')
  const search = doc.querySelector('#find-doc')
  assert.equal(doc.querySelector('.doc-search').hidden, false)
  search.value = 'data-model'
  search.dispatchEvent(new window.Event('input'))
  assert.equal(doc.querySelector('#doc-results a').hash, '#docs-state-model')
  search.value = 'routing'
  search.dispatchEvent(new window.Event('input'))
  assert.equal(doc.querySelector('#doc-results a').hash, '#docs-routing-files')
  search.value = '500'
  search.dispatchEvent(new window.Event('input'))
  assert.equal(doc.querySelector('#doc-results a').hash, '#docs-error-pages-server-error')
  search.value = 'meetup schedule'
  search.dispatchEvent(new window.Event('input'))
  assert.equal(doc.querySelector('#doc-results a').hash, '#data')
  search.value = 'no-matching-topic-834'
  search.dispatchEvent(new window.Event('input'))
  assert.match(doc.querySelector('.doc-search [role=status]').textContent, /No matching sections/)
  search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  assert.equal(doc.querySelectorAll('.doc-group[hidden]').length, 0)
  const pass = doc.querySelector('.guest-pass')
  const seats = pass.querySelector('input[type=range]')
  seats.value = '5'
  seats.dispatchEvent(new window.Event('input'))
  assert.equal(pass.querySelector('output').textContent, '5')
  pass.querySelector('input[type=checkbox]').click()
  assert.ok(pass.querySelector('small').hidden)
  assert.ok(doc.querySelector('#main #counter'))
  assert.ok(doc.querySelector('#guide #why'))
  assert.equal(doc.querySelector('#docs-deployment-cloudflare blockquote code').textContent, 'wrangler dev --config dist/wrangler.jsonc')
  assert.ok(doc.querySelector('a[href="#why"]'))
  assert.equal(doc.querySelector('script[src], link[rel="stylesheet"]:not([href^="data:text/css;base64,"]), a[href^="/"]'), null)
  const sheet = doc.querySelector('link[rel="stylesheet"]').href
  assert.equal(Buffer.from(sheet.split(',')[1], 'base64').toString(), catalog.fade.css)
  // Check every destination on the intact DOM. Chromium checks the full tour's
  // computed visibility and navigation with and without scripts in CI.
  for (const [hash, id] of [['#docs', 'docs'], ['#docs-state-model', 'docs-state'], ['#pass', 'examples'], ['#scroll-fold', 'motion']]) {
    assert.equal(doc.getElementById(hash.slice(1))?.closest('main > [data-page]')?.id, id, hash)
  }
})

function checkSearch(t, html, script, pages) {
  const { window } = new JSDOM(html, { url: 'https://kiem.build/docs/', runScripts: 'outside-only' })
  t.after(() => window.close())
  const doc = window.document
  const input = doc.querySelector('#find-doc')
  const results = doc.querySelector('#doc-results')
  const status = doc.querySelector('.doc-search [role=status]')
  const groups = [...doc.querySelectorAll('.doc-group')]
  // Without JS every article and the guide remain reachable. All section
  // links use the same anchors that the generated site exposes.
  assert.ok(doc.querySelector('.doc-search').hidden && results.hidden)
  assert.ok(groups.every(group => !group.hidden))
  assert.ok(doc.querySelector('.doc-intro a[href="/guide/"]'))
  const anchors = []
  for (const [path, page] of pages) {
    if (path !== '/guide/' && (!path.startsWith('/docs/') || path === '/docs/')) continue
    if (path !== '/guide/') assert.ok(doc.querySelector('.doc-group a[href="' + path + '"]'))
    for (const section of page.querySelectorAll('article section[id]')) anchors.push(path + '#' + section.id)
  }
  assert.deepEqual([...results.children].map(a => a.getAttribute('href')).sort(), anchors.sort())
  assert.ok(Buffer.byteLength(html) < 46_500, 'Keep the section index compact')
  window.eval(script)
  const key = (el, key) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  input.getClientRects = () => [{}]
  assert.equal(key(doc.body, '/'), false)
  assert.equal(doc.activeElement, input)
  assert.equal(key(input, '/'), true)
  for (const path of new Set(anchors.map(anchor => anchor.split('#')[0]))) {
    input.value = path.split('/').filter(Boolean).pop()
    input.dispatchEvent(new window.Event('input'))
    assert.equal(results.firstElementChild?.pathname, path, input.value)
  }
  const visited = []
  results.addEventListener('click', event => {
    event.preventDefault()
    visited.push(event.target.closest('a').getAttribute('href'))
  })
  for (const [query, expected, note] of [
    ...queries, ...paraphrases, ['-v', 'cli#doctor'], ['--version', 'cli#doctor'], ['-h', 'cli#help'],
    ['kiem inspect', 'cli#why'], ['data-sh', 'state#visibility'], ['readSignup', 'forms#validate'],
  ]) {
    input.value = query
    input.dispatchEvent(new window.Event('input'))
    const best = results.firstElementChild
    assert.ok(groups.every(group => group.hidden))
    key(input, 'Enter')
    if (!expected) {
      assert.equal(best, null, query)
      assert.equal(visited.length, 0)
      assert.match(status.textContent, /No matching sections/)
      continue
    }
    const [topic, section] = expected.split('#')
    const path = topic === 'guide' ? '/guide/' : '/docs/' + topic + '/'
    assert.equal(visited.pop(), path + '#' + section, query)
    assert.equal(best.querySelector('strong').textContent, pages.get(path).getElementById(section).querySelector('h2').textContent)
    assert.match(status.textContent, new RegExp('^' + results.children.length + ' sections?$'))
    if (note) {
      assert.equal(results.children.length, 1, query)
      assert.match(best.querySelector('small').textContent, note)
    }
  }
  key(input, 'Escape')
  assert.equal(input.value, '')
  assert.ok(results.hidden && groups.every(group => !group.hidden))
  assert.equal(status.textContent, '')
}

async function checkSignupStarter(t, article) {
  const parent = mkdtempSync(join(tmpdir(), 'kiem-signup-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  create(parent, 'site')
  const root = join(parent, 'site')
  add(root, ['node', 'markdown'])
  make(root, 'page', 'signup')
  make(root, 'action', 'signup')
  make(root, 'page', 'thanks')
  mkdirSync(join(root, 'src/shared'), { recursive: true })
  make(root, 'api', 'signup')
  for (const id of ['form', 'validate', 'action', 'thanks', 'api']) {
    const section = article.getElementById(id)
    writeFileSync(join(root, section.querySelector('figcaption').textContent), section.querySelector('pre code').textContent)
  }
  await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const app = createApp(join(root, 'dist/client'), handler)
  const origin = 'https://example.test'
  const post = (path, email) => app(new Request(origin + path, {
    method: 'POST', headers: { origin }, body: new URLSearchParams({ email }),
  }))
  const signup = await app(new Request(origin + '/signup/'))
  assert.match(await signup.text(), /name="email"/)
  const bad = await post('/signup/', 'sam@example')
  assert.equal(bad.status, 422)
  assert.equal(JSDOM.fragment(await bad.text()).querySelector('input').value, 'sam@example')
  const redirect = await post('/signup/', 'sam@example.org')
  assert.equal(redirect.status, 303)
  assert.equal(redirect.headers.get('location'), '/thanks/')
  const thanks = await app(new Request(origin + redirect.headers.get('location')))
  assert.equal(thanks.status, 200)
  assert.match(await thanks.text(), /Address accepted/)
  const json = await post('/api/signup/', 'sam@example.org')
  assert.equal(json.status, 200)
  assert.deepEqual(await json.json(), { ok: true })
}

// Build the actual snippets readers copy, including the highlighted HTML and TypeScript.
async function checkErrorExamples(t, article) {
  const parent = mkdtempSync(join(tmpdir(), 'kiem-error-pages-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  create(parent, 'site')
  const root = join(parent, 'site')
  add(root, ['node'])
  mkdirSync(join(root, 'public'), { recursive: true })
  mkdirSync(join(root, 'src/pages/plants'), { recursive: true })
  for (const file of [
    'src/pages/404.kiem', 'public/error.css', 'src/pages/plants/[slug].kiem', 'src/pages/plants/[slug].page.ts',
    'src/pages/500.kiem', 'src/pages/broken.kiem', 'src/pages/broken.page.ts',
  ]) {
    const code = article.querySelector('pre[aria-label="' + file + '"] code')
    assert.ok(code?.querySelector('[class^=tok-]'), file)
    writeFileSync(join(root, file), code.textContent)
  }
  await buildSite(root)
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href)
  const app = createApp(join(root, 'dist/client'), handler)
  for (const [path, status, title] of [
    ['/test', 404, 'Page not found'],
    ['/archive/missing/', 404, 'Page not found'],
    ['/plants/basil/', 200, 'Growing basil'],
    ['/plants/sage/', 404, 'Plant not found'],
    ['/plants/mint/', 500, 'Could not load this plant'],
    ['/broken/', 500, 'Something went wrong'],
  ]) {
    const response = await app(new Request('https://example.test' + path))
    assert.equal(response.status, status, path)
    assert.match(response.headers.get('content-type'), /text\/html/)
    assert.equal(JSDOM.fragment(await response.text()).querySelector('h1').textContent, title)
  }
}

test('edits to Markdown update article content, metadata, anchors, navigation and search', async t => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-articles-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of ['src', 'public', 'kiem.config.json', 'package.json'])
    cpSync(new URL('../site/' + file, import.meta.url), join(root, file), { recursive: true })
  const file = join(root, 'src/content/docs/layouts.md')
  const description = 'Add a microgreen layout.'
  writeFileSync(file, readFileSync(file, 'utf8')
    .replace(/^# .+\n\n.+/, '# Fresh layouts\n\n' + description)
    .replace('Create a layout](#shell)', 'Make a shell](#shell)') + '\n## [Try another shell](#seed)\n\n**Fresh** content.\n')
  await buildSite(root)
  const doc = path => JSDOM.fragment(readFileSync(join(root, 'dist/client/docs', path, 'index.html'), 'utf8'))
  const article = doc('layouts')
  assert.equal(article.querySelector('h1').textContent, 'Fresh layouts')
  assert.equal(article.querySelector('meta[name=description]').content, description)
  assert.equal(article.querySelector('.doc-toc a[href="#shell"]').textContent, 'Make a shell')
  assert.equal(article.querySelector('#seed strong').textContent, 'Fresh')
  assert.equal(article.querySelector('.doc-nav [aria-current=page]').textContent, 'Fresh layouts')
  assert.ok(doc('').querySelector('a[data-terms*="microgreen"][href="/docs/layouts/#shell"]'))
  assert.equal(doc('').querySelector('a[href="/docs/layouts/#seed"] strong').textContent, 'Try another shell')
  assert.match(doc('templates').querySelector('.doc-pager a:last-child').textContent, /Fresh layouts/)
})

async function checkJsonContact(t, article) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-contact-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  assert.equal(article.querySelectorAll('.doc-intro tbody tr').length, 3)
  for (const dir of ['src/pages', 'src/layouts', 'public']) mkdirSync(join(root, dir), { recursive: true })
  for (const file of ['kiem.config.json', 'src/layouts/Shell.kiem', 'src/pages/contact.kiem', 'public/shared.js', 'public/contact.js']) {
    const code = article.querySelector('#json pre[aria-label="' + file + '"] code').textContent
    assert.equal(code, readFileSync(new URL('../examples/contact/' + file, import.meta.url), 'utf8').trimEnd())
    writeFileSync(join(root, file), code)
  }
  cpSync(new URL('../examples/contact/src/pages/index.kiem', import.meta.url), join(root, 'src/pages/index.kiem'))
  const routes = await analyze(root, { links: true })
  assert.ok(routes.every(r => r.mode === 'static' && !r.methods && r.links.every(link => !link.problem)))
  const page = routes.find(r => r.path === '/contact')
  assert.deepEqual(page.scripts.map(s => s.source), ['/shared.js', '/contact.js'])
  assert.deepEqual(routes.find(r => r.path === '/').scripts.map(s => s.source), ['/shared.js'])
  assert.ok(page.links.some(link => link.method === 'POST' && link.kind === 'host' && link.target === '/api/contact/'))
  await buildSite(root)
  const client = join(root, 'dist/client')
  const preview = createApp(client, async () => undefined)
  const host = createApp(client, mock)
  const origin = 'https://contact.example'
  const endpoint = origin + '/api/contact/'
  const post = () => new Request(endpoint, { method: 'POST', body: 'test' })
  assert.equal((await preview(post())).status, 405)
  assert.equal((await host(post())).status, 415)
  assert.equal((await host(new Request(endpoint))).status, 404)
  const url = origin + '/contact/'
  const html = await (await host(new Request(url))).text()
  const { window } = new JSDOM(html, { url, runScripts: 'outside-only' })
  t.after(() => window.close())
  const doc = window.document
  const form = doc.querySelector('form')
  assert.ok(form.hidden && doc.querySelector('a[href^="mailto:"]'))
  const requests = []
  let respond, offline = false
  window.fetch = (url, init) => {
    requests.push([url, init.method, init.headers['Content-Type'], JSON.parse(init.body)])
    return new Promise((resolve, reject) => {
      respond = async () => {
        if (offline) return reject(new Error('Offline'))
        const result = await host(new Request(url, init))
        resolve(result)
        return result.status
      }
    })
  }
  window.eval(readFileSync(join(client, 'contact.js'), 'utf8'))
  assert.ok(!form.checkValidity())
  assert.equal(form.hidden, false)
  const fields = [...form.querySelectorAll('input, textarea')]
  assert.ok(fields.every(field => field.labels.length))
  const values = ['Sam', 'Test', 'sam@example.org', '', 'A & B', 'Café']
  fields.forEach((field, i) => { field.value = values[i] })
  const send = () => form.dispatchEvent(new window.Event('submit', { cancelable: true }))
  const button = form.querySelector('button')
  button.focus()
  assert.equal(send(), false)
  assert.equal(button.getAttribute('aria-disabled'), 'true')
  assert.ok(fields.every(field => field.readOnly))
  assert.equal(doc.activeElement, button)
  send()
  assert.equal(requests.length, 1)
  assert.equal(await respond(), 422)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(button.getAttribute('aria-disabled'), 'false')
  assert.ok(fields.every(field => !field.readOnly))
  assert.equal(doc.activeElement, button)
  assert.deepEqual(fields.map(field => field.value), values)
  assert.match(form.querySelector('[role=status]').textContent, /Could not confirm/)
  send()
  offline = true
  await respond()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(fields.map(field => field.value), values)
  assert.ok(fields.every(field => !field.readOnly))
  assert.equal(doc.activeElement, button)
  assert.match(form.querySelector('[role=status]').textContent, /Could not confirm/)
  offline = false
  fields[2].value = 'reader@example.test'
  assert.ok(form.checkValidity())
  send()
  const alternative = doc.querySelector('a[href^="mailto:"]')
  alternative.focus()
  assert.equal(await respond(), 204)
  await new Promise(resolve => setTimeout(resolve, 0))
  const request = [endpoint, 'POST', 'application/json', {
    firstName: 'Sam', lastName: 'Test', email: 'sam@example.org', phone: '', subject: 'A & B', message: 'Café',
  }]
  assert.equal(doc.activeElement, alternative)
  const retry = [...request.slice(0, 3), { ...request[3], email: 'reader@example.test' }]
  assert.deepEqual(requests, [request, request, retry])
  assert.ok(fields.every(field => !field.value))
  assert.match(form.querySelector('[role=status]').textContent, /Message sent/)
  if (process.env.GITHUB_ACTIONS && process.platform === 'linux' && process.versions.node.startsWith('24.')
    && !globalThis.Bun && !globalThis.Deno) {
    const { checkContactKeyboard } = await import('./fixtures/signup-chrome.mjs')
    await checkContactKeyboard(root, client, mock)
    t.diagnostic('Chrome verified keyboard submission, focus after 422 and successful JSON retry')
  }
}
