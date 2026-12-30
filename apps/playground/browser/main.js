import { tokenize } from 'kiem/highlight'
import { examples } from './examples.js'
import { encodeShare, readShare, sourceBytes, sourceLimit } from './share.js'
import { builds, defaults, supported } from './builds.js'
import { setupReview } from './report.js'

const byId = id => document.getElementById('play-' + id)
const root = document.getElementById('playground')
const input = byId('input')
const overlay = byId('highlight')
const frame = byId('frame')
const result = byId('result')
const menu = byId('example')
const settings = byId('settings')
const motionToggle = byId('motion')
const defaultHelp = byId('help').textContent
const languages = { template: 'kiem', data: 'json', css: 'css' }
const pretty = value => JSON.stringify(value, null, 2)
const size = text => new TextEncoder().encode(text).length
let draft, initial, shared, messageTimeout, timer, watchdog, worker
let current = 'template'
let output = 'preview'
let response
let revision = 0
let running = defaults
const review = setupReview(byId, () => ({ draft, response, running, requested: shared?.requested }))

function chooseBuild(pair) {
  running = supported(pair) ? pair : null
  const requested = shared?.requested
  byId('requested').hidden = !shared
  byId('requested').textContent = requested
    ? 'Requested compiler ' + requested.compiler + ' · Preview runtime ' + requested.previewRuntime
    : 'Original compiler and preview runtime unknown. This older link opens on the current release.'
  byId('retry').hidden = !!running
  byId('builds').hidden = !running
  if (!running) return
  byId('compiler').value = running.compiler
  byId('runtime').value = running.previewRuntime
  byId('running').textContent = 'Running compiler ' + running.compiler + ' · Preview runtime ' + running.previewRuntime
}

for (const id of ['compiler', 'runtime']) {
  const select = byId(id)
  for (const { version } of builds) select.add(new Option(version, version))
  select.onchange = () => {
    chooseBuild({ compiler: byId('compiler').value, previewRuntime: byId('runtime').value })
    compile()
  }
}
byId('retry').onclick = () => {
  chooseBuild(defaults)
  compile()
  byId('running').focus()
}

function paint(code, text, language) {
  // Keep the editor a plain textarea, with an inert token layer underneath.
  if (text.length > 65000) { code.textContent = text; return }
  const fragment = document.createDocumentFragment()
  for (const { kind, text: value } of tokenize(text, language)) {
    if (!kind) fragment.append(value)
    else {
      const token = document.createElement('span')
      token.className = 'tok-' + kind
      token.textContent = value
      fragment.append(token)
    }
  }
  code.replaceChildren(fragment)
}

function syncScroll() {
  overlay.parentElement.scrollTop = input.scrollTop
  overlay.parentElement.scrollLeft = input.scrollLeft
}

function paintEditor() {
  const text = input.value
  paint(overlay, text.endsWith('\n') ? text + ' ' : text, languages[current])
  byId('lines').textContent = text.split('\n').map((_, i) => i + 1).join('\n')
  syncScroll()
}

function message(text) {
  byId('message').textContent = text
  clearTimeout(messageTimeout)
  messageTimeout = setTimeout(() => { byId('message').textContent = '' }, 3500)
}

function select(group, name) {
  const buttons = root.querySelectorAll('[data-' + group + ']')
  for (const button of buttons) {
    const on = button.dataset[group] === name
    button.setAttribute('aria-selected', String(on))
    button.tabIndex = on ? 0 : -1
  }
  byId(group === 'input' ? 'source' : 'output').setAttribute('aria-labelledby', 'play-tab-' + name)
  if (group === 'input') {
    current = name
    input.setAttribute('aria-label', byId('tab-' + name).textContent)
    input.value = draft[name]
    input.setSelectionRange(0, 0)
    input.scrollTop = input.scrollLeft = 0
    paintEditor()
  } else {
    output = name
    result.parentElement.scrollTop = result.parentElement.scrollLeft = 0
    paintOutput()
  }
}

