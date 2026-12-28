import { highlight } from './template.js'
import type { Diagnostic } from './diagnostic.js'
import { diagnosticsFor, formatDiagnostics, formatFrame, report } from './reporter.js'

// Error pages must work even when the project's HTML, CSS or loaders won't compile.
// Keep source snippets and diagnostic text out of executable markup.
function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function location({ file, line, column }: Pick<Diagnostic, 'file' | 'line' | 'column'>) {
  return escape([file, line, column].filter((part) => part !== undefined).join(':'))
}

function sourceFrame(frame: string, file?: string) {
  return frame.split('\n').map(line => {
    const prefix = line.match(/^[> ] +\d+ \| /)?.[0]
    if (!prefix) return `<span class="marker">${escape(line)}</span>`
    return escape(prefix) + highlight(line.slice(prefix.length), file?.split('.').at(-1) ?? '')
  }).join('\n')
}

function card(d: Diagnostic, root: string) {
  const frame = formatFrame(d, root, { dev: true })
  return `<article>
    <div class="meta"><code>${escape(d.code)}</code> ${escape(d.phase)} · ${escape(d.route ?? '')}</div>
    <h2>${escape(d.message)}</h2>
    ${d.file ? `<p class="location">${d.origin === 'generated' ? 'Generated HTML · ' : ''}${location(d)}</p>` : ''}
    ${frame ? `<pre tabindex="0" aria-label="Source"><code>${sourceFrame(frame, d.file)}</code></pre>` : ''}
    ${d.hint ? `<p class="hint">${escape(d.hint)}</p>` : ''}
    ${d.suggestion && !d.hint?.includes('Did you mean') && !d.hint?.includes(d.suggestion) ? `<p>Did you mean <code>${escape(d.suggestion)}</code>?</p>` : ''}
    ${d.related?.map((item) => `<p>${escape(item.message)} · <code>${location(item)}</code></p>`).join('') ?? ''}
  </article>`
}

const styles = `
  :root { color: #143d30; background: #eff5e7; font: 100%/1.55 system-ui, sans-serif }
  main { width: min(54rem, 92%); margin: clamp(2rem, 8vh, 5rem) auto; overflow-wrap: anywhere }
  h1, .meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: .75rem; font-size: 1rem }
  h1 { justify-content: space-between }
  code, .location, .meta { font: .9rem/1.6 ui-monospace, monospace }
  article { padding: clamp(1rem, 4vw, 2rem); background: #fff; border: 1px solid #143d3030; border-radius: 1rem; margin-block: 1rem }
  .meta code { color: #922f17; background: #fff0e8; padding: .15rem .5rem; border-radius: .3rem; font-weight: 600 }
  h2 { font-size: clamp(1.25rem, 3vw, 1.65rem); line-height: 1.3; margin: 1rem 0 }
  p { margin: 1rem 0 0 }
  pre { background: #102e25; color: #f2f7f2; border-radius: .6rem; padding: 1rem; overflow: auto; margin: .6rem 0 0 }
  .tok-tag, .tok-keyword { color: #ffa78f }
  .tok-attr, .tok-type { color: #98daf7 }
  .tok-string { color: #c5f47e }
  .tok-number, .tok-binding, .marker { color: #ffda84 }
  .tok-operator, .tok-comment { color: #a2cec0 }
  .hint { border-left: .25rem solid #72af58; padding-left: .8rem }
  summary { cursor: pointer; font-weight: 600 }
  details pre { user-select: all; white-space: pre-wrap }
`

export function devError(
  error: unknown,
  root: string,
  path: string,
  accept: string | undefined,
  log: (message: string) => void,
): Response {
  const diagnostics = diagnosticsFor(error, root, { dev: true }).map((d) => ({ ...d, route: d.route ?? path }))
  const { code } = diagnostics[0]!
  const payload = report('dev', diagnostics)
  const headers = { 'Cache-Control': 'no-store', Vary: 'Accept', 'X-Content-Type-Options': 'nosniff' }
  log(formatDiagnostics(diagnostics, root, { dev: true }))
  const json = accept?.split(',').some((item) =>
    /^application\/json\s*(?:;|$)/i.test(item.trim()) && !/;\s*q=0(?:\.0*)?\s*(?:;|$)/i.test(item),
  )
  if (json) {
    return Response.json(payload, { status: 500, headers })
  }
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(code)} · Kiem</title>
    <style>${styles}</style>
    <script type="module" src="/@vite/client"></script>
  </head>
  <body>
    <main>
      <h1>Kiem development <span>${diagnostics.length === 1 ? '1 error' : diagnostics.length + ' errors'}</span></h1>
      ${diagnostics.map((d) => card(d, root)).join('')}
      <details>
        <summary>JSON for coding agents</summary>
        <pre tabindex="0"><code>${highlight(JSON.stringify(payload, null, 2), 'json')}</code></pre>
      </details>
    </main>
  </body>
</html>`
  return new Response(html, { status: 500, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
}
