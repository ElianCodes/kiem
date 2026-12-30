import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const hash = input => createHash('sha256').update(input).digest('hex')
const stat = path => lstatSync(path, { throwIfNoEntry: false })
const digest = path => stat(path)?.isFile() ? hash(readFileSync(path)) : null
const slug = /^[a-z0-9_-]+$/
const size = { width: 1200, height: 630 }

// The renderer only receives text. Decode no remote content or user-supplied SVG.
async function garden({ title, label }) {
  const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const text = async (value, font, height) => {
    const input = await sharp({ text: { text: escape(value), font, rgba: true, width: 1000, wrap: 'word-char' } })
      .png().toBuffer()
    return sharp(input).resize({ width: 1000, height, fit: 'inside', withoutEnlargement: true }).png().toBuffer()
  }
  return sharp({ create: { ...size, channels: 3, background: '#f6f2df' } }).composite([
    { input: { create: { width: 1200, height: 26, channels: 3, background: '#36704c' } }, left: 0, top: 0 },
    { input: await text(label, 'Sans 32', 55), left: 90, top: 80 },
    { input: await text(title, 'Sans Bold 82', 330), left: 90, top: 175 },
  ]).png().toBuffer()
}

// A project owns this directory layout. Keep the existing public paths on migration.
export async function writeCards(root, cards, { render = garden, revision = 'garden-1', strictWithdrawal = false } = {}) {
  const dir = join(root, 'public/v1/generate/og')
  const manifest = join(root, '.kiem/cards.json')
  for (const name of ['.kiem', 'public', 'public/v1', 'public/v1/generate', 'public/v1/generate/og']) {
    const path = join(root, name)
    if (stat(path)?.isSymbolicLink()) throw Error('Refusing symlink ' + name)
    mkdirSync(path, { recursive: true })
  }
  if (stat(manifest) && !stat(manifest).isFile()) throw Error('Expected regular manifest')
  const old = stat(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {}
  const next = Object.create(null)
  const writes = []
  const file = id => join(dir, id + '.png')
  const version = hash(JSON.stringify([revision, sharp.versions, hash(readFileSync(new URL(import.meta.url)))]))
  for (const card of cards) {
    const { id } = card
    if (typeof id !== 'string' || !slug.test(id) || Object.hasOwn(next, id))
      throw Error('Invalid or duplicate card slug: ' + id)
    if (!card.title?.trim()) throw Error('Missing card title for ' + id)
    const key = hash(JSON.stringify([version, card]))
    const path = file(id)
    const exists = stat(path)
    if (exists && (!exists.isFile() || !Object.hasOwn(old, id) || digest(path) !== old[id].digest))
      throw Error('Refusing to overwrite ' + path)
    if (exists && old[id].key === key) {
      next[id] = old[id]
      continue
    }
    const bytes = await render(card)
    const meta = await sharp(bytes).metadata()
    if (meta.format !== 'png' || meta.width !== size.width || meta.height !== size.height)
      throw Error('Expected 1200×630 PNG for ' + id)
    next[id] = { key, digest: hash(bytes) }
    writes.push({ path, bytes, original: exists ? old[id].digest : undefined })
  }
  // Finish rendering and checking every collision before publishing any file.
  // A custom renderer may take long enough for an author to edit a target.
  for (const { path, original } of writes) {
    if (original === undefined ? stat(path) : digest(path) !== original)
      throw Error('Refusing to overwrite changed file ' + path)
  }
  // With the preset, stop before a build could copy an edited card whose
  // article was withdrawn. The author decides what to do with the edit.
  if (strictWithdrawal) for (const id of Object.keys(old)) {
    if (!slug.test(id) || Object.hasOwn(next, id)) continue
    const path = file(id)
    if (stat(path) && digest(path) !== old[id].digest)
      throw Error('Refusing to withdraw changed file ' + path)
  }
  function write(path, bytes) {
    if (digest(path) === hash(bytes)) return
    const tmp = path + '.' + process.pid + '.tmp'
    writeFileSync(tmp, bytes, { flag: 'wx' })
    renameSync(tmp, path)
  }
  for (const { path, bytes } of writes) write(path, bytes)
  for (const id of Object.keys(old)) {
    if (!slug.test(id) || Object.hasOwn(next, id)) continue
    const path = file(id)
    if (stat(path)?.isFile() && digest(path) === old[id].digest) unlinkSync(path)
  }
  write(manifest, JSON.stringify(next))
  return { count: cards.length, rendered: writes.length }
}

export function blogCards(root, posts, settings) {
  const cards = settings.enabled ? [
    { id: 'default', title: settings.title, label: settings.label },
    ...posts.filter(post => !post.draft).map(post => ({
      id: post.slug, title: post.title, label: settings.title,
    })),
  ] : []
  return writeCards(root, cards, { revision: settings.fontRevision })
}
