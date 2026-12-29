import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { serve } from '../../lib/http.js'

// The hosted runner's Chrome only visits this local server. Give each test an
// empty profile and use Node's WebSocket to send keyboard events and read focus.
async function keyboard(root, client, handler, path, scripts, exercise) {
  const profile = join(root, 'chrome-profile')
  const server = await serve(client, handler, 0)
  const requests = []
  server.on('request', (req, res) => {
    if (['/signup/', '/thanks/', '/api/contact/'].includes(req.url))
      res.once('finish', () => requests.push([req.method, req.url, res.statusCode]))
  })
  const chrome = spawn('google-chrome', [
    '--headless', '--no-first-run', '--disable-background-networking',
    '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank',
  ], { stdio: 'ignore' })
  const signal = AbortSignal.timeout(25000)
  let socket
  try {
    await once(chrome, 'spawn', { signal })
    let port
    while (!port) {
      await delay(50, null, { signal })
      assert.equal(chrome.exitCode, null, 'Chrome exited during startup')
      const info = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      port = info?.split('\n')[0]
    }
    const page = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT', signal })
    assert.ok(page.ok)
    socket = new WebSocket((await page.json()).webSocketDebuggerUrl)
    await once(socket, 'open', { signal })

    // One command at a time. Ignore unrelated DevTools events.
    let id = 0
    function send(method, params = {}) {
      const command = Promise.withResolvers()
      const requestId = ++id
      const abort = () => command.reject(new Error('Timed out waiting for ' + method))
      signal.throwIfAborted()
      signal.addEventListener('abort', abort, { once: true })
      socket.onmessage = event => {
        const message = JSON.parse(event.data)
        if (message.id !== requestId) return
        if (message.error) command.reject(new Error(method + ' · ' + message.error.message))
        else command.resolve(message.result)
      }
      socket.send(JSON.stringify({ id: requestId, method, params }))
      return command.promise.finally(() => signal.removeEventListener('abort', abort))
    }
    const keyCodes = { Tab: 9, Enter: 13, Home: 36, End: 35 }
    async function key(key, shift = false) {
      const params = { key, code: key, windowsVirtualKeyCode: keyCodes[key], modifiers: shift ? 8 : 0 }
      await send('Input.dispatchKeyEvent', key === 'Enter'
        ? { ...params, type: 'keyDown', text: '\r' } : { ...params, type: 'rawKeyDown' })
      await send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' })
    }
    const property = (node, name) => node.properties?.find(item => item.name === name)?.value.value
    async function find(role, name, focused = false) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const { nodes } = await send('Accessibility.getFullAXTree')
        const match = nodes.find(node => node.role?.value === role && node.name?.value?.trim() === name &&
          (!focused || property(node, 'focused')))
        if (match) return match
        await delay(75, null, { signal })
      }
      assert.fail('Missing ' + (focused ? 'focused ' : '') + role + ' “' + name + '” after ' + JSON.stringify(requests))
    }

    await send('Page.bringToFront')
    await send('Emulation.setScriptExecutionDisabled', { value: !scripts })
    await send('Accessibility.enable')
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + path })
    const type = text => send('Input.insertText', { text })
    await exercise({ key, type, find, property, requests })
  } finally {
    socket?.close()
    server.close()
    server.closeAllConnections()
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const exit = once(chrome, 'exit')
      const kill = setTimeout(() => chrome.kill('SIGKILL'), 2000)
      chrome.kill()
      await exit
      clearTimeout(kill)
    }
  }
}

export function checkSignupKeyboard(root, client, handler) {
  return keyboard(root, client, handler, '/signup/', false, async ({ key, type, find, property, requests }) => {
    await find('heading', 'Try the newsletter form')
    await key('Tab')
    await find('textbox', 'Email address', true)
    await type('sam@example')
    await key('Enter')

    await find('heading', 'Check your email address')
    await key('Tab')
    const error = 'Enter one address like sam@example.org.'
    await find('link', error, true)
    await key('Enter')
    const input = await find('textbox', 'Email address', true)
    assert.equal(input.value.value, 'sam@example')
    assert.equal(input.description.value.trim(), error)
    assert.equal(String(property(input, 'invalid')), 'true')
    await key('End')
    await type('.org')
    assert.equal((await find('textbox', 'Email address', true)).value.value, 'sam@example.org')
    await key('Enter')
    await find('heading', 'Address accepted')
    assert.deepEqual(requests, [
      ['GET', '/signup/', 200], ['POST', '/signup/', 422],
      ['POST', '/signup/', 303], ['GET', '/thanks/', 200],
    ])
  })
}

export function checkContactKeyboard(root, client, mock) {
  const bodies = []
  const handler = async request => {
    if (request.method === 'POST') bodies.push(await request.clone().json())
    return mock(request)
  }
  handler.acceptsWrites = true
  return keyboard(root, client, handler, '/contact/', true, async ({ key, type, find, requests }) => {
    const form = {
      firstName: 'Sam', lastName: 'Test', email: 'other@example.test',
      phone: '123', subject: 'Demo', message: 'Hello',
    }
    await find('textbox', 'First name') // Revealed after the browser module loads.
    for (const link of ['Home', 'Contact', 'hello@example.org']) {
      await key('Tab')
      await find('link', link, true)
    }
    for (const value of Object.values(form)) {
      await key('Tab')
      await type(value)
    }
    await key('Tab')
    await find('button', 'Send', true)
    await key('Enter')
    await find('StaticText', 'Could not confirm delivery. Check your details or contact us by email.')
    await find('button', 'Send', true)
    await key('Tab', true)
    assert.equal((await find('textbox', 'Message', true)).value.value, form.message)

    // Shift+Tab through subject and phone. Select the whole address with Home and Shift+End.
    for (let i = 0; i < 3; i++) await key('Tab', true)
    assert.equal((await find('textbox', 'Email', true)).value.value, form.email)
    await key('Home')
    await key('End', true)
    const email = 'reader@example.test'
    await type(email)
    for (let i = 0; i < 4; i++) await key('Tab')
    await find('button', 'Send', true)
    await key('Enter')
    await find('StaticText', 'Message sent.')
    await find('button', 'Send', true)
    assert.deepEqual(requests, [['POST', '/api/contact/', 422], ['POST', '/api/contact/', 204]])
    assert.deepEqual(bodies, [form, { ...form, email }])
  })
}
