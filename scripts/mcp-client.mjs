// Exercise the packaged executable via pipes, without adding an SDK to the
// consumer or relying on a socket, a package registry or a global install.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

export async function connect(bin, root, trusted, env = process.env) {
  const child = spawn(process.execPath, [bin, 'mcp', '--root', root, ...trusted ? ['--trust-workspace'] : []],
    { env, timeout: 120000 })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', chunk => errors += chunk)
  let count = 0
  const send = message => child.stdin.write((typeof message === 'string' ? message : JSON.stringify({
    jsonrpc: '2.0', ...message,
  })) + '\n')
  async function read() {
    const { value, done } = await lines.next()
    assert.equal(done, false, errors)
    const result = JSON.parse(value)
    assert.equal(result.jsonrpc, '2.0')
    return result
  }
  async function request(method, params) {
    const id = ++count
    send({ id, method, params })
    const reply = await read()
    assert.equal(reply.id, id)
    return reply
  }
  async function call(name, args) {
    const { error, result } = await request('tools/call', { name, arguments: args })
    assert.equal(error, undefined, JSON.stringify(error))
    assert.ok(!result.isError, result.content[0].text)
    assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text))
    return result.structuredContent
  }
  async function close() {
    child.stdin.end()
    const [exit] = await closed
    assert.equal(exit, 0, errors)
    assert.equal((await lines.next()).done, true)
  }
  try {
    const handshake = await request('initialize', { protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'kiem-stdio-test', version: '1' } })
    assert.equal(handshake.result.protocolVersion, '2025-11-25')
    assert.deepEqual(handshake.result.capabilities.tools, {})
    send({ method: 'notifications/initialized' })
    return { send, read, request, call, close }
  } catch (error) {
    child.kill()
    throw error
  }
}

export async function checkPackedMcp(bin, root, version, env) {
  const client = await connect(bin, root, true, env)
  try {
    const { installation } = await client.call('project_info')
    assert.deepEqual(installation, { name: 'kiem', version, source: 'registry-lock' })
    const result = await client.call('check_project', { static: true, maxJs: 0 })
    assert.equal(result.ok, true)
    assert.equal(result.routes[0].jsBytes, 0)
    assert.deepEqual(result.execution.installation, installation)
    console.log('PASS packed local MCP session · ' + version)
  } finally { await client.close() }
}