function outputText() {
  if (!response) return ''
  if (output === 'diagnostics') return pretty({
    diagnosticsVersion: 1, ok: !response.diagnostics.length, command: 'playground',
    diagnostics: response.diagnostics,
    ...(response.diagnostics.length ? { error: { code: response.diagnostics[0].code, message: response.diagnostics[0].message } } : {}),
  })
  if (output === 'ast' && response.ast) return pretty(response.ast)
  if (output === 'motion') return response.motion?.css ?? pretty(response.diagnostics)
  return response.html ?? pretty(response.diagnostics)
}

function paintOutput() {
  const preview = output === 'preview'
  frame.hidden = !preview
  result.parentElement.hidden = preview
  const motion = output === 'motion'
  byId('copy').disabled = !response || (motion && !response.motion?.css)
  if (preview) return
  if (motion && response?.motion) {
    paint(result, response.motion.css || '/* No Motion CSS generated. */', 'css')
  } else paint(result, outputText(), output === 'html' && response?.html !== undefined ? 'html' : 'json')
}

function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function errorView(d) {
  const source = d.file === 'data.json' ? draft.data : draft.template
  const lines = source.split('\n')
  const excerpt = d.line && d.origin !== 'generated' ? lines[d.line - 1] : ''
  const marker = ' '.repeat(Math.min(40000, Math.max(0, (d.column ?? 1) - 1))) +
    '^'.repeat(Math.max(1, (d.endColumn ?? 1) - (d.column ?? 1)))
  return `<main style="color:#143d30;padding:clamp(16px,5vw,36px);font:16px/1.5 system-ui;overflow-wrap:anywhere">
    <strong style="color:#9e371c">${escape(d.code)}</strong>
    <h2>${escape(d.message)}</h2>
    ${excerpt ? '<pre style="overflow:auto;padding:16px;background:#102e25;color:#eff5e7;border-radius:8px">' + escape(excerpt + '\n' + marker) + '</pre>' : ''}
    <p>${escape(d.hint ?? 'Check the source and try again.')}</p>
    </main>`
}

const fix = document.createElement('button')
fix.type = 'button'
fix.hidden = true
fix.className = 'play-fix'
byId('status').after(fix)
fix.onclick = () => {
  const d = response?.diagnostics[0]
  if (!d?.edit || d.origin !== 'source') return
  const parts = draft.template.split('\n')
  const line = parts[d.line - 1]
  if (line?.slice(d.column - 1, d.endColumn - 1) !== d.edit.before) return
  parts[d.line - 1] = line.slice(0, d.column - 1) + d.edit.after + line.slice(d.endColumn - 1)
  draft.template = parts.join('\n')
  select('input', 'template')
  input.focus()
  compile()
}

function preview(html) {
  // Navigating an attached iframe adds a browser history entry for each edit.
  // Install the next document as the frame's initial page instead.
  const parent = frame.parentElement
  frame.remove()
  frame.srcdoc = html
  parent.prepend(frame)
}

function display(value) {
  response = value
  const d = response.diagnostics[0]
  const location = d && [d.file, d.line, d.column].filter(Boolean).join(':')
  root.dataset.error = String(!!d)
  byId('status').textContent = d ? [d.code, location].filter(Boolean).join(' · ') :
    'Compiled · ' + size(response.html).toLocaleString('en') + ' B HTML'
  if (response.motion) {
    const { bytes, presets } = response.motion
    byId('status').textContent += ` · ${bytes.toLocaleString('en')} B Motion CSS · ${presets.included}/${presets.available} presets`
  }
  byId('js').textContent = d ? '' : (response.interactive ? size(__CLIENT__).toLocaleString('en') : '0') + ' B JS'
  fix.hidden = !(d?.origin === 'source' && d.edit)
  if (!fix.hidden) fix.textContent = 'Use ' + d.edit.after
  // The iframe has an opaque origin. Only our own runtime can execute.
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
  const policy = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`
  const style = d ? '' : draft.css.replaceAll('<', '\\3c ')
  const motion = response.motion?.css ? `<style data-generated="motion">${response.motion.css.replaceAll('<', '\\3c ')}</style>` : ''
  const runtime = response.interactive ? `<script nonce="${nonce}">${__CLIENT__}<\/script>` : ''
  preview(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
    <style>body{margin:0;font:16px/1.5 system-ui;color:#143d30}${style}</style>${motion}${runtime}${d ? errorView(d) : response.html}`)
  paintOutput()
  review.compiled(d)
}

