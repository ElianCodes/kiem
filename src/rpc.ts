import type { Readable, Writable } from 'node:stream'

// LSP uses byte lengths. UTF-8 characters and whole message boundaries may
// both be split across writes. Keep stdout exclusively for protocol frames.
export function send(stream: Writable, packet: object) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...packet })
  stream.write(`Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`)
}

export function receive(stream: Readable, onMessage: (packet: any) => void, invalid: (fatal: boolean) => void) {
  let header = ''
  let body: Buffer | undefined
  let offset = 0
  function fail() {
    stream.off('data', read)
    invalid(true)
  }
  function read(chunk: Uint8Array) {
    let i = 0
    while (i < chunk.length) {
      if (!body) {
        while (i < chunk.length && !header.endsWith('\r\n\r\n')) {
          if (header.length >= 8192) return fail()
          header += String.fromCharCode(chunk[i++])
        }
        if (!header.endsWith('\r\n\r\n')) return
        const lengths = [...header.matchAll(/^Content-Length:[ \t]*([^\r\n]*)$/gim)]
        if (lengths.length !== 1 || !/^\d+[ \t]*$/.test(lengths[0][1])) return fail()
        const length = Number(lengths[0][1])
        if (!Number.isSafeInteger(length) || length < 1 || length > 32 * 1024 * 1024) return fail()
        body = Buffer.allocUnsafe(length)
        header = ''
        offset = 0
      }
      const n = Math.min(chunk.length - i, body.length - offset)
      body.set(chunk.subarray(i, i + n), offset)
      i += n
      offset += n
      if (offset !== body.length) continue
      const json = body.toString('utf8')
      body = undefined
      let packet
      try {
        packet = JSON.parse(json)
      } catch {
        invalid(false)
        continue
      }
      onMessage(packet)
    }
  }
  stream.on('data', read)
}
