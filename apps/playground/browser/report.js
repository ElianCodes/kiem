import { encodeShare } from './share.js'

// Local budget for the complete, percent-encoded GitHub URL, including the form URL.
const maxPrefill = 4096
const code = text => '    ' + text.replaceAll('\n', '\n    ')

export function reproduction(form, running, draft, diagnostic, steps, requested, observed = '') {
  let link
  try { link = 'https://play.kiem.build/' + encodeShare(draft, running ?? requested) }
  catch { /* The editor can hold more source than share links permit. */ }

  const identity = pair => 'Kiem ' + pair.compiler + ' compiler · Preview runtime ' + pair.previewRuntime
  const fields = { area: 'Website and playground', version: running ? identity(running) : 'No build running' }
  if (requested === null) fields.version += ' · Original versions unknown'
  if (requested && (requested.compiler !== running?.compiler || requested.previewRuntime !== running?.previewRuntime))
    fields.version += ' · Requested ' + identity(requested)
  const lines = [fields.version]
  if (diagnostic) {
    const { code: id, file, line, column, message } = diagnostic
    const location = [file, line, column].filter(Boolean).join(':')
    fields.actual = code([id, location, message].filter(Boolean).join(' · '))
    lines.push(fields.actual)
  }
  if (link) {
    fields.playground = link
    lines.push(link)
  } else {
    lines.push('Playground inputs (JSON)', code(JSON.stringify(draft, null, 2)))
  }
  lines.push('Area', fields.area)
  if (observed.trim()) {
    fields.actual = fields.actual ? fields.actual + '\n\n' + observed : observed
    lines.push('What happened instead', observed)
  }
  if (steps) {
    fields.reproduce = steps
    lines.push('Steps', steps)
  }

  let href
  if (link) {
    const url = new URL(form)
    for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value)
    // URL serializes non-ASCII input and the inner fragment as percent escapes.
    if (url.href.length <= maxPrefill) href = url.href
  }
  return { href, markdown: lines.join('\n\n'), link }
}

export function setupReview(byId, current) {
  const panel = byId('review')
  const steps = byId('steps')
  const observed = byId('observed')
  const markdown = byId('markdown')
  const copy = byId('copy-markdown')
  const feedback = byId('feedback')
  const github = byId('draft')
  const files = byId('files')

  function update() {
    if (!panel.open) return
    const { draft, response, running, requested } = current()
    byId('wait').hidden = !!response
    byId('snapshot').hidden = !response
    if (!response) return
    const { href, link, markdown: text } = reproduction(
      byId('manual').href, running, draft, response.diagnostics[0], steps.value, requested, observed.value,
    )
    files.textContent = JSON.stringify(draft, null, 2)
    markdown.value = text
    markdown.scrollTop = 0
    feedback.textContent = ''
    github.hidden = byId('handoff').hidden = !href
    if (href) github.href = href
    else github.removeAttribute('href')
    byId('fallback').textContent = href ? 'If the area is blank, choose Website and playground. For other missing fields, paste the Markdown in the blank form.' :
      link ? 'Too long to prefill GitHub. Copy the full Markdown and paste it in the blank form.' :
        'This example exceeds the share limit. The Markdown includes all inputs. Reduce the example or paste it manually.'
  }

  function open() {
    steps.value = ''
    observed.value = ''
    files.parentElement.open = false
    panel.showModal()
    panel.scrollTop = 0
    update()
  }
  byId('report').onclick = byId('reproduction').onclick = open
  byId('close').onclick = () => panel.close()
  steps.oninput = observed.oninput = update
  copy.onclick = async () => {
    const text = markdown.value
    const { response } = current()
    if (!response || !panel.open) return
    const fresh = () => panel.open && response === current().response && text === markdown.value
    try {
      await navigator.clipboard.writeText(text)
      if (fresh()) feedback.textContent = 'Reproduction copied.'
    } catch {
      if (!fresh()) return
      feedback.textContent = 'Clipboard unavailable. Copy the selected text manually.'
      markdown.focus()
      markdown.select()
    }
  }

  return {
    invalidate() {
      if (panel.open) panel.close()
      byId('snapshot').hidden = true
      github.removeAttribute('href')
      markdown.value = ''
      byId('reproduction').hidden = true
    },
    compiled(error) {
      byId('reproduction').hidden = !error
      update()
    },
  }
}