function failure(code, message) {
  display({ diagnostics: [{ severity: 'error', phase: 'render', code, message }] })
}

const workerURL = URL.createObjectURL(new Blob([__COMPILER__], { type: 'text/javascript' }))
function compile(delay = 0) {
  clearTimeout(timer)
  clearTimeout(watchdog)
  // Invalidate before debouncing. Even an already queued worker reply belongs
  // to the previous input, and must never be attached to a fresh report.
  const id = ++revision
  review.invalidate()
  fix.hidden = true
  if (response?.diagnostics.length) preview('')
  response = undefined
  root.dataset.error = 'false'
  byId('status').textContent = 'Compiling…'
  byId('js').textContent = ''
  paintOutput()
  if (delay) timer = setTimeout(() => send(id), delay)
  else send(id)
}

function send(id) {
  if (!running)
    return failure('BUILD_UNAVAILABLE', 'The requested compiler or preview runtime is unavailable. Choose Retry on current to run these inputs on the current release.')
  if (sourceBytes(draft) > sourceLimit)
    return failure('SOURCE_LIMIT', 'Keep the three source files below 40 KB in total.')
  try {
    if (!worker) worker = new Worker(workerURL)
  } catch {
    return failure('COMPILER_UNAVAILABLE', 'This browser blocked the compiler worker. Open the hosted playground or start the local dev server.')
  }
  const active = worker
  const abort = () => {
    if (id !== revision || worker !== active) return
    active.terminate()
    worker = undefined
    failure('COMPILER_UNAVAILABLE', 'Compilation stopped. Reduce nested loops or reset the example.')
  }
  active.onerror = abort
  watchdog = setTimeout(abort, 3000)
  active.onmessage = ({ data }) => {
    if (id !== revision || data.revision !== id) return
    clearTimeout(watchdog)
    display(data)
  }
  active.postMessage({ template: draft.template, data: draft.data, motion: draft.motion, revision: id, version: running.compiler })
}

function refreshOutput(view) {
  motionToggle.checked = draft.motion
  byId('tab-motion').hidden = !draft.motion
  byId('help').textContent = draft.motion ? 'Experimental Motion · Inspect the generated styles in Motion CSS.' : defaultHelp
  select('output', view)
  compile()
}

function example({ template, data, css, motion }) {
  const initial = { template, data, css, motion: motion === true }
  return { initial, draft: { ...initial } }
}

function load(state) {
  initial = state.initial
  draft = state.draft
  byId('branch').hidden = !shared
  if (!shared) chooseBuild(defaults)
  if (shared) {
    const fork = shared.view === 'fork'
    byId('fork').textContent = fork ? 'View original' : shared.fork ? 'Return to fork' : 'Fork example'
    byId('branch-help').textContent = fork
      ? 'Fork · Reset restores the inputs from when you forked.'
      : 'Original · Reset restores the shared inputs.'
  }
  settings.open = false
  select('input', 'template')
  refreshOutput('preview')
}

// Keep both drafts in this tab. The URL stays at the source, and history holds
// only which side was visible. A copied link always contains just its inputs.
function showSide(view) {
  shared.view = view
  load(shared[view])
}

byId('fork').onclick = () => {
  if (!shared.fork) {
    shared.fork = example(draft)
    shared.original = example(initial)
  }
  const view = shared.view === 'fork' ? 'original' : 'fork'
  try { history.pushState({ kiemView: view }, '') } catch { /* The switch also works without history. */ }
  showSide(view)
}

window.addEventListener('popstate', event => {
  if (shared?.fork && shared.hash === location.hash)
    showSide(event.state?.kiemView === 'fork' ? 'fork' : 'original')
})

function changed(state) {
  const differs = inputs => Object.keys(state.draft).some(key => state.draft[key] !== inputs[key])
  return differs(shared.original.initial) && (!state.copied || differs(state.copied))
}

