import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analyze } from '../lib/build.js'

async function links(t, source) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-form-targets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pages = join(root, 'src/pages')
  mkdirSync(join(pages, 'api'), { recursive: true })
  writeFileSync(join(root, 'kiem.config.json'), JSON.stringify({ node: true, hostActions: ['/host/'] }))
  writeFileSync(join(pages, 'index.kiem'), source)
  writeFileSync(join(pages, 'api/join.ts'), 'export const POST = () => new Response()')
  writeFileSync(join(pages, 'api/[slug].ts'), 'export const GET = () => new Response()')
  writeFileSync(join(pages, 'account.kiem'), 'Your account')
  writeFileSync(join(pages, 'account.page.ts'), 'export const render = "request"')
  const reports = await analyze(root, { links: true })
  return reports.find(r => r.path === '/').links
}

test('GET forms and links need a readable endpoint on the first matching route', async t => {
  const result = await links(t, `<form action="/api/join/"><button>Submit</button></form><a href="/api/join">Join</a>
    <form method="get" action="/api/search/"></form>
    <a href="/account/">Account</a>
    <form action="/api/join/" method="post"></form>`)
  assert.deepEqual(result, [
    { line: 1, target: '/api/join/', kind: 'broken', problem: 'missing GET handler' },
    { line: 1, target: '/api/join', kind: 'broken', problem: 'missing GET handler' },
    { line: 2, target: '/api/search/', kind: 'request' },
    { line: 3, target: '/account/', kind: 'request' },
    { line: 4, target: '/api/join/', method: 'POST', kind: 'request' },
  ])
})

test('submit buttons inherit the action and method independently and report override lines', async t => {
  const result = await links(t, `<form method="POST" action="/api/join/">
    <button>Join</button>
    <button type="submit"
      formaction="/api/leave/?key=private">Leave</button>
    <input type="submit" formmethod="GET">
    <input type="image" formaction="/host/">
    <button type="button" formaction="/ignore/">Preview</button>
    <input type="reset" formaction="/ignore/">
    <button disabled formaction="/ignore/">Disabled</button>
    <button formmethod="dialog" formaction="/ignore/">Close</button>
  </form>`)
  assert.deepEqual(result, [
    { line: 1, target: '/api/join/', method: 'POST', kind: 'request' },
    { line: 4, target: '/api/leave/', method: 'POST', kind: 'broken', problem: 'missing POST handler' },
    { line: 5, target: '/api/join/', kind: 'broken', problem: 'missing GET handler' },
    { line: 6, target: '/host/', method: 'POST', kind: 'host' },
  ])
})

test('explicit owners override ancestry, including later forms and forms without actions', async t => {
  const result = await links(t, `<form action="/api/search/">
    <button form="newsletter" formaction="/host/">Subscribe</button>
    <button form="missing" formaction="/ignore/">Detached</button>
  </form>
  <form method="post" id="newsletter"></form>
  <form action="/api/join/" id="join"></form>
  <button form="join" formmethod="post">Join</button>
  <form method="get"><button>Implicit search</button></form>`)
  assert.deepEqual(result, [
    { line: 1, target: '/api/search/', kind: 'request' },
    { line: 2, target: '/host/', method: 'POST', kind: 'host' },
    { line: 7, target: '/api/join/', method: 'POST', kind: 'request' },
  ])
})

test('implicit POST targets the document, while disabled fieldsets exempt only the first legend', async t => {
  const result = await links(t, `<base href="/api/">
    <form method="post">
      <fieldset disabled>
        <legend><button formaction="join/">Join</button></legend>
        <legend><button formaction="/ignored/">Other</button></legend>
        <div><button formaction="/ignored/">Other</button></div>
      </fieldset>
      <button>Send</button>
    </form>`)
  assert.deepEqual(result, [
    { line: 2, target: '/', method: 'POST', kind: 'broken', problem: 'missing POST handler' },
    { line: 4, target: '/api/join/', method: 'POST', kind: 'request' },
  ])
})
