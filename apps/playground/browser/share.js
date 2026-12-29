// Versioned UTF-8 fragments. Source text stays in the browser until a user shares a link.
function project(value) {
  if (!value || !['template', 'data', 'css'].every(key => typeof value[key] === 'string'))
    throw new Error('Invalid project')
  const { template, data, css } = value
  if (new TextEncoder().encode(template + data + css).length > 40000) throw new Error('Project too large')
  // Old fragments have no motion flag. Never infer opt-in from markup.
  return { template, data, css, ...(value.motion === true ? { motion: true } : {}) }
}

export function encodeShare(draft) {
  const bytes = new TextEncoder().encode(JSON.stringify(project(draft)))
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return '#code=1.' + btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function decodeShare(hash) {
  if (!hash.startsWith('#code=')) return null
  if (hash.length > 325000 || !/^#code=1\.[\w-]+$/.test(hash)) throw new Error('Invalid share link')
  const bytes = Uint8Array.from(atob(hash.slice(8).replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
  return project(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
}