function unsaved() {
  return shared && (changed(shared.original) || (shared.fork && changed(shared.fork)))
}

function leaveShared() {
  if (unsaved() && !window.confirm('Discard uncopied edits and open another example?')) return false
  shared = undefined
  return true
}

window.addEventListener('beforeunload', event => {
  if (!unsaved()) return
  event.preventDefault()
  event.returnValue = true
})

motionToggle.onchange = () => {
  draft.motion = motionToggle.checked
  refreshOutput(output === 'motion' && !draft.motion ? 'preview' : output)
}
settings.onkeydown = event => {
  if (event.key !== 'Escape' || !settings.open) return
  settings.open = false
  settings.querySelector('summary').focus()
}
for (const type of ['click', 'focusin']) {
  document.addEventListener(type, event => {
    if (settings.open && !settings.contains(event.target)) settings.open = false
  })
}

if (location.protocol === 'file:') byId('share').lastChild.textContent = ' Copy fragment'

function openHash() {
  try {
    const source = readShare(location.hash)
    if (source) {
      if (!menu.querySelector('[value="shared"]')) menu.add(new Option('Shared example', 'shared'))
      menu.value = 'shared'
      shared = { hash: location.hash, original: example(source.inputs), requested: source.requested }
      chooseBuild(source.requested ?? defaults)
      showSide('original')
      return
    }
  } catch {
    message('This share link is invalid. The first example is open instead.')
  }
  const id = location.hash ? location.hash.slice(1) : root.dataset.initialExample
  const index = id ? Math.max(0, examples.findIndex(example => example.id === id)) : 0
  menu.value = String(index)
  load(example(examples[index]))
}

async function copy(text, success = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text)
    message(success)
    return true
  } catch {
    window.prompt('Copy this text', text)
  }
}

byId('share').onclick = async () => {
  try {
    const hash = encodeShare(draft, running ?? shared.requested)
    const side = shared?.[shared.view]
    const inputs = { ...draft }
    if (!side) {
      try { history.replaceState(null, '', hash) } catch { /* Local files may not allow URL changes. */ }
    }
    // Never put local directory names on the clipboard.
    const copied = location.protocol === 'file:'
      ? await copy(hash, 'Copied the fragment. Paste it after a playground URL.')
      : await copy(location.href.split('#')[0] + hash)
    if (copied && side) side.copied = inputs
  } catch { message('This example is too large to share.') }
}
byId('copy').onclick = () => copy(outputText())
byId('reset').onclick = () => {
  const state = example(initial)
  if (shared) shared[shared.view] = state
  load(state)
}
for (const [i, example] of examples.entries()) menu.add(new Option(example.name, String(i)))
menu.onchange = () => {
  if (!leaveShared()) { menu.value = 'shared'; return }
  if (menu.value === 'shared') return openHash()
  load(example(examples[Number(menu.value)]))
}
for (const group of ['input', 'output']) {
  const tabs = [...root.querySelectorAll('[data-' + group + ']')]
  for (const tab of tabs) {
    tab.onclick = () => select(group, tab.dataset[group])
    tab.onkeydown = event => {
      const visible = tabs.filter(button => !button.hidden)
      const index = visible.indexOf(tab)
      const direction = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: visible.length - 1 }[event.key]
      if (direction === undefined) return
      event.preventDefault()
      const next = visible[(direction + visible.length) % visible.length]
      next.click()
      next.focus()
    }
  }
}
input.onscroll = syncScroll
input.oninput = () => {
  draft[current] = input.value
  paintEditor()
  compile(140)
}
root.querySelector('a[href="#play-input"]').onclick = event => {
  event.preventDefault()
  input.focus()
}
window.addEventListener('hashchange', () => {
  const sample = examples.some(example => example.id && location.hash === '#' + example.id)
  if (location.hash && !sample && !location.hash.startsWith('#code=')) return
  if (shared?.hash === location.hash) return
  if (!leaveShared()) {
    history.replaceState({ kiemView: shared.view }, '', shared.hash)
    return
  }
  openHash()
})
openHash()
