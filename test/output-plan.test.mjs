import test from 'node:test'
import assert from 'node:assert/strict'
import { planOutput } from '../lib/output-plan.js'

test('the adapter plan keeps concrete static action paths and excludes loader modules and build data', () => {
  const signup = {
    mode: 'static', pattern: '/[event]', paths: ['/gent'], loader: 'src/pages/[event].page.ts',
    methods: ['POST'], template: { file: 'build-only.kiem' }, mod: { data: 'build-only' },
  }
  const plan = planOutput({
    root: process.cwd(), site: 'https://kiem.test',
    reports: [
      { mode: 'static', path: '/gent' },
      { mode: 'static', path: '/404', errorStatus: 404 },
      { mode: 'static', path: '/500', errorStatus: 500 },
    ],
    requests: [signup], assets: new Map([['/500.html', Buffer.from('build-only')]]),
  })
  assert.equal(plan.hasHandlers, true)
  assert.equal(plan.notFound, true)
  assert.equal(plan.errorPage, undefined)
  assert.deepEqual(plan.staticPaths, ['/gent', '/404', '/500'])
  assert.deepEqual(plan.requests, [{ pattern: '/[event]', loader: signup.loader }])
  assert.match(plan.dispatch.imports, /import \{ POST as m0 \}/)
  assert.match(plan.dispatch.entries, /"actionPaths":\["\/gent"\]/)
  assert.doesNotMatch(JSON.stringify(plan), /build-only/)
})

test('request pages carry the rendered error page without claiming static paths', () => {
  const plan = planOutput({
    root: process.cwd(),
    reports: [{ mode: 'static', path: '/500', errorStatus: 500 }, { mode: 'request', path: '/events' }],
    requests: [{
      mode: 'request', pattern: '/events', loader: 'src/pages/events.page.ts',
      template: { file: 'src/pages/events.kiem' }, mod: { data: 'build-only' },
    }],
    assets: new Map([['/500.html', Buffer.from('<p>Unavailable</p>')]]),
  })
  assert.equal(plan.hasHandlers, false)
  assert.equal(plan.errorPage, '<p>Unavailable</p>')
  assert.deepEqual(plan.staticPaths, ['/500'])
  assert.match(plan.dispatch.entries, /events\.kiem/)
  assert.doesNotMatch(JSON.stringify(plan), /build-only/)
})
