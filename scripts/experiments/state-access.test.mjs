import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import * as shipped from '../../lib/client.js'

// Instrument only the local test copy. Production still mounts without a bridge.
const js = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
const marker = 'mounted.add(scope);'
assert.equal(js.split(marker).length, 2)
const instrumented = js.replace(marker, marker + '\n    connected?.(scope, state, effects, update, assertKey, scalar);') +
  '\nexport let connected; export function onMount(fn) { connected = fn }'
const client = await import('data:text/javascript;base64,' + Buffer.from(instrumented).toString('base64'))

function experiment(mode) {
  const handles = new WeakMap()
  client.onMount((scope, state, effects, update, check, scalar) => {
    if (!scope.hasAttribute('data-expose')) return
    const { CustomEvent, MutationObserver } = scope.ownerDocument.defaultView
    const listeners = new Set()
    const previous = { ...state }
    let disposed = false
    function live(key) {
      if (disposed || !scope.isConnected) throw Error('Disconnected scope')
      if (typeof key !== 'string') throw TypeError('Expected key')
      check(state, key)
    }
    const api = {
      get(key) { live(key); return state[key] },
      set(key, value) {
        live(key)
        if (!scalar(value) || typeof value !== typeof state[key]) throw TypeError('Wrong state type')
        if (state[key] !== value) {
          state[key] = value
          update()
        }
      },
      subscribe(notify) {
        if (disposed || !scope.isConnected) throw Error('Disconnected scope')
        listeners.add(notify)
        return () => listeners.delete(notify)
      },
    }
    const changed = () => {
      if (disposed || !scope.isConnected) return
      for (const key of Object.keys(state)) {
        const value = state[key]
        if (previous[key] === value) continue
        previous[key] = value
        for (const notify of [...listeners]) notify(key, value)
      }
    }
    effects.push(changed)
    const receive = event => {
      if (event.target !== scope || typeof event.detail?.reply !== 'function') return
      const { action, key, value, reply } = event.detail
      try {
        if (action === 'get') reply(api.get(key))
        else if (action === 'set') reply(api.set(key, value))
        else throw Error('Unknown action')
      } catch (error) { reply(undefined, error) }
    }
    if (mode === 'event') {
      scope.addEventListener('request-state', receive)
      api.subscribe((key, value) => scope.dispatchEvent(new CustomEvent('changed-state', { detail: { key, value } })))
    }
    handles.set(scope, api)
    const observer = new MutationObserver(() => {
      if (scope.isConnected) return
      disposed = true
      observer.disconnect()
      scope.removeEventListener('request-state', receive)
      listeners.clear()
      handles.delete(scope)
      effects.splice(effects.indexOf(changed), 1)
    })
    observer.observe(scope.ownerDocument, { childList: true, subtree: true })
  })
  return scope => {
    if (!handles.has(scope)) return undefined
    if (mode === 'handle') return handles.get(scope)
    function send(action, key, value) {
      let result, failure = Error('Disconnected scope')
      const detail = { action, key, value, reply(answer, error) { result = answer; failure = error } }
      scope.dispatchEvent(new scope.ownerDocument.defaultView.CustomEvent('request-state', { detail }))
      if (failure) throw failure
      return result
    }
    return {
      get: key => send('get', key),
      set: (key, value) => send('set', key, value),
      subscribe(notify) {
        const onChange = event => notify(event.detail.key, event.detail.value)
        scope.addEventListener('changed-state', onChange)
        return () => scope.removeEventListener('changed-state', onChange)
      },
    }
  }
}

function restore(api, storage) {
  let saved
  try { saved = storage.getItem('wide') } catch { return }
  if (saved === 'true' || saved === 'false') api.set('wide', saved === 'true')
}

async function refresh(api, fetcher, signal) {
  const response = await fetcher('/count', { signal })
  if (!response.ok) return
  const { count } = await response.json()
  if (!signal.aborted) api.set('count', count)
}

const initial = `data-state='{"wide":false,"count":0}'`
const panel = `<section ${initial} data-expose><span data-value="wide"></span>
  <button data-on-click="count++">Add</button><output data-value="count"></output></section>`
for (const mode of ['event', 'handle']) {
  test(mode + ' isolates state and discards late results', async t => {
    const { window } = new JSDOM(panel + panel + '<aside ' + initial + '></aside>')
    t.after(() => window.close())
    const doc = window.document
    const [a, b] = doc.querySelectorAll('section')
    b.insertAdjacentHTML('beforeend', panel)
    const nested = b.querySelector('section')
    const access = experiment(mode)
    assert.equal(access(a), undefined)
    client.mount(doc)
    const x = access(a), y = access(b)
    assert.equal(access(doc.querySelector('aside')), undefined)
    const changes = []
    const stop = x.subscribe((key, value) => changes.push([key, value]))
    restore(x, { getItem: () => 'true' })
    restore(y, { getItem() { throw Error('Blocked') } })
    assert.equal(a.querySelector('span').textContent, 'true')
    assert.equal(y.get('wide'), false)
    access(nested).set('count', 3)
    assert.equal(y.get('count'), 0)
    assert.equal(nested.querySelector('output').textContent, '3')
    assert.throws(() => x.get('missing'), e => e.diagnostic?.code === 'UNKNOWN_STATE_KEY')
    assert.throws(() => x.set('__proto__', 2), e => e.diagnostic?.code === 'UNKNOWN_STATE_KEY')
    for (const bad of [false, '2', NaN, Infinity, {}, null]) assert.throws(() => x.set('count', bad), TypeError)
    a.querySelector('button').click()
    const request = new AbortController()
    await refresh(x, async () => Response.json({ count: 8 }), request.signal)
    await refresh(x, async () => new Response(null, { status: 503 }), request.signal)
    await assert.rejects(refresh(x, async () => Response.json({ count: '9' }), request.signal), TypeError)
    x.set('count', 8)
    assert.equal(a.querySelector('output').textContent, '8')
    assert.deepEqual(changes, [['wide', true], ['count', 1], ['count', 8]])
    stop()
    x.set('count', 9)
    assert.equal(changes.length, 3)
    const late = refresh(x, async () => Response.json({ count: 10 }), request.signal)
    request.abort()
    a.remove()
    await late
    assert.equal(access(a), undefined)
    assert.throws(() => x.set('count', 12), /Disconnected/)
    assert.equal(a.querySelector('output').textContent, '9')
    assert.equal(y.get('count'), 0)
  })
}

test('the installed runtime keeps component state private', () => {
  const { window } = new JSDOM(panel)
  try {
    const scope = window.document.querySelector('section')
    assert.equal(shipped.mount(scope), undefined)
    scope.dispatchEvent(new window.CustomEvent('request-state', { detail: { action: 'set', key: 'count', value: 42 } }))
    assert.equal(scope.querySelector('output').textContent, '0')
    scope.querySelector('button').click()
    assert.equal(scope.querySelector('output').textContent, '1')
  } finally { window.close() }
})
