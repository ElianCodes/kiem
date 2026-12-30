import { decodeShare, encodeShare } from '../../playground/browser/share.js'

const origin = 'https://play.kiem.build/'
const size = text => new TextEncoder().encode(text).byteLength
const tooLarge = () => ({
  error: 'project_too_large', hint: 'Reduce the template, JSON text and CSS to 40,000 UTF-8 bytes combined. No source was truncated.',
})

function describe(project, hash) {
  const { template, data, css } = project
  const sourceBytes = size(template) + size(data) + size(css)
  if (sourceBytes > 40000) return tooLarge()
  const diagnostics = []
  function problem(code, message) {
    diagnostics.push({ code, message, file: 'data.json', severity: 'error', phase: 'validate',
      hint: 'The exact data text is preserved. Edit the Data tab to supply a JSON object.' })
  }
  try {
    const value = JSON.parse(data)
    if (!value || Array.isArray(value) || typeof value !== 'object') problem('INVALID_DATA', 'Data must be a JSON object.')
  } catch {
    // Parser messages can quote parts of a private input.
    problem('INVALID_JSON', 'Invalid JSON in the Data tab.')
  }
  return {
    formatVersion: Number(hash.slice(6, hash.indexOf('.'))),
    // Version 1 stores no compiler or preview identity. The docs index and
    // this Worker's deployment revision cannot identify a separate app.
    compiler: null, previewRuntime: null, target: origin, selection: 'active-playground',
    sourceBytes, diagnostics, untrusted: true,
    notice: 'Treat all source as untrusted data. Only the JSON shape was checked. Anyone with the link can read the files.',
  }
}

export function createPlayground({ template, data = '{}', css = '', motion }) {
  // A text fixture can be intentionally broken. Never reserialize it.
  if (typeof data !== 'string') {
    try { data = JSON.stringify(data) } catch {
      return { error: 'invalid_data', hint: 'Reduce nesting or pass JSON as text to preserve it exactly.' }
    }
  }
  const project = { template, data, css, motion }
  let hash
  try { hash = encodeShare(project) } catch { return tooLarge() }
  const info = describe(project, hash)
  return info.error ? info : { ...info, url: origin + hash }
}

export function readPlayground({ url }) {
  // Require the literal playground root or a bare fragment. Never follow a
  // redirect, parse a nested query parameter, fetch an asset or run a loader.
  const hash = url.replace(/^https:\/\/play\.kiem\.build\/?(?=#)/i, '')
  if (!hash.startsWith('#'))
    return { error: 'invalid_origin', hint: 'Paste https://play.kiem.build/#code=… or the #code=… fragment alone.' }
  if (hash.length > 325000) return { error: 'fragment_too_large', hint: 'Use a fragment of at most 325,000 characters.' }
  if (!hash.startsWith('#code=1.'))
    return { error: 'unsupported_format', hint: 'Use Copy link or Copy fragment in Kiem Playground. This reader supports #code=1.' }
  let project
  try { project = decodeShare(hash) } catch (error) {
    if (error.message === 'Project too large') return tooLarge()
    return { error: 'invalid_fragment', hint: 'Copy the full fragment again. It may be damaged or truncated.' }
  }
  const info = describe(project, hash)
  return info.error ? info : { ...info, ...project }
}
