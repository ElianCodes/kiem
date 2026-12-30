import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, mkdirSync, writeFileSync, unlinkSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const digest = data => createHash('sha256').update(data).digest('hex')
const stat = path => lstatSync(path, { throwIfNoEntry: false })
const hash = path => stat(path)?.isFile() ? digest(readFileSync(path)) : null
const project = fileURLToPath(new URL('.', import.meta.url))

// All URL tokens come from the encoder. Never accept arbitrary srcset strings.
function image(items, alt, later) {
  if (typeof alt !== 'string' || /[{}]/.test(alt)) throw Error('Expected literal alt text')
  alt = alt.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const widths = new Set()
  for (const { url, width, height } of items) {
    if (!/^\/_views\/[a-f0-9]{64}\.webp$/.test(url) ||
        !Number.isSafeInteger(width) || width < 1 || widths.has(width) ||
        !Number.isSafeInteger(height) || height < 1) throw Error('Invalid candidate')
    widths.add(width)
  }
  const fallback = items.at(-1)
  const set = items.map(i => i.url + ' ' + i.width + 'w').join(', ')
  const loading = later ? 'loading="lazy"' : 'fetchpriority="high"'
  return `<img src="${fallback.url}" width="${fallback.width}" height="${fallback.height}" alt="${alt}"
  srcset="${set}" sizes="(max-width: ${later ? 400 : 800}px) 100vw, ${later ? 400 : 800}px" ${loading}>`
}

const example = colour => Buffer.from(`<svg width="1600" height="900" xmlns="http://www.w3.org/2000/svg">
  <rect width="1600" height="900" fill="#ffead2"/>
  <circle cx="990" cy="320" r="175" fill="${colour}"/>
  <path d="M0 400 Q520 240 1600 700 V900 H0" fill="#387569"/>
  <path d="M0 780 Q1100 390 1600 530 V900 H0" fill="#123d35"/>
</svg>`)

export async function prepare(root = project) {
  for (const part of ['src', 'src/components', 'public', 'public/_views', '.kiem']) {
    const dir = join(root, part)
    if (stat(dir)?.isSymbolicLink()) throw Error('Refusing symlink ' + part)
    mkdirSync(dir, { recursive: true })
  }
  const manifest = join(root, '.kiem/views.json')
  const template = join(root, 'src/components/Views.kiem')
  const asset = id => join(root, 'public/_views', id + '.webp')
  if (stat(manifest) && !hash(manifest)) throw Error('Invalid cache file')
  const previous = stat(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {}
  const signed = body => '<!-- Generated views ' + digest(body) + ' -->\n' + body
  const old = hash(template) && readFileSync(template, 'utf8')
  if (stat(template) && (!old || old !== signed(old.slice(old.indexOf('\n') + 1))))
    throw Error('Edited or custom Views.kiem')
  const sources = JSON.parse(readFileSync(join(root, 'sources.json'), 'utf8'))
  const cache = {}
  const outputs = new Map()
  async function variants(name, colour, max) {
    const { file } = sources[name]
    if (file !== null && (typeof file !== 'string' || !/^[a-z0-9_-]+\.(webp|jpe?g|png)$/i.test(file)))
      throw Error('Expected a local raster filename for ' + name)
    const path = file && join(root, 'src', file)
    if (path && !stat(path)?.isFile()) throw Error('Missing local image src/' + file)
    const input = path ? readFileSync(path) : example(colour)
    const source = digest(input)
    const meta = await sharp(input).metadata()
    if (file && !['png', 'jpeg', 'webp'].includes(meta.format)) throw Error('Unsupported image ' + file)
    const original = meta.autoOrient.width
    const reusable = meta.format === 'webp' && !meta.orientation && !meta.exif && !meta.icc &&
      !meta.iptc && !meta.xmp && !meta.hasProfile && !meta.pages
    const widths = new Set([400, 800, max].map(w => Math.min(w, original)))
    const items = []
    for (const width of widths) {
      const key = digest(JSON.stringify([source, width, 'auto-webp-80-v2', sharp.versions]))
      let item = cache[key] ?? previous.cache?.[key]
      if (!item || item.width !== width || !Number.isSafeInteger(item.height) || item.height < 1 ||
          !/^[a-f0-9]{64}$/.test(item.id) || !outputs.has(item.id) && hash(asset(item.id)) !== item.id) {
        const { data, info } = await sharp(input).autoOrient().resize({ width, withoutEnlargement: true })
          .webp({ quality: 80 }).toBuffer({ resolveWithObject: true })
        const bytes = reusable && original === width && input.length <= data.length ? input : data
        item = { id: digest(bytes), width: info.width, height: info.height }
        outputs.set(item.id, bytes)
      }
      cache[key] = item
      items.push({ ...item, url: '/_views/' + item.id + '.webp' })
    }
    return items
  }
  const hero = await variants('hero', '#e67547', 1600)
  const detail = await variants('detail', '#f4bb48', 800)
  const markup = image(hero, sources.hero.alt, false) +
    '\n<section><h2>Later in the day</h2>\n' + image(detail, sources.detail.alt, true) + '\n</section>\n'
  const next = JSON.stringify({ cache })
  for (const [id] of outputs)
    if (stat(asset(id)) && hash(asset(id)) !== id) throw Error('Edited asset ' + id)
  function write(path, data) {
    if (hash(path) === digest(data)) return
    const tmp = path + '.' + process.pid + '.tmp'
    writeFileSync(tmp, data, { flag: 'wx' })
    renameSync(tmp, path)
  }
  for (const [id, data] of outputs) write(asset(id), data)
  write(template, signed(markup))
  const keep = new Set(Object.values(cache).map(item => item.id))
  for (const { id } of Object.values(previous.cache ?? {}))
    if (/^[a-f0-9]{64}$/.test(id) && !keep.has(id) && hash(asset(id)) === id) unlinkSync(asset(id))
  write(manifest, next)
  return { hero, detail, encoded: outputs.size }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log('Variants encoded:', (await prepare()).encoded)
