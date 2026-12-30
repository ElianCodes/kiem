import { zlibSync, unzlibSync } from 'fflate/browser'
import { defaults } from './builds.js'

// Versioned UTF-8 fragments. Source text stays in the browser until a user shares a link.
export const sourceLimit = 40000
export const fragmentLimit = 325000
export function sourceBytes({ template, data, css }) {
  const encoder = new TextEncoder()
  return [template, data, css].reduce((n, file) => n + encoder.encode(file).length, 0)
}

function project(value) {
  if (!value || !['template', 'data', 'css'].every(key => typeof value[key] === 'string'))
    throw new Error('Invalid project')
  const { template, data, css } = value
  if (sourceBytes(value) > sourceLimit) throw new Error('Project too large')
  // Old fragments have no motion flag. Never infer opt-in from markup.
  return { template, data, css, ...(value.motion === true ? { motion: true } : {}) }
}

// Up to six bytes for a single escaped control character, plus the keys.
// The extra byte lets us distinguish overflow from a full valid buffer.
const jsonLimit = 6 * sourceLimit + 256
const compressedLimit = 50000

function base64url(bytes) {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

// Keep the release request independent of the compression format. Unknown
// releases remain inspectable, but only the local release list can run.
function releases({ compiler, previewRuntime }) {
  const version = value => typeof value === 'string' && value.length <= 48 &&
    /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(value)
  if (!version(compiler) || !version(previewRuntime)) throw new Error('Invalid release request')
  return { compiler, previewRuntime }
}

export function encodeShare(draft, builds = defaults) {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...project(draft), ...releases(builds) }))
  const zipped = zlibSync(bytes)
  return zipped.length < bytes.length && zipped.length <= compressedLimit
    ? '#code=2.' + base64url(zipped)
    : '#code=1.' + base64url(bytes)
}

function unpack(bytes) {
  if (bytes.length > compressedLimit || bytes.length < 8) throw new Error('Invalid compressed link')
  // Never size an allocation from a field in a shared URL. fflate's synchronous
  // decoder accepts a fixed output buffer but leaves zlib checksum checks to us.
  const text = unzlibSync(bytes, { out: new Uint8Array(jsonLimit + 1) })
  if (text.length > jsonLimit) throw new Error('Project too large')
  let a = 1, b = 0
  for (const byte of text) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  if (new DataView(bytes.buffer).getUint32(bytes.length - 4) !== b * 65536 + a)
    throw new Error('Corrupt share link')
  return text
}

export function readShare(hash) {
  if (!hash.startsWith('#code=')) return null
  if (hash.length > fragmentLimit || !/^#code=[12]\.[\w-]+$/.test(hash)) throw new Error('Invalid share link')
  const payload = hash.slice(8)
  const compressed = hash[6] === '2'
  if (compressed && payload.length > Math.ceil(compressedLimit * 4 / 3)) throw new Error('Invalid compressed link')
  const bytes = Uint8Array.from(atob(payload.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
  if (compressed && base64url(bytes) !== payload) throw new Error('Invalid share link')
  const json = compressed ? unpack(bytes) : bytes
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  const inputs = project(value)
  const requested = Object.hasOwn(value, 'compiler') || Object.hasOwn(value, 'previewRuntime') ? releases(value) : null
  return { inputs, requested }
}

export function decodeShare(hash) {
  return readShare(hash)?.inputs ?? null
}
