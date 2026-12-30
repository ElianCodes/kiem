import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { encodeShare } from '../../apps/playground/browser/share.js'
import { compile, render, validate } from '../../lib/template.js'

// Explicitly opt in individual complete examples. Other fences include
// loaders, partial edits and components that need their surrounding project.
function section(tokens, anchor) {
  const heading = token => token.type === 'heading' && token.depth === 2
  const start = tokens.findIndex(token => heading(token) && token.text.endsWith('](#' + anchor + ')'))
  if (start < 0) throw Error('Missing Playground section #' + anchor)
  const end = tokens.findIndex((token, i) => i > start && heading(token))
  return tokens.slice(start, end < 0 ? undefined : end)
}

function fence(source, anchor, caption) {
  const blocks = section(source, anchor).filter(token => token.type === 'code' && token.lang === caption)
  if (blocks.length !== 1) throw Error('Expected one ' + caption + ' in #' + anchor)
  return blocks[0]
}

// Include the counter's original palette, typography and responsive rules.
// Keep the full site's navigation and unrelated page styles out of the editor.
function counterSheet(css) {
  const { window } = new JSDOM('<style></style>')
  try {
    const style = window.document.querySelector('style')
    style.textContent = css
    const relevant = rule => rule.selectorText === ':root' || /\.counter\b/.test(rule.selectorText)
    const sheet = []
    for (const rule of style.sheet.cssRules) {
      if (relevant(rule)) sheet.push(rule.cssText)
      if (rule.media) {
        const nested = [...rule.cssRules].filter(relevant)
        if (nested.length) sheet.push('@media ' + rule.media.mediaText + ' { ' + nested.map(r => r.cssText).join(' ') + ' }')
      }
    }
    if (!sheet.some(line => line.startsWith('.counter {'))) throw Error('Missing Playground counter styles')
    return sheet.join('\n')
  } finally { window.close() }
}

function link(template, values, css, expected) {
  // The Playground owns the share version, UTF-8 byte limit and encoding.
  const hash = encodeShare({ template, data: JSON.stringify(values, null, 2), css })
  const file = 'index.kiem'
  let actual
  try {
    const ast = compile(template, file, { kind: 'page' })
    validate(render(ast, values), file, { template: ast, components: {} })
  } catch (error) {
    actual = error.diagnostic
    if (!expected || !actual) throw error
  }
  if (expected && (['code', 'phase', 'line', 'column', 'endColumn'].some(field => actual?.[field] !== expected[field]) ||
    actual?.edit?.before !== expected.edit.before || actual?.edit?.after !== expected.edit.after))
    throw Error('Teaching example should report ' + expected.code + ' with the documented edit')
  return '[Open in Playground](https://play.kiem.build/' + hash + ')'
}

export function playgroundGuide(read) {
  const guide = marked.lexer(read('starter/src/content/guide.md'))
  const diagnostics = marked.lexer(read('site/src/content/docs/diagnostics.md'))
  const counter = fence(guide, 'state', 'kiem @src/components/Counter.kiem')
  const working = link(read('starter/src/components/Counter.kiem').trim(), {}, counterSheet(read('starter/public/style.css')))
  const expected = JSON.parse(fence(diagnostics, 'edit', 'json Selected fields from diagnostics[0]').text)
  const scope = fence(diagnostics, 'scope', 'kiem ' + expected.file)
  // Only share the documented fixture. Never execute a loader to create a link.
  const loader = fence(diagnostics, 'loader', 'ts src/pages/blog.page.ts')
  const fixture = /return \{ posts: \[\{ title: '([^'\\\n]+)' \}\] \}/.exec(loader.text)
  if (!fixture) throw Error('Expected the one-post fixture from diagnostics#loader')
  const broken = link(scope.text, { posts: [{ title: fixture[1] }] }, '', expected)
  const [fixes] = section(guide, 'fixes')
  return guide.map(block => {
    if (block === counter) return block.raw + '\n\n' + working + ' to try this counter on its own.'
    if (block === fixes) return block.raw + '\n\n' +
      '**Intentionally broken example.** This loop tries to read a title from the whole list.\n\n' +
      scope.raw.trimEnd() + '\n\n' + broken + ' to fix `' + expected.code + '` on line ' + expected.line + '. ' +
      'The Data tab contains [one post](/docs/diagnostics/#loader).'
    return block.raw
  }).join('')
}
