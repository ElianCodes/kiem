import { createHash } from 'node:crypto'
import { openAsBlob, type BigIntStats } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable } from 'node:stream'

// Only these compiler-owned URLs carry a fingerprint. A similarly named
// public file, nested directory or development URL must still revalidate.
const fingerprint = /^\/_kiem\/(?:client-[a-f0-9]{12}\.js|(?:motion|tailwind)-[a-f0-9]{12}\.css)$/

function matches(list: string, etag: string, weak: boolean) {
  return list === '*' || list.split(',').some(value => {
    const tag = value.trim()
    return (weak ? tag.replace(/^W\//, '') : tag) === etag
  })
}

function httpDate(value: string | null) {
  // Date.parse alone also accepts non-HTTP inputs such as a bare year.
  if (!value) return NaN
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toUTCString() === value ? time : NaN
}

function precondition(headers: Headers, etag: string, modified: number) {
  const match = headers.get('if-match')
  if (match !== null ? !matches(match, etag, false) : modified > httpDate(headers.get('if-unmodified-since')))
    return 412
  const none = headers.get('if-none-match')
  if (none !== null ? matches(none, etag, true) : modified <= httpDate(headers.get('if-modified-since')))
    return 304
}

// Ignore unsupported units, malformed syntax and multipart requests. A
// recognized single range that selects no bytes is unsatisfiable instead.
function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value)
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return { start, end }
}

function rejected(status: 412 | 416, headers: Headers) {
  headers.set('Cache-Control', 'no-store')
  headers.set('Content-Length', '0')
  return new Response(null, { status, headers })
}

export async function staticResponse(
  request: Request, file: string, pathname: string | undefined, type: string, info: BigIntStats, fallback: boolean,
) {
  const headers = new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' })
  const head = request.method === 'HEAD'
  if (fallback) {
    // The requested resource does not exist. Validators for the 404 page
    // must never turn a miss into a 304 or a successful partial response.
    headers.set('Content-Length', String(info.size))
    return new Response(head ? null : await openAsBlob(file), { status: 404, headers })
  }

  // Kiem replaces output trees on build. Identify each file revision from
  // its metadata without reading or buffering the bytes of a large video.
  const immutable = pathname !== undefined && fingerprint.test(pathname)
  const revision = immutable ? pathname : [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
  const etag = '"' + createHash('sha256').update(revision).digest('base64url') + '"'
  const modified = Math.floor(info.mtime.getTime() / 1000) * 1000
  const date = new Date(modified).toUTCString()
  headers.set('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
  headers.set('ETag', etag)
  headers.set('Last-Modified', date)
  headers.set('Accept-Ranges', 'bytes')
  const status = precondition(request.headers, etag, modified)
  if (status === 304) return new Response(null, { status, headers })
  if (status === 412) return rejected(412, headers)

  const size = Number(info.size)
  const range = request.headers.get('range')
  const condition = request.headers.get('if-range')
  if (!head && range && (condition === null || condition === etag || condition === date)) {
    const part = byteRange(range, size)
    if (part) {
      const { start, end } = part
      if (start > end) {
        headers.set('Content-Range', 'bytes */' + size)
        return rejected(416, headers)
      }
      headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
      headers.set('Content-Length', String(end - start + 1))
      // Seek directly to the requested offset. A sliced file-backed Blob
      // can scan the skipped bytes, which makes seeking in large videos slow.
      const handle = await open(file, 'r')
      const stream = handle.createReadStream({ start, end })
      const body = Readable.toWeb(stream, { strategy: { highWaterMark: 1 } }) as ReadableStream<Uint8Array>
      return new Response(body, { status: 206, headers })
    }
  }
  headers.set('Content-Length', String(size))
  return new Response(head ? null : await openAsBlob(file), { headers })
}
