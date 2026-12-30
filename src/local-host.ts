import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { issue } from './diagnostic.js'

export const loopback = '127.0.0.1'

// Never resolve a supplied hostname or silently broaden an invalid address.
export function listenHost(input: string) {
  if (input === 'localhost') return loopback
  if (isIP(input) === 4) return input
  if (isIP(input) === 6 && !input.includes('%')) {
    const ip = new URL('http://[' + input + ']').hostname.slice(1, -1)
    if (ip !== '::' && !ip.startsWith('::ffff:')) return ip
  }
}

// A wildcard is a bind address, never a URL for the browser. Inspect interfaces
// before binding. Vite also enumerates them in its listening callback for an
// explicit network address, where a permission failure would escape startup.
export function serverAddresses(command: 'dev' | 'preview', host: string, interfaces = networkInterfaces) {
  const wildcard = host === '0.0.0.0'
  const addresses = new Set([wildcard ? loopback : host])
  if (wildcard || (command === 'dev' && host !== loopback && host !== '::1')) {
    let list
    try { list = interfaces() }
    catch {
      throw issue('NETWORK_INTERFACES', 'server', 'Cannot list local network interfaces.', {
        hint: 'Start without --host for loopback only, or use a system that allows network interface discovery.',
      })
    }
    if (wildcard) for (const entries of Object.values(list)) {
      for (const entry of entries ?? []) {
        if (!entry.internal && entry.family === 'IPv4' && entry.address !== host) addresses.add(entry.address)
      }
    }
  }
  const warning = !host.startsWith('127.') && host !== '::1'
    ? 'Other devices can reach this server. Use a trusted network and stop it with Ctrl+C when finished.' : undefined
  const urls = (port: number) => [...addresses].map(ip => 'http://' + (ip.includes(':') ? '[' + ip + ']' : ip) + ':' + port + '/')
  function print(port: number) {
    if (warning) console.warn(warning)
    for (const url of urls(port)) console.log('Kiem ' + command + '  ' + url)
    if (wildcard && addresses.size === 1) console.warn('No network IPv4 address detected.')
  }
  return { urls, warning, print }
}
